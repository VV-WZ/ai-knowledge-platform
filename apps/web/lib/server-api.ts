import { cookies, headers } from "next/headers";

import { apiFetch, readResponse, type ApiResult } from "@/lib/api";
import { dispatchModuleRequest } from "@/lib/server/modules/registry";

/**
 * 服务端请求：转发浏览器会话 Cookie。
 *
 * 竞赛版 Next.js 自己承担 API。未配置 `API_BASE_URL` 时，服务端渲染直接调用
 * 同一个路由表 `dispatchModuleRequest`，不再向自己的公开域名发 HTTP 请求：
 * 平台网关只会给外部流量补齐运行时鉴权头，服务端回环请求会被判定为未授权
 * （受保护页面因此全部 401 跳登录），而且多一次网络往返。
 *
 * 配置了 `API_BASE_URL` 时仍可指回旧 FastAPI（例如用 Python 后端做本地对照），
 * 页面的调用路径不变。
 */
export async function serverApi<T>(
  path: string,
  init: RequestInit = {},
): Promise<ApiResult<T>> {
  const cookie = (await cookies()).toString();
  const requestHeaders = new Headers(init.headers);
  if (cookie) {
    requestHeaders.set("cookie", cookie);
  }

  const configured = process.env.API_BASE_URL?.replace(/\/$/, "");
  if (configured) {
    return apiFetch<T>(path, { ...init, headers: requestHeaders });
  }

  const incoming = await headers();
  const host = (incoming.get("x-forwarded-host") ?? incoming.get("host"))?.split(",")[0]?.trim();
  const forwardedProto = incoming.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto =
    forwardedProto || (process.env.NODE_ENV === "production" ? "https" : "http");
  const url = new URL(path, host ? `${proto}://${host}` : "http://internal.local");

  const request = new Request(url, {
    method: init.method ?? "GET",
    headers: requestHeaders,
    body: init.body ?? undefined,
    cache: "no-store",
  });
  const segments = url.pathname.split("/").filter(Boolean);
  const response = await dispatchModuleRequest(request, segments);
  return readResponse<T>(response);
}
