"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { Icon } from "@/components/icons";
import { Badge, type Tone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { clientApi } from "@/lib/client-api";
import type {
  KnowledgeGraph,
  KnowledgeItem,
  KnowledgeSearch,
  KnowledgeSummary,
  WorkspaceOption,
} from "@/lib/memory-types";

const KIND_LABELS: Record<string, string> = {
  source: "资料",
  page: "解读页",
  note: "笔记",
  memory: "记忆",
};

const KIND_TONES: Record<string, Tone> = {
  source: "signal",
  page: "iris",
  note: "amber",
  memory: "sage",
};

const KIND_ICONS: Record<string, "file-text" | "presentation" | "notebook" | "layers"> = {
  source: "file-text",
  page: "presentation",
  note: "notebook",
  memory: "layers",
};

const KIND_FILTERS = [
  { key: "all", label: "全部" },
  { key: "source", label: "资料" },
  { key: "page", label: "解读页" },
  { key: "note", label: "笔记" },
  { key: "memory", label: "记忆" },
] as const;

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", { hour12: false });
}

type Notice = { tone: "ok" | "warn" | "error"; text: string } | null;

export function KnowledgeWorkbench() {
  const [data, setData] = useState<KnowledgeSearch | null>(null);
  const [graph, setGraph] = useState<KnowledgeGraph | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceOption[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [summary, setSummary] = useState<KnowledgeSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [kind, setKind] = useState<(typeof KIND_FILTERS)[number]["key"]>("all");
  const [detailOpen, setDetailOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      q: submittedQuery,
      limit: "200",
    });
    if (workspaceId) params.set("workspace_id", workspaceId);
    const graphParams = new URLSearchParams({
      q: submittedQuery,
      limit: "200",
    });
    if (workspaceId) graphParams.set("workspace_id", workspaceId);

    const [searchRes, graphRes, wsRes] = await Promise.all([
      clientApi<KnowledgeSearch>(`/api/v1/knowledge?${params.toString()}`),
      clientApi<KnowledgeGraph>(`/api/v1/knowledge/graph?${graphParams.toString()}`),
      clientApi<WorkspaceOption[]>("/api/v1/workspaces"),
    ]);
    if (!searchRes.ok) {
      setError(searchRes.error);
      setLoading(false);
      return;
    }
    setData(searchRes.data);
    setGraph(graphRes.ok ? graphRes.data : null);
    if (wsRes.ok) setWorkspaces(wsRes.data);
    setSelectedId((current) => {
      if (current && searchRes.data.items.some((item) => item.id === current)) return current;
      return searchRes.data.items[0]?.id ?? null;
    });
    setLoading(false);
  }, [workspaceId, submittedQuery]);

  useEffect(() => {
    void load();
  }, [load]);

  const itemsById = useMemo(() => {
    const map = new Map<string, KnowledgeItem>();
    (graph?.items ?? data?.items ?? []).forEach((item) => map.set(item.id, item));
    return map;
  }, [graph, data]);

  const selected = selectedId ? itemsById.get(selectedId) ?? null : null;

  const related = useMemo(() => {
    if (!graph || !selected) return [];
    return graph.links
      .filter((link) => link.from_id === selected.id || link.to_id === selected.id)
      .map((link) => {
        const otherId = link.from_id === selected.id ? link.to_id : link.from_id;
        return {
          link,
          item: itemsById.get(otherId) ?? null,
        };
      })
      .filter((entry) => entry.item)
      .slice(0, 12);
  }, [graph, selected, itemsById]);

  const kindCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of data?.items ?? []) {
      counts[item.kind] = (counts[item.kind] ?? 0) + 1;
    }
    return counts;
  }, [data?.items]);

  const visibleItems = useMemo(() => {
    const items = data?.items ?? [];
    return kind === "all" ? items : items.filter((item) => item.kind === kind);
  }, [data?.items, kind]);

  async function runSummary() {
    if (!workspaceId) {
      setNotice({ tone: "warn", text: "请先选择工作区，再生成知识库总结" });
      return;
    }
    const result = await clientApi<KnowledgeSummary>(
      `/api/v1/workspaces/${workspaceId}/knowledge/summary`,
      { method: "POST" },
    );
    if (!result.ok) {
      setNotice({
        tone: result.status === 503 ? "warn" : "error",
        text:
          result.status === 503
            ? `模型总结未生成：${result.error}。系统不会用规则拼接冒充模型总结。`
            : `知识库总结失败（${result.status}）：${result.error}`,
      });
      return;
    }
    setSummary(result.data);
    setNotice({ tone: "ok", text: "知识库总结已生成" });
  }

  const status = data?.status;
  const embeddingReady = status?.embedding_configured ?? false;

  if (loading && !data) {
    return (
      <div className="mx-auto flex h-[calc(100dvh-6rem)] min-h-[600px] max-w-[1500px] flex-col overflow-hidden">
        <div className="shrink-0 border-b border-line bg-surface px-4 py-4 md:px-6">
          <h1 className="font-display text-[22px] font-semibold text-ink">知识库</h1>
          <p className="mt-1 text-[12px] text-muted">正在聚合资料、解读页、笔记与工作区记忆…</p>
        </div>
        <div className="flex min-h-0 flex-1">
          <div className="hidden w-56 shrink-0 border-r border-line bg-surface p-3 lg:block">
            {Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="mb-2 h-9 animate-pulse rounded-sm bg-surface-hover" />
            ))}
          </div>
          <div className="flex-1 space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="h-16 animate-pulse rounded-md border border-line bg-surface" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-3xl px-5 py-10">
        <h1 className="font-display text-[22px] font-semibold text-ink">知识库</h1>
        <div className="mt-4 rounded-md border border-cinnabar/30 bg-cinnabar/5 px-4 py-4">
          <p className="text-[13px] font-semibold text-cinnabar">知识库加载失败</p>
          <p className="mt-1 text-[12px] leading-5 text-cinnabar/90">{error}</p>
          <Button variant="secondary" className="mt-3" onClick={() => void load()}>
            重试
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex h-[calc(100dvh-6rem)] min-h-[600px] max-w-[1500px] flex-col overflow-hidden bg-paper">
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-2.5 md:px-6">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <Icon name="database" size={15} className="text-signal" />
            <h1 className="font-display text-[18px] font-semibold text-ink">知识库</h1>
            <Badge tone="muted">{data?.total ?? 0} 条</Badge>
            {status?.duplicate_groups ? (
              <Badge tone="amber">{status.duplicate_groups} 组重复候选</Badge>
            ) : null}
          </div>
          <p className="mt-0.5 truncate text-[10px] text-faint">
            资料、解读页、笔记与记忆统一检索；关联与去重基于规则和相似度，不依赖模型
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button variant="secondary" size="sm" onClick={() => void load()} disabled={loading}>
            <Icon name="refresh" size={13} />
            刷新
          </Button>
          <Button variant="secondary" size="sm" onClick={() => void runSummary()}>
            <Icon name="sparkles" size={13} />
            模型总结
          </Button>
        </div>
      </header>

      {notice ? (
        <div
          className={cn(
            "flex shrink-0 items-start justify-between gap-3 border-b px-4 py-2 text-[11px] md:px-6",
            notice.tone === "ok"
              ? "border-sage/30 bg-sage/10 text-sage"
              : notice.tone === "warn"
                ? "border-amber/30 bg-amber/10 text-amber"
                : "border-cinnabar/30 bg-cinnabar/10 text-cinnabar",
          )}
        >
          <span className="break-words">{notice.text}</span>
          <button className="text-faint hover:text-ink" onClick={() => setNotice(null)}>
            <Icon name="x" size={13} />
          </button>
        </div>
      ) : null}

      {!embeddingReady ? (
        <div className="shrink-0 border-b border-amber/25 bg-amber/[0.07] px-4 py-1.5 text-[10px] leading-5 text-amber md:px-6">
          嵌入模型未配置：当前使用关键词与文本相似度检索和去重，不展示伪造的向量相似度。
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <aside className="hidden w-56 shrink-0 flex-col border-r border-line bg-surface lg:flex">
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-3">
            <p className="text-[9px] uppercase tracking-[0.14em] text-faint">知识类型</p>
            <div className="mt-1.5 space-y-0.5">
              {KIND_FILTERS.map((filter) => {
                const count =
                  filter.key === "all" ? data?.items.length ?? 0 : kindCounts[filter.key] ?? 0;
                return (
                  <button
                    key={filter.key}
                    type="button"
                    onClick={() => setKind(filter.key)}
                    className={cn(
                      "flex w-full items-center justify-between rounded-sm px-2 py-1.5 text-left text-[11px] transition-colors",
                      kind === filter.key
                        ? "bg-signal/10 font-medium text-signal"
                        : "text-muted hover:bg-surface-hover hover:text-ink",
                    )}
                  >
                    <span className="flex items-center gap-1.5">
                      <Icon
                        name={
                          filter.key === "all"
                            ? "database"
                            : KIND_ICONS[filter.key] ?? "file-text"
                        }
                        size={13}
                      />
                      {filter.label}
                    </span>
                    <span className="mono text-[9px] text-faint">{count}</span>
                  </button>
                );
              })}
            </div>

            <p className="mt-4 text-[9px] uppercase tracking-[0.14em] text-faint">工作区</p>
            <div className="mt-1.5 space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setWorkspaceId("");
                  setSummary(null);
                }}
                className={cn(
                  "flex w-full items-center justify-between rounded-sm px-2 py-1.5 text-left text-[11px]",
                  workspaceId === ""
                    ? "bg-ink text-paper"
                    : "text-muted hover:bg-surface-hover hover:text-ink",
                )}
              >
                全部工作区
                <span className="mono text-[9px] opacity-70">{workspaces.length}</span>
              </button>
              {workspaces.map((workspace) => (
                <button
                  key={workspace.id}
                  type="button"
                  onClick={() => {
                    setWorkspaceId(workspace.id);
                    setSummary(null);
                  }}
                  className={cn(
                    "block w-full truncate rounded-sm px-2 py-1.5 text-left text-[11px]",
                    workspaceId === workspace.id
                      ? "bg-ink text-paper"
                      : "text-muted hover:bg-surface-hover hover:text-ink",
                  )}
                  title={workspace.name}
                >
                  {workspace.name}
                </button>
              ))}
            </div>

            <p className="mt-4 text-[9px] uppercase tracking-[0.14em] text-faint">概览</p>
            <div className="mt-1.5 space-y-1">
              {[
                { label: "资料", value: status?.sources ?? 0, hint: `${status?.sources_ready ?? 0} 已就绪` },
                { label: "解读页", value: status?.pages ?? 0 },
                { label: "笔记", value: status?.notes ?? 0 },
                { label: "工作区记忆", value: status?.memory_facts ?? 0 },
                { label: "重复候选", value: status?.duplicate_groups ?? 0 },
              ].map((item) => (
                <div key={item.label} className="flex items-center justify-between text-[10px]">
                  <span className="text-muted">{item.label}</span>
                  <span className="mono text-ink">
                    {item.value}
                    {item.hint ? <span className="ml-1 text-[8px] text-faint">{item.hint}</span> : null}
                  </span>
                </div>
              ))}
            </div>

            {status?.index_status && Object.keys(status.index_status).length > 0 ? (
              <div className="mt-4 rounded-sm border border-line bg-paper/50 px-2 py-1.5">
                <p className="text-[9px] text-faint">索引状态</p>
                <p className="mono mt-0.5 break-words text-[9px] leading-4 text-muted">
                  {Object.entries(status.index_status)
                    .map(([key, value]) => `${key} ${value}`)
                    .join(" · ")}
                </p>
              </div>
            ) : null}
          </div>
        </aside>

        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          <form
            className="flex shrink-0 items-center gap-1.5 border-b border-line bg-surface px-3 py-2"
            onSubmit={(event) => {
              event.preventDefault();
              setSubmittedQuery(query.trim());
            }}
          >
            <label className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-sm border border-line bg-paper/60 px-2">
              <Icon name="search" size={13} className="shrink-0 text-faint" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索标题、摘要、标签…"
                className="min-w-0 flex-1 bg-transparent text-[12px] text-ink outline-none placeholder:text-faint"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="text-[9px] text-faint hover:text-ink"
                >
                  清空
                </button>
              ) : null}
            </label>
            <Button type="submit" size="sm" variant="primary">
              搜索
            </Button>
            <select
              value={workspaceId}
              onChange={(event) => {
                setWorkspaceId(event.target.value);
                setSummary(null);
              }}
              className="h-8 max-w-[150px] rounded-sm border border-line bg-surface px-1.5 text-[11px] text-ink lg:hidden"
              aria-label="工作区范围"
            >
              <option value="">全部工作区</option>
              {workspaces.map((workspace) => (
                <option key={workspace.id} value={workspace.id}>
                  {workspace.name}
                </option>
              ))}
            </select>
          </form>

          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-3">
            {submittedQuery ? (
              <p className="mb-2 text-[10px] text-faint">
                搜索“{submittedQuery}” · {visibleItems.length} 条
              </p>
            ) : null}
            {visibleItems.length === 0 ? (
              <div className="rounded-lg border border-dashed border-line bg-surface/60 px-5 py-12 text-center">
                <Icon name="database" size={22} className="mx-auto text-faint" />
                <p className="mt-2 text-[13px] font-medium text-ink">没有匹配的知识条目</p>
                <p className="mt-1 text-[11px] text-muted">
                  导入资料并生成解读页后会自动聚合；也可以先在「长期记忆」页扫描工作区。
                </p>
              </div>
            ) : (
              <div className="overflow-hidden rounded-lg border border-line bg-surface">
                {visibleItems.map((item) => {
                  const active = selectedId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(item.id);
                        setDetailOpen(true);
                      }}
                      className={cn(
                        "flex w-full items-start gap-2.5 border-b border-line px-3 py-2.5 text-left transition-colors last:border-b-0",
                        active ? "bg-signal/[0.06]" : "hover:bg-surface-hover",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border",
                          active
                            ? "border-signal/30 bg-signal/10 text-signal"
                            : "border-line bg-paper/60 text-muted",
                        )}
                      >
                        <Icon name={KIND_ICONS[item.kind] ?? "file-text"} size={13} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-ink">
                            {item.title}
                          </span>
                          <Badge tone={KIND_TONES[item.kind] ?? "muted"}>
                            {KIND_LABELS[item.kind] ?? item.kind}
                          </Badge>
                        </span>
                        <span className="mt-0.5 line-clamp-2 block text-[11px] leading-5 text-muted">
                          {item.snippet}
                        </span>
                        <span className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="mono text-[9px] text-faint">{item.workspace_name}</span>
                          {item.tags.slice(0, 3).map((tag) => (
                            <span
                              key={tag}
                              className="rounded-full border border-line px-1.5 py-0.5 text-[9px] text-muted"
                            >
                              #{tag}
                            </span>
                          ))}
                          <span className="mono ml-auto text-[9px] text-faint">
                            {formatTime(item.updated_at)}
                          </span>
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </main>

        {detailOpen ? (
          <button
            type="button"
            aria-label="关闭条目详情"
            className="fixed inset-0 top-14 z-30 bg-ink/30 backdrop-blur-[1px] xl:hidden"
            onClick={() => setDetailOpen(false)}
          />
        ) : null}
        <aside
          className={cn(
            "w-[360px] shrink-0 flex-col overflow-hidden border-l border-line bg-surface xl:flex",
            detailOpen
              ? "fixed inset-y-0 right-0 top-14 z-40 flex w-[90vw] max-w-sm shadow-2xl xl:static xl:z-auto xl:w-[360px] xl:max-w-none"
              : "hidden",
          )}
        >
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-line px-3">
            <span className="text-[11px] font-semibold text-ink">条目详情</span>
            <button
              type="button"
              onClick={() => setDetailOpen(false)}
              className="flex h-6 w-6 items-center justify-center rounded-sm text-muted hover:bg-surface-hover xl:hidden"
              aria-label="关闭"
            >
              <Icon name="x" size={13} />
            </button>
          </div>
          <div className="scroll-thin min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
            {summary ? (
              <section className="rounded-md border border-iris/30 bg-iris/[0.05] px-3 py-2.5">
                <div className="flex items-center gap-1.5">
                  <Icon name="sparkles" size={12} className="text-iris" />
                  <p className="text-[11px] font-semibold text-ink">模型总结</p>
                  <Badge tone="iris">AI</Badge>
                  <span className="mono ml-auto text-[9px] text-faint">
                    {summary.item_count} 条
                  </span>
                </div>
                <p className="mt-1.5 whitespace-pre-wrap text-[11px] leading-5 text-ink">
                  {summary.summary}
                </p>
                <p className="mono mt-1 text-[9px] text-faint">{summary.model}</p>
              </section>
            ) : null}

            {!selected ? (
              <p className="py-8 text-center text-[11px] text-muted">
                选择左侧条目查看详情与关联。
              </p>
            ) : (
              <>
                <section>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={KIND_TONES[selected.kind] ?? "muted"}>
                      {KIND_LABELS[selected.kind] ?? selected.kind}
                    </Badge>
                    <span className="mono text-[9px] text-faint">
                      {formatTime(selected.updated_at)}
                    </span>
                  </div>
                  <h2 className="mt-1.5 text-[14px] font-semibold leading-6 text-ink">
                    {selected.title}
                  </h2>
                  <p className="mt-1 text-[11px] leading-5 text-muted">{selected.snippet}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full border border-line px-1.5 py-0.5 text-[9px] text-muted">
                      {selected.workspace_name}
                    </span>
                    {selected.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full border border-line px-1.5 py-0.5 text-[9px] text-muted"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                  <a
                    href={selected.href}
                    className="mt-2.5 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-sm bg-ink text-[11px] font-medium text-paper hover:bg-ink/90"
                  >
                    打开来源
                    <Icon name="arrow-up-right" size={12} />
                  </a>
                </section>

                <section className="border-t border-line pt-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[10px] font-medium uppercase tracking-[0.12em] text-faint">
                      知识点关联
                    </h3>
                    <span className="mono text-[9px] text-faint">{related.length}</span>
                  </div>
                  <div className="mt-1.5 space-y-1.5">
                    {related.length === 0 ? (
                      <p className="text-[10px] leading-5 text-faint">
                        暂未发现明显关联。系统基于同一来源、笔记出处与共享关键词建立关联。
                      </p>
                    ) : (
                      related.map(({ link, item }) => (
                        <div
                          key={`${link.from_id}-${link.to_id}-${link.relation}`}
                          className="rounded-sm border border-line bg-paper/40 px-2 py-1.5"
                        >
                          <div className="flex items-center gap-1.5">
                            <Badge
                              tone={link.relation === "derived_from" ? "signal" : "iris"}
                            >
                              {link.relation === "derived_from" ? "来源" : "相关"}
                            </Badge>
                            <span className="min-w-0 flex-1 truncate text-[10px] font-medium text-ink">
                              {item?.title}
                            </span>
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-[9px] leading-4 text-muted">
                            {link.reason}
                          </p>
                          {item ? (
                            <a
                              href={item.href}
                              className="mt-1 inline-flex items-center gap-1 text-[9px] text-signal hover:underline"
                            >
                              打开
                              <Icon name="arrow-up-right" size={9} />
                            </a>
                          ) : null}
                        </div>
                      ))
                    )}
                  </div>
                </section>

                <section className="border-t border-line pt-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[10px] font-medium uppercase tracking-[0.12em] text-faint">
                      重复知识点候选
                    </h3>
                    <span className="mono text-[9px] text-faint">
                      {data?.duplicate_groups.length ?? 0} 组
                    </span>
                  </div>
                  <div className="mt-1.5 space-y-1.5">
                    {!data || data.duplicate_groups.length === 0 ? (
                      <p className="text-[10px] text-faint">当前范围内没有发现重复候选。</p>
                    ) : (
                      data.duplicate_groups.map((group) => (
                        <div
                          key={group.key}
                          className="rounded-sm border border-line bg-paper/40 px-2 py-1.5"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="min-w-0 flex-1 truncate text-[10px] font-medium text-ink">
                              {group.title}
                            </span>
                            <span className="mono text-[9px] text-amber">
                              {group.similarity.toFixed(2)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[9px] leading-4 text-muted">
                            {group.suggestion}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                  <p className="mt-1.5 text-[9px] leading-4 text-faint">
                    重复识别只给出建议，不会自动删除。需要合并请前往
                    <a href="/memory" className="mx-1 text-signal hover:underline">
                      长期记忆
                    </a>
                    生成整理预览。
                  </p>
                </section>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
