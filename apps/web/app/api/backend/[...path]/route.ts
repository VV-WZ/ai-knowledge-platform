import { withDbMeter } from "@/lib/server/db";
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
  const diagnostic = process.env.APP_DB_DIAG === "1";
  if (!diagnostic) {
    return dispatchModuleRequest(request, params.path ?? []);
  }
  const { value, meter } = await withDbMeter(() =>
    dispatchModuleRequest(request, params.path ?? []),
  );
  try {
    value.headers.set("x-db-statements", String(meter.statements));
    value.headers.set("x-db-ms", String(meter.wallMs));
    if (meter.session) {
      value.headers.set("x-db-session", meter.session);
    }
  } catch {
    // A streamed/immutable response cannot carry diagnostics; the request
    // itself is still served normally.
  }
  return value;
}

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
