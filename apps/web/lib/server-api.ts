import { cookies, headers } from "next/headers";

import { apiFetch, type ApiResult } from "@/lib/api";

/**
 * 服务端请求：转发浏览器会话 Cookie。
 *
 * 竞赛版 Next.js 自己承担 API：未配置 `API_BASE_URL` 时走同源
 * `/api/backend` BFF，不再依赖 Python 服务。配置了 `API_BASE_URL` 时仍可
 * 指回旧 FastAPI（例如用 Python 后端做本地对照），页面的调用路径不变。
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
  if (!host) {
    return { ok: false, status: 0, error: "无法确定当前站点地址" };
  }
  const forwardedProto = incoming.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto =
    forwardedProto || (process.env.NODE_ENV === "production" ? "https" : "http");
  return apiFetch<T>(`${proto}://${host}/api/backend${path}`, {
    ...init,
    headers: requestHeaders,
  });
}
