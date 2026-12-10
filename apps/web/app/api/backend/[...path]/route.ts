import { dispatchBackendRequest } from "@/lib/server/handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ path: string[] }> };

/**
 * Same-origin backend for the contest deployment. Implemented routes are
 * served by the Next.js data layer (postgres + RLS); everything else answers
 * 501 `capability_unavailable` instead of silently proxying to a Python
 * service that no longer exists.
 */
async function handler(request: Request, context: Context) {
  const params = await context.params;
  return dispatchBackendRequest(request, params.path ?? []);
}

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
