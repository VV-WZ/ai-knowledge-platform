import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const API_BASE =
  process.env.API_BASE_URL?.replace(/\/$/, "") ?? "http://localhost:8010";

// Render cold starts and long LLM/search requests need more than 15s. Set
// BFF_TIMEOUT_MS in production; keep a bounded default so a hung upstream does
// not leak connections forever.
const DEFAULT_BFF_TIMEOUT_MS = 60000;

function upstreamTimeoutMs(): number {
  const raw = Number(process.env.BFF_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_BFF_TIMEOUT_MS;
}

const FORWARD_HEADERS = [
  "cookie",
  "authorization",
  "content-type",
  "accept",
  "idempotency-key",
  "if-match",
  "x-timezone",
  "x-request-id",
];

async function proxy(request: Request, params: { path: string[] }) {
  const segments = params.path ?? [];
  if (
    segments.length === 0 ||
    segments.some((segment) => segment === ".." || segment.includes("\\"))
  ) {
    return NextResponse.json(
      { error: { code: "invalid_proxy_path", message: "非法代理路径" } },
      { status: 400 },
    );
  }

  const url = new URL(request.url);
  const target = `${API_BASE}/${segments.join("/")}${url.search}`;
  const headers = new Headers();
  for (const name of FORWARD_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (!headers.has("accept")) {
    headers.set("accept", "application/json");
  }

  const method = request.method.toUpperCase();
  const body =
    method === "GET" || method === "HEAD" ? undefined : await request.arrayBuffer();

  let response: Response;
  try {
    response = await fetch(target, {
      method,
      headers,
      body,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(upstreamTimeoutMs()),
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return NextResponse.json(
      {
        error: {
          code: timedOut ? "upstream_timeout" : "upstream_unreachable",
          message: timedOut
            ? "后端 API 响应超时，请稍后重试"
            : error instanceof Error
              ? `无法连接后端 API：${error.message}`
              : "无法连接后端 API",
        },
      },
      { status: timedOut ? 504 : 502 },
    );
  }

  const outHeaders = new Headers();
  const contentType = response.headers.get("content-type");
  if (contentType) outHeaders.set("content-type", contentType);
  outHeaders.set("cache-control", "no-store");
  const setCookies =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [];
  if (setCookies.length > 0) {
    for (const cookie of setCookies) {
      outHeaders.append("set-cookie", cookie);
    }
  } else {
    const cookie = response.headers.get("set-cookie");
    if (cookie) outHeaders.append("set-cookie", cookie);
  }

  if (response.status === 204 || response.status === 304) {
    return new NextResponse(null, { status: response.status, headers: outHeaders });
  }
  // Stream the upstream body instead of buffering it: downloads and SSE no
  // longer allocate the whole response in the BFF process.
  return new NextResponse(response.body, {
    status: response.status,
    headers: outHeaders,
  });
}

type Context = { params: Promise<{ path: string[] }> };

async function handler(request: Request, context: Context) {
  const params = await context.params;
  return proxy(request, params);
}

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
