import { handleNotesRoute } from "@/lib/server/modules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handleNotesRoute;
export const POST = handleNotesRoute;
export const PATCH = handleNotesRoute;
export const DELETE = handleNotesRoute;
