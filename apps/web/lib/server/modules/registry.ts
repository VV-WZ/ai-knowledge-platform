import {
  ApiError,
  errorResponse,
  resolveRequestId,
} from "@/lib/server/errors";
import { baseRoutes } from "@/lib/server/handlers";
import { diagRoutes } from "@/lib/server/modules/diag";
import { knowledgeRoutes } from "@/lib/server/modules/knowledge";
import { mindmapModuleRoutes } from "@/lib/server/modules/mindmap";
import { notesModuleRoutes } from "@/lib/server/modules/notes";
import { qaRoutes } from "@/lib/server/modules/qa";
import { readerRoutes } from "@/lib/server/modules/reader";
import { sourceRoutes } from "@/lib/server/modules/sources";
import type { ModuleRoute } from "@/lib/server/modules/types";

/**
 * The single route table for `/api/backend/**`. Everything the contest build
 * actually implements is registered here exactly once: the shared foundation
 * (auth, workspaces, health) plus every contest module. There are no thin
 * per-module Next.js route files anymore, so a URL cannot be served by two
 * different implementations.
 */
export const moduleRoutes: ModuleRoute[] = [
  ...baseRoutes,
  ...sourceRoutes,
  ...knowledgeRoutes,
  ...mindmapModuleRoutes,
  ...notesModuleRoutes,
  ...readerRoutes,
  ...qaRoutes,
  ...(process.env.APP_DB_DIAG === "1" ? diagRoutes : []),
];

const registered = new Set<string>();
for (const route of moduleRoutes) {
  const key = `${route.method.toUpperCase()} ${route.pattern}`;
  if (registered.has(key)) {
    throw new Error(`duplicate route registration: ${key}`);
  }
  registered.add(key);
}

function splitPath(path: string): string[] {
  return path.split("/").filter(Boolean);
}

export type RouteMatch =
  | { route: ModuleRoute; params: Record<string, string> }
  | { pathKnown: true };

/**
 * Match a `:param` pattern. Returning `pathKnown` for a known path with an
 * unsupported method lets the dispatcher answer 405 instead of 501.
 */
export function matchModuleRoute(method: string, path: string): RouteMatch | null {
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
        try {
          params[segment.slice(1)] = decodeURIComponent(value);
        } catch {
          matched = false;
          break;
        }
      } else if (segment !== value) {
        matched = false;
        break;
      }
    }
    if (!matched) {
      continue;
    }
    pathKnown = true;
    if (route.method.toUpperCase() === upper) {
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
  const method = request.method.toUpperCase();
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
      throw new ApiError(405, "http_error", "Method Not Allowed", { path, method });
    }
    throw new ApiError(501, "capability_unavailable", "该模块比赛版尚未迁移", {
      capability: path,
      method,
      migrated: false,
    });
  } catch (error) {
    return errorResponse(error, id);
  }
}
