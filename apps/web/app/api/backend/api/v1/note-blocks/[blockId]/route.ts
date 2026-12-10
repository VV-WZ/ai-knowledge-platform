import { handleNotesRoute } from "@/lib/server/modules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const PATCH = handleNotesRoute;
export const DELETE = handleNotesRoute;
