import { notFound } from "next/navigation";

import { LensBar } from "@/components/workspace/LensBar";
import { WorkspaceHeader } from "@/components/workspace/WorkspaceHeader";
import { ErrorState } from "@/components/ui/States";
import { getWorkspace, getWorkspaceStats } from "@/lib/workspace-server";

export const dynamic = "force-dynamic";

export default async function WorkspaceLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const [workspace, stats] = await Promise.all([
    getWorkspace(workspaceId),
    getWorkspaceStats(workspaceId),
  ]);

  if (!workspace.ok) {
    if (workspace.status === 404) {
      notFound();
    }
    return (
      <div className="mx-auto max-w-3xl px-5 py-10">
        <ErrorState
          title="工作区加载失败"
          message={workspace.error}
          action={
            <a
              href={`/w/${workspaceId}/overview`}
              className="inline-flex h-9 items-center rounded-sm border border-line bg-surface px-4 text-sm text-ink hover:bg-surface-hover"
            >
              重试
            </a>
          }
        />
      </div>
    );
  }

  return (
    <>
      <WorkspaceHeader
        workspace={workspace.data}
        stats={stats.ok ? stats.data : null}
      />
      <LensBar workspaceId={workspaceId} />
      <div className="mx-auto max-w-[1440px] px-4 py-6 md:px-6">{children}</div>
    </>
  );
}
