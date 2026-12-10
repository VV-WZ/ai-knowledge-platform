/**
 * Shared types for the contest web modules (reader + Q&A).
 *
 * The shape matches the other module files in this directory: a handler
 * receives `(request, { requestId, params })`. Keeping this file self-contained
 * means a module can be committed without pulling in any other module's
 * private helpers.
 */

export type RouteParams = Record<string, string>;

export type ModuleContext = {
  requestId: string;
  params: RouteParams;
};

export type ModuleHandler = (
  request: Request,
  context: ModuleContext,
) => Promise<Response>;

export type ModuleRoute = {
  method: string;
  /** Express-style path, e.g. `/api/v1/workspaces/:workspaceId/decks`. */
  pattern: string;
  handler: ModuleHandler;
};

export type DispatchContext = { requestId: string };

export type RouteContext = ModuleContext;

/** Match a colon-style pattern against an absolute API path. */
export function matchPath(
  pattern: string,
  path: string,
): Record<string, string> | null {
  const patternParts = pattern.split("/").filter(Boolean);
  const pathParts = path.split("/").filter(Boolean);
  if (patternParts.length !== pathParts.length) {
    return null;
  }
  const params: Record<string, string> = {};
  for (let index = 0; index < patternParts.length; index += 1) {
    const expected = patternParts[index]!;
    const actual = pathParts[index]!;
    if (expected.startsWith(":")) {
      try {
        params[expected.slice(1)] = decodeURIComponent(actual);
      } catch {
        params[expected.slice(1)] = actual;
      }
      continue;
    }
    if (expected !== actual) {
      return null;
    }
  }
  return params;
}
