import { handleMindmapRoute } from "@/lib/server/modules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handleMindmapRoute;
export const POST = handleMindmapRoute;
export const PATCH = handleMindmapRoute;
export const DELETE = handleMindmapRoute;
