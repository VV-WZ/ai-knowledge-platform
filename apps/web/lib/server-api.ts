import { cookies } from "next/headers";

import { apiFetch, type ApiResult } from "@/lib/api";

/**
 * 服务端请求：把浏览器会话 Cookie 原样透传给 8010 API。
 * 认证仍由后端判定，前端不缓存、不伪造用户身份。
 */
export async function serverApi<T>(
  path: string,
  init: RequestInit = {},
): Promise<ApiResult<T>> {
  const cookie = (await cookies()).toString();
  const headers = new Headers(init.headers);
  if (cookie) {
    headers.set("cookie", cookie);
  }
  return apiFetch<T>(path, { ...init, headers });
}
