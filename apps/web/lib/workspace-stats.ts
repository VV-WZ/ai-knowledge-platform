import type { Workspace, WorkspaceStats } from "@/lib/contracts";
import { serverApi } from "@/lib/server-api";

export async function fetchStatsMap(
  workspaces: Workspace[],
): Promise<Record<string, WorkspaceStats | null>> {
  const entries = await Promise.all(
    workspaces.map(async (workspace) => {
      const stats = await serverApi<WorkspaceStats>(
        `/api/v1/workspaces/${workspace.id}/stats`,
      );
      return [workspace.id, stats.ok ? stats.data : null] as const;
    }),
  );
  return Object.fromEntries(entries);
}

export function shanghaiHour(): number {
  const formatted = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    hour12: false,
  }).format(new Date());
  return Number(formatted);
}

export function greeting(): string {
  const hour = shanghaiHour();
  if (hour < 5) return "夜深了";
  if (hour < 11) return "早上好";
  if (hour < 13) return "中午好";
  if (hour < 18) return "下午好";
  return "晚上好";
}

export function todayLabel(): string {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(new Date());
}
