import { timingSafeEqual } from "node:crypto";

import { dbPing } from "@/lib/server/db";
import { runDbDiagnostics } from "@/lib/server/db-diag";
import { ApiError, jsonResponse } from "@/lib/server/errors";
import type { ModuleRoute } from "@/lib/server/modules/types";

type RouteContext = { requestId: string; params: Record<string, string> };

/** Constant-time token check so the diagnostic surface stays private. */
function authorized(request: Request): boolean {
  const expected = process.env.APP_DB_DIAG_TOKEN?.trim();
  const provided = request.headers.get("x-diag-token")?.trim();
  if (!expected || !provided) {
    return false;
  }
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

async function diag(request: Request, context: RouteContext): Promise<Response> {
  if (process.env.APP_DB_DIAG !== "1" || !authorized(request)) {
    // Hide the route entirely when diagnostics are off.
    throw new ApiError(404, "not_found", "Not Found");
  }

  const appStarted = process.hrtime.bigint();
  let app: Record<string, unknown>;
  try {
    await dbPing();
    app = {
      ok: true,
      ms: Math.round(Number(process.hrtime.bigint() - appStarted) / 1e5) / 10,
    };
  } catch (error) {
    app = {
      ok: false,
      ms: Math.round(Number(process.hrtime.bigint() - appStarted) / 1e5) / 10,
      detail: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    };
  }

  const report = await runDbDiagnostics();
  return jsonResponse({ app, ...report }, 200, context.requestId);
}

export const diagRoutes: ModuleRoute[] = [{ method: "GET", pattern: "/diag", handler: diag }];
