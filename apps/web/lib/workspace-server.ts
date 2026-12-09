import { cache } from "react";

import type { RecentActivity, Workspace, WorkspaceStats } from "@/lib/contracts";
import { serverApi } from "@/lib/server-api";

export const getWorkspace = cache(async (workspaceId: string) => {
  return serverApi<Workspace>(`/api/v1/workspaces/${workspaceId}`);
});

export const getWorkspaceStats = cache(async (workspaceId: string) => {
  return serverApi<WorkspaceStats>(`/api/v1/workspaces/${workspaceId}/stats`);
});

export const getRecentActivity = cache(async (limit = 12) => {
  return serverApi<RecentActivity>(`/api/v1/users/me/recent-activity?limit=${limit}`);
});
