import {
  ApiError,
  errorResponse,
  resolveRequestId,
} from "@/lib/server/errors";
import { knowledgeRoutes } from "@/lib/server/modules/knowledge";
import { sourceRoutes } from "@/lib/server/modules/sources";
import type { ModuleRoute } from "@/lib/server/modules/types";

/**
 * Route tables for the contest modules. They are kept separate from the shared
 * dispatcher so another session can merge them without touching this file's
 * internals. To register in `lib/server/handlers.ts`:
 *
 *   import { moduleRoutes, matchModuleRoute } from "@/lib/server/modules/registry";
 *
 *   const matched = matchModuleRoute(method, path);
 *   if (matched) return matched.route.handler(request, { requestId, params: matched.params });
 */
export const moduleRoutes: ModuleRoute[] = [...sourceRoutes, ...knowledgeRoutes];

function splitPath(path: string): string[] {
  return path.split("/").filter(Boolean);
}

export function matchModuleRoute(
  method: string,
  path: string,
): { route: ModuleRoute; params: Record<string, string> } | { pathKnown: true } | null {
  const upper = method.toUpperCase();
  const parts = splitPath(path);
  let pathKnown = false;

  for (const route of moduleRoutes) {
    const patternParts = splitPath(route.pattern);
    if (patternParts.length !== parts.length) {
      continue;
    }
    const params: Record<string, string> = {};
    let matched = true;
    for (let index = 0; index < patternParts.length; index += 1) {
      const segment = patternParts[index];
      const value = parts[index];
      if (segment.startsWith(":")) {
        params[segment.slice(1)] = decodeURIComponent(value);
      } else if (segment !== value) {
        matched = false;
        break;
      }
    }
    if (!matched) {
      continue;
    }
    pathKnown = true;
    if (route.method === upper) {
      return { route, params };
    }
  }
  return pathKnown ? { pathKnown: true } : null;
}

export async function dispatchModuleRequest(
  request: Request,
  segments: string[],
  requestId?: string,
): Promise<Response> {
  const id = requestId ?? resolveRequestId(request);
  try {
    if (
      segments.length === 0 ||
      segments.some((segment) => segment === ".." || segment.includes("\\"))
    ) {
      throw new ApiError(400, "invalid_request", "非法代理路径");
    }
    const path = `/${segments.join("/")}`;
    const matched = matchModuleRoute(request.method, path);
    if (matched && "route" in matched) {
      return await matched.route.handler(request, { requestId: id, params: matched.params });
    }
    if (matched) {
      throw new ApiError(405, "http_error", "Method Not Allowed");
    }
    throw new ApiError(501, "capability_unavailable", "该模块比赛版尚未迁移", {
      capability: path,
      method: request.method.toUpperCase(),
      migrated: false,
    });
  } catch (error) {
    return errorResponse(error, id);
  }
}

/**
 * Bridge used by the thin Next.js route files. The request URL is the source
 * of truth, so callers do not need to maintain a duplicate dispatch table.
 */
export async function handleModuleRoute(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const prefix = "/api/backend";
  const pathname = url.pathname.startsWith(prefix)
    ? url.pathname.slice(prefix.length)
    : url.pathname;
  return dispatchModuleRequest(request, splitPath(pathname));
}
