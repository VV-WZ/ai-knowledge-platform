import Link from "next/link";

import { Icon, type IconName } from "@/components/icons";
import { TeacherMascot } from "@/components/mascot/TeacherMascot";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/Badge";
import { SectionHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { CreateWorkspace } from "@/components/workspace/CreateWorkspace";
import type {
  ActivityItem,
  RecentActivity,
  SourceList,
  SourceSummary,
  User,
  Workspace,
  WorkspaceStats,
} from "@/lib/contracts";
import {
  activityHref,
  activityLabel,
  formatDateTime,
  templateLabel,
} from "@/lib/format";
import { serverApi } from "@/lib/server-api";
import { fetchStatsMap, greeting, todayLabel } from "@/lib/workspace-stats";

export const dynamic = "force-dynamic";

const ACTIVITY_ICONS: Record<string, IconName> = {
  page: "presentation",
  qa_thread: "message",
  mindmap: "network",
  notebook: "notebook",
};

const TEMPLATE_ICONS: Record<string, IconName> = {
  paper: "file",
  textbook: "book",
  product: "folder",
  device: "layers",
  free: "grid",
  custom: "layout",
};

export default async function WorkbenchPage() {
  const [me, workspacesResult, recentResult] = await Promise.all([
    serverApi<User>("/api/v1/users/me"),
    serverApi<Workspace[]>("/api/v1/workspaces"),
    serverApi<RecentActivity>("/api/v1/users/me/recent-activity?limit=8"),
  ]);

  const user = me.ok ? me.data : null;
  const workspaces = workspacesResult.ok ? workspacesResult.data : [];
  const workspaceIds = new Set(workspaces.map((workspace) => workspace.id));
  const recent = recentResult.ok
    ? recentResult.data.items.filter((item) => workspaceIds.has(item.workspace_id))
    : [];
  const recentAvailable = recentResult.ok;

  const workspacesFailed = !workspacesResult.ok;
  const statsWorkspaces = workspaces.slice(0, 6);
  const statsMap = await fetchStatsMap(statsWorkspaces);
  const sourceResults = await Promise.all(
    workspaces.slice(0, 3).map((workspace) =>
      serverApi<SourceList>(`/api/v1/workspaces/${workspace.id}/sources?limit=4`),
    ),
  );
  const sourcesFailed = sourceResults.some((result) => !result.ok);
  const recentSources = sourceResults
    .flatMap((result) => (result.ok ? result.data.items : []))
    .sort(
      (left, right) =>
        new Date(right.updated_at).getTime() - new Date(left.updated_at).getTime(),
    )
    .slice(0, 5);

  const totals = sumCounts(statsMap);
  const displayName = user?.display_name ?? "你";
  const primaryWorkspace = workspaces[0];

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6 md:px-6 md:py-8">
      <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-subtle">
        <div className="grid gap-6 p-6 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-center lg:p-8">
          <div className="min-w-0">
            <h1 className="font-display text-h1 font-semibold text-ink">
              {greeting()}，{displayName}
            </h1>
            <p className="mt-3 max-w-2xl text-pretty text-body leading-6 text-muted">
              把资料收进同一个工作区，让解读、问答、知识图谱与笔记共享同一条证据链。
              从上次停下的地方继续，或者上传一份新资料。
            </p>
            <p className="mt-2 text-caption text-faint">{todayLabel()}</p>

            {workspaces.length > 0 ? (
              <dl className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3">
                <StatItem icon="layers" label="工作区" value={workspaces.length} />
                <StatItem
                  icon="folder"
                  label="资料"
                  value={totals.sources ?? "—"}
                />
                <StatItem icon="presentation" label="解读页" value={totals.pages ?? "—"} />
                <StatItem icon="notebook" label="笔记" value={totals.notebooks ?? "—"} />
              </dl>
            ) : null}

            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              {workspaces.length > 0 ? (
                <>
                  <Link href="/import" className={buttonClass("primary", "md")}>
                    <Icon name="upload" size={16} />
                    上传资料
                  </Link>
                  <Link href="/workspaces?new=1" className={buttonClass("secondary", "md")}>
                    <Icon name="plus" size={16} />
                    新建工作区
                  </Link>
                  {primaryWorkspace ? (
                    <Link
                      href={`/w/${primaryWorkspace.id}/overview`}
                      className={buttonClass("ghost", "md")}
                    >
                      打开最近工作区
                      <Icon name="arrow-right" size={15} />
                    </Link>
                  ) : null}
                </>
              ) : (
                <Link
                  href="/workspaces?new=1"
                  className={buttonClass("primary", "md")}
                >
                  <Icon name="plus" size={16} />
                  创建第一个工作区
                </Link>
              )}
            </div>
          </div>

          <div className="relative hidden h-full min-h-[190px] flex-col justify-between rounded-xl bg-primary-soft/70 p-5 lg:flex">
            <div className="flex items-start gap-3">
              <TeacherMascot size={84} />
              <div className="pt-1">
                <p className="text-small font-semibold text-ink">AI 研究助手</p>
                <p className="mt-1 text-micro leading-5 text-muted">
                  基于你的资料回答，保留引用与原文定位。
                </p>
              </div>
            </div>
            <Link
              href={
                primaryWorkspace
                  ? `/w/${primaryWorkspace.id}/ask`
                  : "/workspaces?new=1"
              }
              className="mt-4 inline-flex items-center gap-1.5 self-start rounded-full bg-surface px-3 py-1.5 text-micro font-medium text-primary shadow-subtle transition-colors hover:bg-surface-hover"
            >
              {primaryWorkspace ? "开始一次文献问答" : "先创建工作区"}
              <Icon name="arrow-up-right" size={13} />
            </Link>
          </div>
        </div>
      </section>

      {workspacesFailed ? (
        <div className="mt-6">
          <ErrorState
            title="工作区列表暂时不可用"
            message="没有用空状态代替真实数据。请稍后重试；已有资料不受影响。"
            action={
              <Link href="/w" className={buttonClass("secondary", "md")}>
                重新加载
              </Link>
            }
          />
        </div>
      ) : workspaces.length === 0 ? (
        <Onboarding />
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_336px]">
          <div className="min-w-0 space-y-8">
            <UploadCard hasSources={(totals.sources ?? 0) > 0} />

            <section>
              <SectionHeader
                title="继续阅读"
                description="从最近产生的解读、问答与笔记继续。"
                action={
                  <span className="mono text-micro text-faint">
                    {recent.length} 条记录
                  </span>
                }
              />
              <div className="mt-3">
                {recent.length > 0 ? (
                  <ul className="divide-y divide-line">
                    {recent.map((item) => (
                      <ActivityRow key={`${item.kind}-${item.id}`} item={item} />
                    ))}
                  </ul>
                ) : (
                  <EmptyState
                    icon="clock"
                    title={recentAvailable ? "还没有阅读记录" : "活动流尚未接入"}
                    description={
                      recentAvailable
                        ? "生成解读页后，这里会出现可继续的阅读入口。"
                        : "当前不会展示任何推测出来的阅读进度；已有工作区与资料仍然可以正常使用。"
                    }
                    action={
                      primaryWorkspace ? (
                        <Link
                          href={`/w/${primaryWorkspace.id}/explain`}
                          className={buttonClass("secondary", "md")}
                        >
                          打开解读
                        </Link>
                      ) : null
                    }
                  />
                )}
              </div>
            </section>

            <section>
              <SectionHeader
                title="最近资料"
                description="来自最近三个工作区的真实资料记录。"
                action={
                  <Link
                    href="/datasets"
                    className="inline-flex items-center gap-1 text-small text-primary hover:underline"
                  >
                    全部资料
                    <Icon name="arrow-right" size={14} />
                  </Link>
                }
              />
              <div className="mt-3">
                {recentSources.length > 0 ? (
                  <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
                    {recentSources.map((source) => (
                      <SourceRow
                        key={source.id}
                        source={source}
                        workspaceName={
                          workspaces.find((workspace) => workspace.id === source.workspace_id)
                            ?.name ?? "工作区"
                        }
                      />
                    ))}
                  </ul>
                ) : sourcesFailed ? (
                  <ErrorState
                    title="资料列表加载失败"
                    message="没有展示推测内容；请稍后刷新，或进入工作区查看资料。"
                    action={
                      <Link href="/w" className={buttonClass("secondary", "md")}>
                        重新加载
                      </Link>
                    }
                  />
                ) : (
                  <EmptyState
                    icon="upload"
                    title="还在等第一份资料"
                    description="上传 PDF / TXT / MD，解析完成后就能生成解读与问答。"
                    action={
                      <Link href="/import" className={buttonClass("secondary", "md")}>
                        <Icon name="upload" size={16} />
                        上传资料
                      </Link>
                    }
                  />
                )}
              </div>
            </section>

            <section>
              <SectionHeader
                title="我的工作区"
                description="按最近活动时间排列。"
                action={
                  <Link
                    href="/workspaces"
                    className="inline-flex items-center gap-1 text-small text-primary hover:underline"
                  >
                    全部工作区
                    <Icon name="arrow-right" size={14} />
                  </Link>
                }
              />
              <div className="mt-3 overflow-hidden rounded-lg border border-line bg-surface">
                <div className="hidden items-center justify-between border-b border-line bg-surface-subtle px-4 py-2 text-caption text-faint sm:flex">
                  <span>工作区</span>
                  <span>内容量</span>
                </div>
                <ul className="divide-y divide-line">
                  {workspaces.slice(0, 6).map((workspace) => (
                    <WorkspaceRow
                      key={workspace.id}
                      workspace={workspace}
                      stats={statsMap[workspace.id] ?? null}
                    />
                  ))}
                </ul>
              </div>
            </section>
          </div>

          <aside className="min-w-0 space-y-5">
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>最近活动</CardTitle>
                  <p className="mt-1 text-caption text-muted">按工作区最后活动时间</p>
                </div>
                <Icon name="activity" size={16} className="text-faint" />
              </CardHeader>
              <CardContent className="pt-4">
                <ul className="space-y-3">
                  {workspaces.slice(0, 4).map((workspace) => (
                    <li key={workspace.id}>
                      <Link
                        href={`/w/${workspace.id}/overview`}
                        className="flex items-start gap-2.5 rounded-sm px-1 py-1 transition-colors hover:bg-surface-hover"
                      >
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary/60" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-caption font-medium text-ink">
                            {workspace.name}
                          </span>
                          <span className="block text-micro text-faint">
                            {formatDateTime(workspace.last_activity_at)}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
                <p className="mt-4 border-t border-line pt-3 text-micro leading-5 text-faint">
                  这里只展示工作区的真实最后活动时间；详细事件流接入后会补充完整记录。
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>快速开始</CardTitle>
              </CardHeader>
              <CardContent className="pt-4">
                <div className="space-y-1">
                  <QuickLink href="/import" icon="upload" label="导入资料" hint="PDF / TXT / MD" />
                  <QuickLink
                    href={primaryWorkspace ? `/w/${primaryWorkspace.id}/research` : "/workspaces"}
                    icon="compass"
                    label="提出问题"
                    hint="研究问题账本"
                  />
                  <QuickLink href="/notebooks" icon="notebook" label="写一条笔记" hint="沉淀理解" />
                  <QuickLink href="/settings" icon="settings" label="偏好与账户" hint="主题 / 模型状态" />
                </div>
              </CardContent>
            </Card>
          </aside>
        </div>
      )}
    </div>
  );
}

function StatItem({
  icon,
  label,
  value,
}: {
  icon: IconName;
  label: string;
  value: number | string;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-surface-hover text-muted">
        <Icon name={icon} size={14} />
      </span>
      <div>
        <dt className="text-caption text-muted">{label}</dt>
        <dd className="mono text-small font-semibold leading-5 text-ink">{value}</dd>
      </div>
    </div>
  );
}

function UploadCard({ hasSources }: { hasSources: boolean }) {
  return (
    <section className="rounded-lg border border-dashed border-primary/25 bg-primary-soft/35 p-5 md:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-surface text-primary shadow-subtle">
            <Icon name="upload" size={20} />
          </span>
          <div className="min-w-0">
            <h2 className="text-body font-semibold text-ink">
              {hasSources ? "继续添加资料" : "从第一份资料开始"}
            </h2>
            <p className="mt-1 max-w-xl text-pretty text-small leading-5 text-muted">
              支持 PDF / TXT / MD；解析完成后可以生成解读、导图与带来源的问答。DOCX / PPTX / XLSX 比赛版暂不支持。
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link href="/import" className={buttonClass("secondary", "md")}>
            <Icon name="upload" size={16} />
            上传资料
          </Link>
          <Link href="/workspaces?new=1" className={buttonClass("ghost", "md")}>
            新建工作区
          </Link>
        </div>
      </div>
    </section>
  );
}

function Onboarding() {
  return (
    <div className="mt-6 grid items-start gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>创建第一个工作区</CardTitle>
            <p className="mt-1 text-small text-muted">
              论文、教材、产品或自由整理，都从同一个工作区开始。
            </p>
          </div>
        </CardHeader>
        <CardContent>
          <CreateWorkspace defaultTemplate="paper" />
        </CardContent>
      </Card>

      <Card>
        <details className="group">
          <summary className="focus-ring flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-5 py-4 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0">
              <span className="block text-body font-semibold text-ink">三步开始</span>
              <span className="mt-0.5 block text-caption text-muted">
                上传资料、生成解读、提问与沉淀
              </span>
            </span>
            <Icon
              name="chevron-down"
              size={16}
              className="shrink-0 text-faint transition-transform duration-180 ease-signal motion-reduce:transition-none group-open:rotate-180"
            />
          </summary>
          <CardContent className="pt-0">
            <ol className="space-y-4">
              {[
                ["上传资料", "导入 PDF 或文档，系统会保存原文与解析结果。"],
                ["生成解读", "把资料变成一页页可追溯的讲解与知识结构。"],
                ["提问与沉淀", "带着来源提问，把结论收进笔记与研究问题。"],
              ].map(([title, description], index) => (
                <li key={title} className="flex gap-3">
                  <span className="mono flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-caption font-semibold text-primary">
                    {index + 1}
                  </span>
                  <span>
                    <span className="block text-small font-medium text-ink">{title}</span>
                    <span className="mt-0.5 block text-caption leading-5 text-muted">
                      {description}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
            <div className="mt-5 flex items-center gap-3 border-l-2 border-line pl-3">
              <TeacherMascot size={48} variant="head" />
              <p className="text-caption leading-5 text-muted">
                我是你的 AI 研究助手。准备好资料后，我会帮你把内容讲清楚，并标明每一条结论的来源。
              </p>
            </div>
          </CardContent>
        </details>
      </Card>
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
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
          <Icon name={ACTIVITY_ICONS[item.kind] ?? "activity"} size={16} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-small font-medium text-ink">
            {item.title}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-2 text-micro text-faint">
            <span>{activityLabel(item.kind)}</span>
            <span className="text-line-strong">|</span>
            <span className="truncate">{item.workspace_name}</span>
          </span>
        </span>
        <span className="mono hidden shrink-0 text-micro text-faint sm:inline">
          {formatDateTime(item.occurred_at)}
        </span>
        <Icon
          name="chevron-right"
          size={15}
          className="shrink-0 text-faint transition-transform motion-reduce:transition-none group-hover:translate-x-0.5"
        />
      </Link>
    </li>
  );
}

function SourceRow({
  source,
  workspaceName,
}: {
  source: SourceSummary;
  workspaceName: string;
}) {
  return (
    <li>
      <Link
        href={`/w/${source.workspace_id}/sources`}
        className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-hover"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-hover text-muted">
          <Icon name="file" size={16} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-small font-medium text-ink">
            {source.title}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-2 text-micro text-faint">
            <span className="truncate">{workspaceName}</span>
            <span className="text-line-strong">|</span>
            <span className="mono">{formatDateTime(source.updated_at)}</span>
          </span>
        </span>
        <StatusBadge status={source.status} showDot={false} className="hidden sm:inline-flex" />
        <Icon
          name="chevron-right"
          size={15}
          className="shrink-0 text-faint transition-transform motion-reduce:transition-none group-hover:translate-x-0.5"
        />
      </Link>
    </li>
  );
}

function WorkspaceRow({
  workspace,
  stats,
}: {
  workspace: Workspace;
  stats: WorkspaceStats | null;
}) {
  return (
    <li>
      <Link
        href={`/w/${workspace.id}/overview`}
        className="group flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-surface-hover sm:flex-row sm:items-center"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
          <Icon name={TEMPLATE_ICONS[workspace.template] ?? "layers"} size={16} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="truncate text-small font-medium text-ink">
              {workspace.name}
            </span>
            <StatusBadge status={workspace.status} showDot={false} />
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-2 text-micro text-faint">
            <span>{templateLabel(workspace.template)}</span>
            <span className="text-line-strong">|</span>
            <span className="mono">{formatDateTime(workspace.last_activity_at)}</span>
          </span>
        </span>
        <span className="mono flex shrink-0 items-center gap-4 text-micro text-muted">
          <span>资料 {count(stats, "sources")}</span>
          <span>解读 {count(stats, "pages")}</span>
          <span className="hidden sm:inline">节点 {count(stats, "mindmap_nodes")}</span>
        </span>
        <Icon
          name="chevron-right"
          size={16}
          className="hidden shrink-0 text-faint transition-transform motion-reduce:transition-none group-hover:translate-x-0.5 sm:block"
        />
      </Link>
    </li>
  );
}

function QuickLink({
  href,
  icon,
  label,
  hint,
}: {
  href: string;
  icon: IconName;
  label: string;
  hint: string;
}) {
  return (
    <Link
      href={href}
      className="flex items-center gap-2.5 rounded-sm px-2 py-2 transition-colors hover:bg-surface-hover"
    >
      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-surface-hover text-muted">
        <Icon name={icon} size={14} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-caption font-medium text-ink">{label}</span>
        <span className="block text-micro text-faint">{hint}</span>
      </span>
      <Icon name="chevron-right" size={13} className="text-faint" />
    </Link>
  );
}

function count(stats: WorkspaceStats | null, key: string): string {
  if (!stats) return "—";
  const value = stats.counts[key];
  return typeof value === "number" ? String(value) : "—";
}

function sumCounts(
  statsMap: Record<string, WorkspaceStats | null>,
): Partial<Record<"sources" | "pages" | "notebooks", number>> {
  const values = Object.values(statsMap).filter(
    (stats): stats is WorkspaceStats => stats !== null,
  );
  if (values.length === 0) return {};
  const sum = (key: string) =>
    values.reduce((total, stats) => total + (stats.counts[key] ?? 0), 0);
  return {
    sources: sum("sources"),
    pages: sum("pages"),
    notebooks: sum("notebooks"),
  };
}
