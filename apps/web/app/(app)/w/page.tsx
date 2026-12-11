import Link from "next/link";

import { Icon, type IconName } from "@/components/icons";
import { GapNotice } from "@/components/ui/GapNotice";
import { ReadinessMatrix } from "@/components/shell/ReadinessMatrix";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { PageHeader, SectionHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/States";
import { CreateWorkspace } from "@/components/workspace/CreateWorkspace";
import { WorkspaceCard } from "@/components/workspace/WorkspaceCard";
import type {
  ActivityItem,
  Capabilities,
  Ready,
  RecentActivity,
  User,
  Workspace,
} from "@/lib/contracts";
import { activityHref, activityLabel, formatDateTime } from "@/lib/format";
import { serverApi } from "@/lib/server-api";
import { fetchStatsMap, greeting, todayLabel } from "@/lib/workspace-stats";

export const dynamic = "force-dynamic";

const ACTIVITY_ICONS: Record<string, IconName> = {
  page: "presentation",
  qa_thread: "message",
  mindmap: "network",
  notebook: "notebook",
};

export default async function WorkbenchPage() {
  const [me, workspacesResult, recentResult, readyResult, capabilitiesResult] =
    await Promise.all([
      serverApi<User>("/api/v1/users/me"),
      serverApi<Workspace[]>("/api/v1/workspaces"),
      serverApi<RecentActivity>("/api/v1/users/me/recent-activity?limit=8"),
      serverApi<Ready>("/readyz"),
      serverApi<Capabilities>("/api/v1/capabilities"),
    ]);

  const user = me.ok ? me.data : null;
  const workspaces = workspacesResult.ok ? workspacesResult.data : [];
  const workspaceIds = new Set(workspaces.map((workspace) => workspace.id));
  const recent = recentResult.ok
    ? recentResult.data.items.filter((item) => workspaceIds.has(item.workspace_id))
    : [];
  const recentWorkspaces = workspaces.slice(0, 3);
  const statsMap = await fetchStatsMap(recentWorkspaces);
  const ready = readyResult.ok ? readyResult.data : null;
  const capabilities = capabilitiesResult.ok ? capabilitiesResult.data : null;

  const displayName = user?.display_name ?? "你";

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 md:px-6 md:py-8">
      <PageHeader
        eyebrow={
          <>
            <span className="mono text-[10px] uppercase tracking-[0.18em] text-faint">
              A 入口
            </span>
            <span className="text-line">/</span>
            <span>{todayLabel()}</span>
          </>
        }
        title={`${greeting()}，${displayName}`}
        description="从上次停下的地方继续；或者新建一个工作区，把资料变成可讲解、可追溯、可沉淀的知识。"
        actions={
          <>
            <Link
              href="/workspaces"
              className={buttonClass("secondary", "md")}
            >
              <Icon name="layers" size={16} />
              我的工作区
            </Link>
            <Link
              href="/workspaces?new=1"
              className={buttonClass("primary", "md")}
            >
              <Icon name="plus" size={16} />
              新建工作区
            </Link>
          </>
        }
      />

      {workspaces.length === 0 ? (
        <div className="mt-8 grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(320px,1fr)]">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>从第一份资料开始</CardTitle>
                <p className="mt-1 text-small text-muted">
                  选择论文 / 教材 / 产品模板，或从空白工作区开始。创建后会进入真实的总览页。
                </p>
              </div>
            </CardHeader>
            <CardContent>
              <CreateWorkspace defaultTemplate="paper" />
            </CardContent>
          </Card>
          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>系统就绪</CardTitle>
              </CardHeader>
              <CardContent>
                <ReadinessMatrix
                  ready={ready}
                  capabilities={capabilities}
                  error={readyResult.ok ? undefined : readyResult.error}
                />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>导入第一份资料</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-small leading-6 text-muted">
                  上传 PDF / TXT / MD，或粘贴网页链接；解析完成后回到工作区生成解读。DOCX / PPTX / XLSX 比赛版暂不支持。
                </p>
                <Link href="/import" className={`${buttonClass("secondary", "md")} mt-3`}>
                  <Icon name="file" size={16} />
                  打开导入中心
                </Link>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : (
        <div className="mt-8 grid gap-6 xl:grid-cols-[minmax(0,1.55fr)_minmax(340px,1fr)]">
          <div className="space-y-8">
            <section>
              <SectionHeader
                title="继续学习"
                description="来自 GET /users/me/recent-activity，并按你所属工作区过滤。"
                action={
                  <span className="mono text-[11px] text-faint">
                    {recent.length} 条真实活动
                  </span>
                }
              />
              <div className="mt-4">
                {recent.length === 0 ? (
                  <EmptyState
                    icon="clock"
                    title="还没有最近活动"
                    description="当工作区里产生解读页、问答线程、导图或笔记本后，这里会显示可继续的入口。"
                    action={
                      <Link href="/workspaces" className={buttonClass("secondary", "md")}>
                        打开工作区
                      </Link>
                    }
                  />
                ) : (
                  <ul className="divide-y divide-line overflow-hidden rounded-md border border-line bg-surface">
                    {recent.map((item) => (
                      <ActivityRow key={`${item.kind}-${item.id}`} item={item} />
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <section>
              <SectionHeader
                title="最近工作区"
                description="封面、镜头计数与流水线状态均来自工作区列表与 stats 端点。"
                action={
                  <Link
                    href="/workspaces"
                    className="inline-flex items-center gap-1 text-small text-signal hover:underline"
                  >
                    全部工作区
                    <Icon name="arrow-right" size={14} />
                  </Link>
                }
              />
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                {recentWorkspaces.map((workspace) => (
                  <WorkspaceCard
                    key={workspace.id}
                    workspace={workspace}
                    stats={statsMap[workspace.id] ?? null}
                  />
                ))}
              </div>
            </section>
          </div>

          <aside className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>新建工作区</CardTitle>
              </CardHeader>
              <CardContent>
                <CreateWorkspace compact />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>系统就绪</CardTitle>
                <Link href="/settings#readiness" className="text-caption text-signal hover:underline">
                  设置
                </Link>
              </CardHeader>
              <CardContent>
                <ReadinessMatrix
                  ready={ready}
                  capabilities={capabilities}
                  error={readyResult.ok ? undefined : readyResult.error}
                  compact
                />
              </CardContent>
            </Card>

            <GapNotice
              compact
              title="收件箱端点尚未提供"
              description="AI 提案、研究更新候选与失败任务需要统一收件箱端点。本页不展示任何虚构待办。"
              endpoints={[
                "GET /api/v1/workspaces/{workspace_id}/proposals",
                "GET /api/v1/notifications",
                "GET /api/v1/workspaces/{workspace_id}/jobs",
              ]}
            />
          </aside>
        </div>
      )}
    </div>
  );
}

function ActivityRow({ item }: { item: ActivityItem }) {
  return (
    <li>
      <Link
        href={activityHref(item)}
        className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-hover"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-line bg-paper text-muted">
          <Icon name={ACTIVITY_ICONS[item.kind] ?? "activity"} size={17} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-small font-medium text-ink">
            {item.title}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-2 text-caption text-faint">
            <span>{activityLabel(item.kind)}</span>
            <span className="text-line">·</span>
            <span className="truncate">{item.workspace_name}</span>
          </span>
        </span>
        <span className="mono hidden shrink-0 text-caption text-faint sm:inline">
          {formatDateTime(item.occurred_at)}
        </span>
        <Icon
          name="chevron-right"
          size={15}
          className="shrink-0 text-faint transition-transform group-hover:translate-x-0.5"
        />
      </Link>
    </li>
  );
}
