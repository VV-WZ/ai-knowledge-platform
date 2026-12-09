"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { Icon } from "@/components/icons";
import { Badge, type Tone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { StatCard } from "@/components/ui/StatCard";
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

  if (loading && !data) {
    return (
      <div className="mx-auto max-w-6xl px-5 py-8">
        <PageHeader eyebrow="D 沉淀 / 知识库" title="个人知识库" description="正在聚合资料、解读页、笔记与工作区记忆…" />
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((item) => (
            <div key={item} className="h-24 animate-pulse rounded-md border border-line bg-surface" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-6xl px-5 py-8">
        <PageHeader eyebrow="D 沉淀 / 知识库" title="个人知识库" />
        <ErrorState
          title="知识库加载失败"
          message={error}
          action={
            <Button variant="secondary" onClick={() => void load()}>
              重试
            </Button>
          }
          className="mt-6"
        />
      </div>
    );
  }

  const status = data?.status;
  const embeddingReady = status?.embedding_configured ?? false;

  return (
    <div className="mx-auto max-w-6xl px-5 py-8">
      <PageHeader
        eyebrow="D 沉淀 / 知识库"
        title="个人知识库"
        description="把你的工作区资料、解读页、笔记和自动整理的工作区知识放在一起检索。重复识别与关联基于规则和相似度，不依赖模型；嵌入模型未配置时会明确标注。"
        meta={
          <>
            <Badge tone="signal" dot>
              {status?.sources ?? 0} 份资料
            </Badge>
            <Badge tone="iris" dot>
              {status?.pages ?? 0} 个解读页
            </Badge>
            <Badge tone="amber" dot>
              {status?.notes ?? 0} 条笔记
            </Badge>
            <Badge tone="sage" dot>
              {status?.memory_facts ?? 0} 条工作区记忆
            </Badge>
            <Badge tone={status?.duplicate_groups ? "amber" : "muted"}>
              {status?.duplicate_groups ?? 0} 组重复候选
            </Badge>
          </>
        }
        actions={
          <>
            <Button variant="secondary" onClick={() => void load()} disabled={loading}>
              <Icon name="refresh" size={14} />
              刷新
            </Button>
            <Button variant="secondary" onClick={() => void runSummary()}>
              <Icon name="sparkles" size={14} />
              模型总结
            </Button>
          </>
        }
      />

      {notice ? (
        <div
          className={`mt-4 rounded-sm border px-4 py-3 text-[13px] ${
            notice.tone === "ok"
              ? "border-sage/30 bg-sage/10 text-sage"
              : notice.tone === "warn"
                ? "border-amber/30 bg-amber/10 text-amber"
                : "border-cinnabar/30 bg-cinnabar/10 text-cinnabar"
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <span className="break-words">{notice.text}</span>
            <button className="text-faint hover:text-ink" onClick={() => setNotice(null)}>
              <Icon name="x" size={14} />
            </button>
          </div>
        </div>
      ) : null}

      {!embeddingReady ? (
        <div className="mt-4 rounded-sm border border-amber/25 bg-amber/10 px-4 py-3 text-[13px] leading-6 text-amber">
          嵌入模型未配置：知识库当前使用关键词和文本相似度进行检索与去重，不展示伪造的向量相似度。配置嵌入模型后会切换为语义检索。
        </div>
      ) : null}

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="资料" value={status?.sources ?? 0} hint={`${status?.sources_ready ?? 0} 份已就绪`} icon="file" />
        <StatCard label="解读页" value={status?.pages ?? 0} hint="来自工作区解读" icon="presentation" />
        <StatCard label="笔记" value={status?.notes ?? 0} hint="仅本人可见" icon="notebook" />
        <StatCard label="重复候选" value={status?.duplicate_groups ?? 0} hint="只建议，不自动删除" icon="layers" />
      </div>

      <Card className="mt-6">
        <CardContent className="flex flex-wrap items-end gap-2">
          <label className="min-w-40 flex-1 text-[12px] text-muted">
            工作区范围
            <select
              className="mt-1 h-9 w-full rounded-sm border border-line bg-surface px-2 text-[13px] text-ink"
              value={workspaceId}
              onChange={(event) => {
                setWorkspaceId(event.target.value);
                setSummary(null);
              }}
            >
              <option value="">全部工作区</option>
              {workspaces.map((workspace) => (
                <option key={workspace.id} value={workspace.id}>
                  {workspace.name}
                </option>
              ))}
            </select>
          </label>
          <form
            className="flex min-w-60 flex-[2] items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setSubmittedQuery(query.trim());
            }}
          >
            <label className="flex-1 text-[12px] text-muted">
              搜索知识点
              <input
                className="mt-1 h-9 w-full rounded-sm border border-line bg-surface px-3 text-[13px] text-ink outline-none focus:border-signal"
                placeholder="例如：MSRS-SLAM、传感器融合、占据栅格…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <Button type="submit" variant="primary">
              <Icon name="search" size={14} />
              搜索
            </Button>
          </form>
          <div className="text-caption text-faint">
            索引状态：{Object.entries(status?.index_status ?? {}).map(([key, value]) => `${key} ${value}`).join(" · ") || "—"}
          </div>
        </CardContent>
      </Card>

      {summary ? (
        <Card className="mt-4 border-iris/30 bg-iris/5">
          <CardHeader>
            <div>
              <CardTitle>模型总结</CardTitle>
              <CardDescription>
                {summary.model} · 基于 {summary.item_count} 条知识条目
              </CardDescription>
            </div>
            <Badge tone="iris">AI</Badge>
          </CardHeader>
          <CardContent>
            <p className="whitespace-pre-wrap text-[13px] leading-6 text-ink">{summary.summary}</p>
          </CardContent>
        </Card>
      ) : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>知识条目</CardTitle>
              <CardDescription>
                点选条目查看关联；资料、解读页、笔记和记忆都保留原始归属链接。
              </CardDescription>
            </div>
            <Badge tone="muted">{data?.total ?? 0} 条</Badge>
          </CardHeader>
          <CardContent className="space-y-2">
            {!data || data.items.length === 0 ? (
              <EmptyState
                icon="database"
                title="没有匹配的知识条目"
                description="导入资料并生成解读页后，知识库会自动聚合；也可以先在「长期记忆」页扫描工作区。"
              />
            ) : (
              data.items.map((item) => {
                const active = selectedId === item.id;
                return (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedId(item.id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setSelectedId(item.id);
                      }
                    }}
                    className={`block w-full cursor-pointer rounded-sm border px-4 py-3 text-left transition focus-ring ${
                      active
                        ? "border-signal/50 bg-signal/5"
                        : "border-line bg-paper/40 hover:border-line-strong hover:bg-surface-hover"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={KIND_TONES[item.kind] ?? "muted"}>
                        {KIND_LABELS[item.kind] ?? item.kind}
                      </Badge>
                      <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-ink">
                        {item.title}
                      </span>
                      <span className="text-caption text-faint">{formatTime(item.updated_at)}</span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[12px] leading-5 text-muted">{item.snippet}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Badge tone="muted">{item.workspace_name}</Badge>
                      {item.tags.slice(0, 4).map((tag) => (
                        <Badge key={tag} tone="muted">
                          {tag}
                        </Badge>
                      ))}
                      <a
                        href={item.href}
                        className="ml-auto inline-flex items-center gap-1 text-[11px] text-signal hover:underline"
                        onClick={(event) => event.stopPropagation()}
                      >
                        打开来源
                        <Icon name="arrow-up-right" size={12} />
                      </a>
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>知识点关联</CardTitle>
                <CardDescription>基于同一来源、笔记出处与共享关键词建立，不依赖模型。</CardDescription>
              </div>
              <Badge tone="muted">{related.length} 条</Badge>
            </CardHeader>
            <CardContent className="space-y-2">
              {!selected ? (
                <p className="text-[13px] text-muted">选择左侧条目查看关联。</p>
              ) : (
                <>
                  <div className="rounded-xs border border-line bg-paper/50 px-3 py-2">
                    <p className="text-[13px] font-medium text-ink">{selected.title}</p>
                    <p className="mt-1 text-[12px] leading-5 text-muted">{selected.snippet}</p>
                  </div>
                  {related.length === 0 ? (
                    <p className="text-[12px] text-muted">暂未发现明显关联。</p>
                  ) : (
                    related.map(({ link, item }) => (
                      <div key={`${link.from_id}-${link.to_id}-${link.relation}`} className="rounded-xs border border-line px-3 py-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={link.relation === "derived_from" ? "signal" : "iris"}>
                            {link.relation === "derived_from" ? "来源关系" : "相关知识点"}
                          </Badge>
                          <span className="truncate text-[12px] font-medium text-ink">
                            {item?.title}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] leading-5 text-muted">{link.reason}</p>
                        {item ? (
                          <a href={item.href} className="mt-1 inline-flex items-center gap-1 text-[11px] text-signal hover:underline">
                            打开
                            <Icon name="arrow-up-right" size={12} />
                          </a>
                        ) : null}
                      </div>
                    ))
                  )}
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>重复知识点候选</CardTitle>
                <CardDescription>相似度规则仅给出待合并建议，不会自动删除。</CardDescription>
              </div>
              <Badge tone={data?.duplicate_groups.length ? "amber" : "muted"}>
                {data?.duplicate_groups.length ?? 0} 组
              </Badge>
            </CardHeader>
            <CardContent className="space-y-2">
              {!data || data.duplicate_groups.length === 0 ? (
                <p className="text-[13px] text-muted">当前范围内没有发现重复候选。</p>
              ) : (
                data.duplicate_groups.map((group) => (
                  <div key={group.key} className="rounded-xs border border-line bg-paper/40 px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">
                        {group.title}
                      </span>
                      <Badge tone="amber">相似度 {group.similarity.toFixed(2)}</Badge>
                    </div>
                    <p className="mt-1 text-[11px] leading-5 text-muted">{group.suggestion}</p>
                    <div className="mt-1 space-y-1">
                      {group.items.map((item) => (
                        <div key={item.id} className="flex items-start gap-1.5 text-[11px] text-muted">
                          <Badge tone={KIND_TONES[item.kind] ?? "muted"}>
                            {KIND_LABELS[item.kind] ?? item.kind}
                          </Badge>
                          <span className="break-words">{item.title}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="text-[12px] leading-5 text-muted">
              知识库的重复识别与关联是只读建议。若要把重复内容合并为长期记忆，请前往
              <a href="/memory" className="mx-1 text-signal hover:underline">
                长期记忆
              </a>
              生成整理预览并确认应用。
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
