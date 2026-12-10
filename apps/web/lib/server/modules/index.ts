import {
  ApiError,
  errorResponse,
  resolveRequestId,
} from "@/lib/server/errors";
import {
  matchModuleRoute as matchRoutes,
  type DispatchContext,
  type ModuleRoute,
} from "@/lib/server/modules/common";
import { mindmapModuleRoutes } from "@/lib/server/modules/mindmap";
import { notesModuleRoutes } from "@/lib/server/modules/notes";

export const moduleRoutes: ModuleRoute[] = [...mindmapModuleRoutes, ...notesModuleRoutes];

export function matchModuleRoute(
  method: string,
  path: string,
): ((request: Request, context: DispatchContext) => Promise<Response>) | null {
  return matchRoutes(moduleRoutes, method, path);
}

function requestPath(request: Request): string {
  const url = new URL(request.url);
  const prefix = "/api/backend";
  return url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : url.pathname;
}

export async function dispatchModuleRequest(
  request: Request,
  routes: ModuleRoute[],
): Promise<Response> {
  const requestId = resolveRequestId(request);
  try {
    const handler = matchRoutes(routes, request.method, requestPath(request));
    if (!handler) {
      throw new ApiError(404, "not_found", "接口不存在");
    }
    return await handler(request, { requestId });
  } catch (error) {
    return errorResponse(error, requestId);
  }
}

export function handleMindmapRoute(request: Request): Promise<Response> {
  return dispatchModuleRequest(request, mindmapModuleRoutes);
}

export function handleNotesRoute(request: Request): Promise<Response> {
  return dispatchModuleRequest(request, notesModuleRoutes);
}

export { mindmapModuleRoutes, matchMindmapRoute } from "@/lib/server/modules/mindmap";
export { notesModuleRoutes, matchNotesRoute } from "@/lib/server/modules/notes";

/**
 * Registration options:
 *
 * 1. Thin Next.js route files (used here) import `handleMindmapRoute` /
 *    `handleNotesRoute`; static segments take precedence over the
 *    `[...path]` catch-all, so `app/api/backend/[...path]/route.ts` stays
 *    untouched.
 * 2. The shared dispatcher may instead call
 *    `matchModuleRoute(method, pathname)` after its static `ROUTES` lookup and
 *    invoke the returned handler with `{ requestId }`.
 */
