import Link from "next/link";

import { Icon, type IconName } from "@/components/icons";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { GapNotice } from "@/components/ui/GapNotice";
import { StatCard } from "@/components/ui/StatCard";
import { EmptyState } from "@/components/ui/States";
import { InspectorShell } from "@/components/workspace/InspectorShell";
import type { ActivityItem, WorkspaceStats } from "@/lib/contracts";
import { activityHref, activityLabel, formatDateTime, pipelineLabel } from "@/lib/format";
import { getRecentActivity, getWorkspace, getWorkspaceStats } from "@/lib/workspace-server";

export const dynamic = "force-dynamic";

const ACTIVITY_ICONS: Record<string, IconName> = {
  page: "presentation",
  qa_thread: "message",
  mindmap: "network",
  notebook: "notebook",
};

const LENS_COUNTS: {
  key: "sources" | "explain" | "map" | "ask" | "research" | "sim" | "notes";
  label: string;
  icon: IconName;
  countKey?: keyof WorkspaceStats["counts"];
  hint: string;
}[] = [
  { key: "sources", label: "资料", icon: "file", countKey: "sources", hint: "导入与解析" },
  { key: "explain", label: "解读", icon: "presentation", countKey: "pages", hint: "PPT 式页面" },
  { key: "map", label: "导图", icon: "network", countKey: "mindmap_nodes", hint: "知识结构" },
  { key: "ask", label: "问答", icon: "message", countKey: "qa_threads", hint: "带来源回答" },
  { key: "research", label: "研究", icon: "compass", countKey: "research_issues", hint: "问题账本" },
  { key: "sim", label: "仿真", icon: "flask", hint: "真实运行" },
  { key: "notes", label: "笔记", icon: "sticky", countKey: "notebooks", hint: "沉淀理解" },
];

export default async function WorkspaceOverviewPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const [workspaceResult, statsResult, recentResult] = await Promise.all([
    getWorkspace(workspaceId),
    getWorkspaceStats(workspaceId),
    getRecentActivity(20),
  ]);

  const workspace = workspaceResult.ok ? workspaceResult.data : null;
  const stats = statsResult.ok ? statsResult.data : null;
  const recent = recentResult.ok
    ? recentResult.data.items.filter((item) => item.workspace_id === workspaceId)
    : [];

  const count = (key?: keyof WorkspaceStats["counts"]) => {
    if (!stats || !key) return "—";
    const value = stats.counts[key];
    return typeof value === "number" ? String(value) : "—";
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <section>
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-h3 font-semibold text-ink">镜头计数</h2>
                <p className="mt-1 text-small text-muted">
                  全部来自 GET /workspaces/{`{id}`}/stats 的真实聚合。
                </p>
              </div>
              {statsResult.ok ? (
                <Badge tone="signal" dot>
                  统计已加载
                </Badge>
              ) : (
                <Badge tone="cinnabar" dot>
                  统计不可用
                </Badge>
              )}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {[
                { label: "资料", key: "sources" as const, icon: "file" as const },
                { label: "解读集", key: "decks" as const, icon: "presentation" as const },
                { label: "解读页", key: "pages" as const, icon: "layout" as const },
                { label: "导图节点", key: "mindmap_nodes" as const, icon: "network" as const },
                { label: "问答线程", key: "qa_threads" as const, icon: "message" as const },
                { label: "研究问题", key: "research_issues" as const, icon: "compass" as const },
                { label: "笔记本", key: "notebooks" as const, icon: "notebook" as const },
              ].map((item) => (
                <StatCard
                  key={item.key}
                  label={item.label}
                  value={count(item.key)}
                  icon={item.icon}
                  hint="真实计数"
                />
              ))}
            </div>
          </section>

          <section className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>流水线状态</CardTitle>
                  <p className="mt-1 text-small text-muted">
                    后端只返回阶段状态，没有 0–100 进度，因此不显示百分比。
                  </p>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {stats ? (
                  (["parse", "index", "deck"] as const).map((key) => (
                    <div key={key} className="flex items-center justify-between gap-3">
                      <span className="text-small text-ink">
                        {key === "parse" ? "资料解析" : key === "index" ? "向量索引" : "解读生成"}
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="mono text-caption text-faint">
                          {pipelineLabel(stats.pipeline[key] ?? "none")}
                        </span>
                        <StatusBadge status={stats.pipeline[key] ?? "none"} />
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-small text-muted">统计数据不可用。</p>
                )}
                <p className="border-t border-line pt-3 text-caption text-faint">
                  单任务进度由 GET /jobs/{`{id}`} 提供；逐任务事件流（SSE /jobs/{`{id}`}/events）尚未提供。
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div>
                  <CardTitle>继续学习</CardTitle>
                  <p className="mt-1 text-small text-muted">本工作区的真实最近活动。</p>
                </div>
                <span className="mono text-caption text-faint">{recent.length} 条</span>
              </CardHeader>
              <CardContent className="p-0">
                {recent.length === 0 ? (
                  <div className="px-5 py-6 text-small text-muted">
                    还没有解读页、问答线程、导图或笔记本活动。
                  </div>
                ) : (
                  <ul className="divide-y divide-line">
                    {recent.slice(0, 5).map((item) => (
                      <li key={`${item.kind}-${item.id}`}>
                        <Link
                          href={activityHref(item)}
                          className="group flex items-center gap-3 px-5 py-2.5 transition-colors hover:bg-surface-hover"
                        >
                          <Icon
                            name={ACTIVITY_ICONS[item.kind] ?? "activity"}
                            size={16}
                            className="text-muted"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-small text-ink">
                              {item.title}
                            </span>
                            <span className="text-caption text-faint">
                              {activityLabel(item.kind)} · {formatDateTime(item.occurred_at)}
                            </span>
                          </span>
                          <Icon
                            name="chevron-right"
                            size={14}
                            className="text-faint transition-transform group-hover:translate-x-0.5"
                          />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </section>

          <section>
            <h2 className="text-h3 font-semibold text-ink">七个镜头</h2>
            <p className="mt-1 text-small text-muted">
              同一个知识对象在镜头之间连续存在；没有接口的镜头会明确说明缺口。
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {LENS_COUNTS.map((lens) => (
                <Link
                  key={lens.key}
                  href={`/w/${workspaceId}/${lens.key}`}
                  className="group rounded-md border border-line bg-surface px-4 py-4 transition-colors hover:border-line-strong hover:bg-surface-hover focus-ring"
                >
                  <div className="flex items-start justify-between">
                    <span className="flex items-center gap-2 text-small font-medium text-ink">
                      <Icon name={lens.icon} size={17} className="text-muted" />
                      {lens.label}
                    </span>
                    <Icon
                      name="arrow-up-right"
                      size={14}
                      className="text-faint transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                    />
                  </div>
                  <p className="mono mt-3 text-2xl font-medium text-ink">
                    {lens.countKey ? count(lens.countKey) : "—"}
                  </p>
                  <p className="mt-0.5 text-caption text-faint">
                    {lens.countKey ? `${lens.hint} · 真实计数` : "列表端点未提供"}
                  </p>
                </Link>
              ))}
            </div>
          </section>

          <GapNotice
            title="本页轮询到的真实缺口"
            description="以下能力尚未实现（端点不存在或明确返回 501），因此总览页不展示提案数、通知和逐任务进度。"
            endpoints={[
              "GET /api/v1/workspaces/{workspace_id}/proposals（501）",
              "GET /api/v1/notifications（未提供）",
              "GET /api/v1/workspaces/{workspace_id}/jobs（未提供，单任务 GET /jobs/{id} 已可用）",
            ]}
            fields={[
              "WorkspaceStatsOut 只提供计数与阶段状态，没有分镜头待处理数与进度百分比",
              "WorkspaceOut 不包含 counts / pipeline，列表页需要对每个工作区额外请求 /stats",
            ]}
          />
        </div>

        <InspectorShell title="总览检查器">
          <InspectorContent
            workspace={workspace}
            stats={stats}
            workspaceId={workspaceId}
            count={count}
          />
        </InspectorShell>
      </div>
    </div>
  );
}

function InspectorContent({
  workspace,
  stats,
  workspaceId,
  count,
}: {
  workspace: { id: string; owner_id: string; created_at: string; last_activity_at: string; version: number } | null;
  stats: WorkspaceStats | null;
  workspaceId: string;
  count: (key?: keyof WorkspaceStats["counts"]) => string;
}) {
  return (
    <div className="space-y-5">
      <section>
        <h3 className="text-caption font-semibold uppercase tracking-wider text-faint">
          工作区
        </h3>
        <dl className="mt-2 space-y-2 text-small">
          <div className="flex justify-between gap-3">
            <dt className="text-muted">ID</dt>
            <dd className="mono max-w-[180px] truncate text-[11px] text-ink" title={workspace?.id}>
              {workspace?.id ?? workspaceId}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">负责人</dt>
            <dd className="mono max-w-[180px] truncate text-[11px] text-ink">
              {workspace?.owner_id ?? "—"}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">版本</dt>
            <dd className="mono text-ink">v{workspace?.version ?? "—"}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">创建时间</dt>
            <dd className="text-ink">{formatDateTime(workspace?.created_at)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">最后活动</dt>
            <dd className="text-ink">{formatDateTime(workspace?.last_activity_at)}</dd>
          </div>
        </dl>
      </section>

      <section>
        <h3 className="text-caption font-semibold uppercase tracking-wider text-faint">
          镜头计数
        </h3>
        <ul className="mt-2 space-y-1.5 text-small">
          {[
            ["资料", "sources"],
            ["解读页", "pages"],
            ["导图节点", "mindmap_nodes"],
            ["问答线程", "qa_threads"],
            ["研究问题", "research_issues"],
            ["笔记本", "notebooks"],
          ].map(([label, key]) => (
            <li key={key} className="flex items-center justify-between">
              <span className="text-muted">{label}</span>
              <span className="mono text-ink">{count(key as keyof WorkspaceStats["counts"])}</span>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h3 className="text-caption font-semibold uppercase tracking-wider text-faint">
          流水线
        </h3>
        <ul className="mt-2 space-y-2">
          {stats ? (
            (["parse", "index", "deck"] as const).map((key) => (
              <li key={key} className="flex items-center justify-between gap-2">
                <span className="text-small text-muted">
                  {key === "parse" ? "解析" : key === "index" ? "索引" : "解读"}
                </span>
                <StatusBadge status={stats.pipeline[key] ?? "none"} />
              </li>
            ))
          ) : (
            <li className="text-small text-muted">统计不可用</li>
          )}
        </ul>
      </section>

      <section className="rounded-sm border border-amber/30 bg-amber/5 px-3 py-2">
        <p className="text-caption font-medium text-ink">待处理提案 / 通知</p>
        <p className="mt-1 text-caption text-muted">
          缺少 GET /workspaces/{`{id}`}/proposals 与 GET /notifications，本检查器不展示虚构待办。
        </p>
      </section>
    </div>
  );
}
