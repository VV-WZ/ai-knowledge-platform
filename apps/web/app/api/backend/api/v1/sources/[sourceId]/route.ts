import { handleModuleRoute } from "@/lib/server/modules/registry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handleModuleRoute;
export const DELETE = handleModuleRoute;
