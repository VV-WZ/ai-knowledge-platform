import { readResponse, type ApiResult } from "@/lib/api";

/**
 * 浏览器端请求：统一走同源 BFF 代理，避免 CORS 与 Cookie 跨端口问题。
 */
export async function clientApi<T>(
  path: string,
  init: RequestInit = {},
): Promise<ApiResult<T>> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  try {
    const response = await fetch(`/api/backend${path}`, {
      ...init,
      headers,
      credentials: "same-origin",
      cache: "no-store",
    });
    return await readResponse<T>(response);
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error: error instanceof Error ? error.message : "网络请求失败",
    };
  }
}
