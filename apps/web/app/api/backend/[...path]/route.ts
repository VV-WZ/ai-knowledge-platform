import { dispatchModuleRequest } from "@/lib/server/modules/registry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ path: string[] }> };

/**
 * Single same-origin backend entry point. One registry in
 * `lib/server/modules/registry.ts` owns every implemented endpoint; unknown
 * paths answer 501 `capability_unavailable` instead of proxying to a Python
 * service that no longer exists.
 */
async function handler(request: Request, context: Context) {
  const params = await context.params;
  return dispatchModuleRequest(request, params.path ?? []);
}

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
