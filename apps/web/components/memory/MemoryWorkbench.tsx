"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { Icon } from "@/components/icons";
import { Badge, type Tone } from "@/components/ui/Badge";
import { Button, buttonClass } from "@/components/ui/Button";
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
  MemoryConsolidationApply,
  MemoryConsolidationPreview,
  MemoryCategory,
  MemoryEventList,
  MemoryExport,
  MemoryFact,
  MemoryFactList,
  MemoryIngestResult,
  MemoryOverview,
  MemoryProfile,
  MemorySession,
  WorkspaceOption,
} from "@/lib/memory-types";

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  preference: "学习偏好",
  goal: "长期目标",
  workspace_knowledge: "工作区知识",
  learning_history: "学习历史",
  common_error: "常见错误",
  resolved_issue: "已解决问题",
  unresolved_issue: "未解决问题",
  saved_highlight: "主动保存的重点",
  ai_knowledge: "AI 总结知识",
  note: "备注",
};

const CATEGORY_TONES: Record<MemoryCategory, Tone> = {
  preference: "iris",
  goal: "signal",
  workspace_knowledge: "sage",
  learning_history: "muted",
  common_error: "cinnabar",
  resolved_issue: "signal",
  unresolved_issue: "amber",
  saved_highlight: "amber",
  ai_knowledge: "iris",
  note: "muted",
};

const CATEGORY_OPTIONS = Object.keys(CATEGORY_LABELS) as MemoryCategory[];

const SURFACE_LABELS: Record<string, string> = {
  qa: "问答",
  explain: "解读",
  research: "问题研究",
  notebook: "笔记",
  learning: "学习",
  settings: "记忆设置",
};

function formatTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", { hour12: false });
}

function apiMessage(result: { error: string; status: number }, prefix = ""): string {
  return `${prefix}${prefix ? "：" : ""}${result.status === 503 ? "服务暂不可用（503）" : `请求失败（${result.status}）`} · ${result.error}`;
}

type Notice = { tone: "ok" | "warn" | "error"; text: string } | null;

export function MemoryWorkbench() {
  const [overview, setOverview] = useState<MemoryOverview | null>(null);
  const [facts, setFacts] = useState<MemoryFact[]>([]);
  const [events, setEvents] = useState<MemoryEventList>({ items: [], total: 0 });
  const [session, setSession] = useState<MemorySession | null>(null);
  const [profile, setProfile] = useState<MemoryProfile | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);

  const [workspaceFilter, setWorkspaceFilter] = useState("");
  const [scopeFilter, setScopeFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [search, setSearch] = useState("");

  const [actionWorkspace, setActionWorkspace] = useState("");
  const [newContent, setNewContent] = useState("");
  const [newCategory, setNewCategory] = useState<MemoryCategory>("saved_highlight");
  const [newScope, setNewScope] = useState<"account" | "workspace">("account");
  const [newLocked, setNewLocked] = useState(true);
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [undoFact, setUndoFact] = useState<MemoryFact | null>(null);

  const [prefText, setPrefText] = useState("");
  const [goalText, setGoalText] = useState("");
  const [summaryText, setSummaryText] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);

  const [preview, setPreview] = useState<MemoryConsolidationPreview | null>(null);
  const [applyResult, setApplyResult] = useState<MemoryConsolidationApply | null>(null);
  const [consolidating, setConsolidating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const factParams = new URLSearchParams({ limit: "200" });
    if (workspaceFilter) factParams.set("workspace_id", workspaceFilter);
    if (scopeFilter) factParams.set("scope", scopeFilter);
    if (categoryFilter) factParams.set("category", categoryFilter);
    if (search.trim()) factParams.set("q", search.trim());

    const eventParams = new URLSearchParams({ limit: "8" });
    if (workspaceFilter) eventParams.set("workspace_id", workspaceFilter);

    const [overviewRes, factsRes, eventsRes, sessionRes, profileRes, wsRes] =
      await Promise.all([
        clientApi<MemoryOverview>("/api/v1/memory/overview"),
        clientApi<MemoryFactList>(`/api/v1/memory/facts?${factParams.toString()}`),
        clientApi<MemoryEventList>(`/api/v1/memory/events?${eventParams.toString()}`),
        clientApi<MemorySession>(
          `/api/v1/memory/session${workspaceFilter ? `?workspace_id=${workspaceFilter}` : ""}`,
        ),
        clientApi<MemoryProfile>("/api/v1/memory/profile"),
        clientApi<WorkspaceOption[]>("/api/v1/workspaces"),
      ]);

    if (!overviewRes.ok) {
      setError(overviewRes.error);
      setLoading(false);
      return;
    }
    setOverview(overviewRes.data);
    setFacts(factsRes.ok ? factsRes.data.items : []);
    setEvents(eventsRes.ok ? eventsRes.data : { items: [], total: 0 });
    setSession(sessionRes.ok ? sessionRes.data : null);
    if (profileRes.ok) {
      setProfile(profileRes.data);
      setPrefText(profileRes.data.preferences.join("\n"));
      setGoalText(profileRes.data.goals.join("\n"));
      setSummaryText(profileRes.data.summary ?? "");
    }
    if (wsRes.ok) {
      setWorkspaces(wsRes.data);
      setActionWorkspace((current) => current || wsRes.data[0]?.id || "");
    }
    setLoading(false);
  }, [workspaceFilter, scopeFilter, categoryFilter, search]);

  useEffect(() => {
    void load();
  }, [load]);

  const totalLocked = overview?.locked_facts ?? 0;
  const totalAuto = overview?.auto_facts ?? 0;

  const groupedEvents = useMemo(() => {
    return (session?.items ?? events.items).slice(0, 8);
  }, [session, events]);

  async function createFact() {
    if (!newContent.trim()) {
      setNotice({ tone: "warn", text: "请先填写要保存的记忆内容" });
      return;
    }
    if (newScope === "workspace" && !actionWorkspace) {
      setNotice({ tone: "warn", text: "工作区级记忆需要先选择工作区" });
      return;
    }
    setSaving(true);
    const result = await clientApi<MemoryFact>("/api/v1/memory/facts", {
      method: "POST",
      body: JSON.stringify({
        scope: newScope,
        workspace_id: newScope === "workspace" ? actionWorkspace : null,
        category: newCategory,
        content: newContent.trim(),
        locked: newLocked,
      }),
    });
    setSaving(false);
    if (!result.ok) {
      setNotice({
        tone: result.status === 409 ? "warn" : "error",
        text: result.status === 409 ? "已存在相同内容的记忆，未重复创建" : apiMessage(result),
      });
      return;
    }
    setNewContent("");
    setUndoFact(null);
    setNotice({
      tone: "ok",
      text: newLocked ? "已保存为用户手动记忆（locked）" : "已保存为可自动整理的记忆",
    });
    await load();
  }

  async function updateFact(fact: MemoryFact, body: Record<string, unknown>) {
    const result = await clientApi<MemoryFact>(`/api/v1/memory/facts/${fact.id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
    if (!result.ok) {
      setNotice({ tone: "error", text: apiMessage(result) });
      return;
    }
    setEditingId(null);
    setNotice({ tone: "ok", text: "记忆已更新" });
    await load();
  }

  async function deleteFact(fact: MemoryFact) {
    const result = await clientApi<void>(`/api/v1/memory/facts/${fact.id}`, {
      method: "DELETE",
    });
    if (!result.ok) {
      setNotice({ tone: "error", text: apiMessage(result) });
      return;
    }
    setUndoFact(fact);
    setNotice({ tone: "ok", text: "记忆已删除，可在下方撤销" });
    await load();
  }

  async function undoDelete() {
    if (!undoFact) return;
    const result = await clientApi<MemoryFact>(
      `/api/v1/memory/facts/${undoFact.id}/restore`,
      { method: "POST" },
    );
    if (!result.ok) {
      setNotice({ tone: "error", text: apiMessage(result, "撤销失败") });
      return;
    }
    setUndoFact(null);
    setNotice({ tone: "ok", text: "已撤销删除" });
    await load();
  }

  async function toggleLock(fact: MemoryFact) {
    const result = await clientApi<MemoryFact>(
      `/api/v1/memory/facts/${fact.id}/${fact.locked ? "unlock" : "lock"}`,
      { method: "POST" },
    );
    if (!result.ok) {
      setNotice({ tone: "error", text: apiMessage(result) });
      return;
    }
    setNotice({
      tone: "ok",
      text: result.data.locked ? "已锁定为用户手动保存" : "已解锁，可参与自动整理",
    });
    await load();
  }

  async function saveProfile() {
    setProfileSaving(true);
    const result = await clientApi<MemoryProfile>("/api/v1/memory/profile", {
      method: "PATCH",
      body: JSON.stringify({
        preferences: prefText
          .split("\n")
          .map((item) => item.trim())
          .filter(Boolean),
        goals: goalText
          .split("\n")
          .map((item) => item.trim())
          .filter(Boolean),
        summary: summaryText.trim() || null,
      }),
    });
    setProfileSaving(false);
    if (!result.ok) {
      setNotice({ tone: "error", text: apiMessage(result) });
      return;
    }
    setNotice({ tone: "ok", text: "L3 学习画像已保存" });
    await load();
  }

  async function runPreview() {
    if (!actionWorkspace) {
      setNotice({ tone: "warn", text: "请选择用于整理归属的工作区" });
      return;
    }
    setConsolidating(true);
    setApplyResult(null);
    const result = await clientApi<MemoryConsolidationPreview>(
      "/api/v1/memory/consolidate/preview",
      {
        method: "POST",
        body: JSON.stringify({ workspace_id: actionWorkspace, similarity_threshold: 0.8 }),
      },
    );
    setConsolidating(false);
    if (!result.ok) {
      setNotice({ tone: "error", text: apiMessage(result, "生成整理预览失败") });
      return;
    }
    setPreview(result.data);
    setNotice({
      tone: "ok",
      text: `已生成 ${result.data.operations.length} 条整理候选，确认后才会应用`,
    });
  }

  async function applyPreview() {
    if (!preview) return;
    setConsolidating(true);
    const result = await clientApi<MemoryConsolidationApply>(
      "/api/v1/memory/consolidate/apply",
      { method: "POST", body: JSON.stringify({ preview_id: preview.preview_id }) },
    );
    setConsolidating(false);
    if (!result.ok) {
      setNotice({ tone: "error", text: apiMessage(result, "应用整理失败") });
      return;
    }
    setApplyResult(result.data);
    setNotice({
      tone: "ok",
      text: `整理完成：应用 ${result.data.applied} 条，跳过 ${result.data.skipped} 条（用户保存的内容不会被自动修改）`,
    });
    await load();
  }

  async function revertPreview() {
    const previewId = preview?.preview_id ?? applyResult?.preview_id;
    if (!previewId) return;
    setConsolidating(true);
    const result = await clientApi<{ reverted: number; skipped: number }>(
      "/api/v1/memory/consolidate/revert",
      { method: "POST", body: JSON.stringify({ preview_id: previewId }) },
    );
    setConsolidating(false);
    if (!result.ok) {
      setNotice({ tone: "error", text: apiMessage(result, "撤销整理失败") });
      return;
    }
    setNotice({ tone: "ok", text: `已撤销整理，恢复 ${result.data.reverted} 条记忆` });
    setPreview(null);
    setApplyResult(null);
    await load();
  }

  async function ingestWorkspace() {
    if (!actionWorkspace) {
      setNotice({ tone: "warn", text: "请选择要扫描的工作区" });
      return;
    }
    setConsolidating(true);
    const result = await clientApi<MemoryIngestResult>("/api/v1/memory/ingest", {
      method: "POST",
      body: JSON.stringify({ workspace_id: actionWorkspace }),
    });
    setConsolidating(false);
    if (!result.ok) {
      setNotice({ tone: "error", text: apiMessage(result, "扫描工作区失败") });
      return;
    }
    setNotice({
      tone: "ok",
      text: `扫描完成：新增 ${result.data.created} 条自动记忆，跳过 ${result.data.skipped} 条重复内容`,
    });
    await load();
  }

  async function summarize() {
    const result = await clientApi<{ summary: string; model: string }>(
      "/api/v1/memory/summarize",
      {
        method: "POST",
        body: JSON.stringify({ workspace_id: actionWorkspace || null }),
      },
    );
    if (!result.ok) {
      setNotice({
        tone: result.status === 503 ? "warn" : "error",
        text:
          result.status === 503
            ? `模型总结未生成：${result.error}。系统不会伪造总结内容。`
            : apiMessage(result, "模型总结失败"),
      });
      return;
    }
    setNotice({ tone: "ok", text: "模型总结已生成并写入 AI 知识" });
    await load();
  }

  async function exportMemory() {
    const result = await clientApi<MemoryExport>("/api/v1/memory/export");
    if (!result.ok) {
      setNotice({ tone: "error", text: apiMessage(result, "导出失败") });
      return;
    }
    const blob = new Blob([result.data.content], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = result.data.filename;
    anchor.click();
    URL.revokeObjectURL(url);
    setNotice({ tone: "ok", text: `已导出 ${result.data.fact_count} 条事实、${result.data.event_count} 条学习痕迹` });
  }

  async function clearWorkspace() {
    if (!actionWorkspace) return;
    if (!window.confirm("确定清空该工作区在当前账号下的长期记忆与学习痕迹吗？此操作不会删除工作区资料。")) {
      return;
    }
    const result = await clientApi<{ deleted_facts: number; deleted_events: number }>(
      `/api/v1/memory/workspaces/${actionWorkspace}`,
      { method: "DELETE" },
    );
    if (!result.ok) {
      setNotice({ tone: "error", text: apiMessage(result) });
      return;
    }
    setNotice({
      tone: "ok",
      text: `已清空 ${result.data.deleted_facts} 条事实、${result.data.deleted_events} 条学习痕迹`,
    });
    await load();
  }

  if (loading && !overview) {
    return (
      <div className="mx-auto max-w-6xl px-5 py-8">
        <PageHeader eyebrow="D 沉淀 / 记忆" title="长期记忆" description="正在加载记忆与画像…" />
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
        <PageHeader eyebrow="D 沉淀 / 记忆" title="长期记忆" />
        <ErrorState
          title="记忆数据加载失败"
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

  return (
    <div className="mx-auto max-w-6xl px-5 py-8">
      <PageHeader
        eyebrow="D 沉淀 / 记忆"
        title="长期记忆"
        description="三层记忆可视化：L1 学习痕迹只作为短期会话上下文；L2 长期事实与 L3 学习画像才进入长期记忆。用户主动保存的条目会明确标记为 locked，整理只建议、不自动删除。"
        meta={
          <>
            <Badge tone="signal" dot>
              {totalLocked} 条用户保存
            </Badge>
            <Badge tone="iris" dot>
              {totalAuto} 条自动整理
            </Badge>
            {overview?.llm_configured ? (
              <Badge tone="signal">模型已配置</Badge>
            ) : (
              <Badge tone="muted">模型未配置 · 总结将返回 503</Badge>
            )}
          </>
        }
        actions={
          <>
            <Button variant="secondary" onClick={() => void load()} disabled={loading}>
              <Icon name="refresh" size={14} />
              刷新
            </Button>
            <Button variant="secondary" onClick={() => void exportMemory()}>
              <Icon name="external" size={14} />
              导出记忆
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

      {undoFact ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-sm border border-line bg-surface px-4 py-2 text-[13px] text-muted">
          <span className="truncate">已删除「{undoFact.content.slice(0, 48)}」</span>
          <Button variant="accent" size="sm" onClick={() => void undoDelete()}>
            撤销删除
          </Button>
        </div>
      ) : null}

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="L2 长期事实" value={overview?.facts ?? 0} hint="账号级 + 工作区级" icon="memory" />
        <StatCard label="用户主动保存" value={totalLocked} hint="locked，不受自动整理影响" icon="lock" />
        <StatCard label="自动整理" value={totalAuto} hint="可编辑、可锁定、可删除" icon="sparkles" />
        <StatCard label="L1 学习痕迹" value={overview?.events ?? 0} hint="仅作短期会话上下文" icon="history" />
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>L2 长期事实</CardTitle>
                <CardDescription>
                  每条记忆都带来源、时间和归属；绿色「用户保存」为 locked，紫色「自动整理」来自规则扫描或模型总结。
                </CardDescription>
              </div>
              <Badge tone="muted">{facts.length} 条</Badge>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-4">
                <select
                  className="h-9 rounded-sm border border-line bg-surface px-2 text-[13px] text-ink"
                  value={workspaceFilter}
                  onChange={(event) => setWorkspaceFilter(event.target.value)}
                >
                  <option value="">全部工作区</option>
                  {workspaces.map((workspace) => (
                    <option key={workspace.id} value={workspace.id}>
                      {workspace.name}
                    </option>
                  ))}
                </select>
                <select
                  className="h-9 rounded-sm border border-line bg-surface px-2 text-[13px] text-ink"
                  value={scopeFilter}
                  onChange={(event) => setScopeFilter(event.target.value)}
                >
                  <option value="">全部作用域</option>
                  <option value="account">账号级</option>
                  <option value="workspace">工作区级</option>
                </select>
                <select
                  className="h-9 rounded-sm border border-line bg-surface px-2 text-[13px] text-ink"
                  value={categoryFilter}
                  onChange={(event) => setCategoryFilter(event.target.value)}
                >
                  <option value="">全部类型</option>
                  {CATEGORY_OPTIONS.map((category) => (
                    <option key={category} value={category}>
                      {CATEGORY_LABELS[category]}
                    </option>
                  ))}
                </select>
                <input
                  className="h-9 rounded-sm border border-line bg-surface px-3 text-[13px] text-ink outline-none focus:border-signal"
                  placeholder="搜索记忆内容…"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>

              {facts.length === 0 ? (
                <EmptyState
                  icon="memory"
                  title="还没有长期记忆"
                  description="可以在下方手动保存一条重点，或扫描工作区把资料/解读页/笔记整理成自动知识。"
                />
              ) : (
                <div className="space-y-2">
                  {facts.map((fact) => (
                    <div
                      key={fact.id}
                      className="rounded-sm border border-line bg-paper/40 px-4 py-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={CATEGORY_TONES[fact.category] ?? "muted"}>
                          {CATEGORY_LABELS[fact.category] ?? fact.category}
                        </Badge>
                        {fact.locked ? (
                          <Badge tone="signal" dot>
                            用户手动保存
                          </Badge>
                        ) : (
                          <Badge tone="iris" dot>
                            自动整理
                          </Badge>
                        )}
                        <Badge tone="muted">
                          {fact.scope === "account" ? "账号级" : fact.workspace_name || "工作区级"}
                        </Badge>
                        <span className="text-caption text-faint">
                          更新 {formatTime(fact.updated_at)}
                        </span>
                      </div>

                      {editingId === fact.id ? (
                        <div className="mt-2 space-y-2">
                          <textarea
                            className="min-h-20 w-full rounded-sm border border-line bg-surface px-3 py-2 text-[13px] leading-6 text-ink outline-none focus:border-signal"
                            value={editingText}
                            onChange={(event) => setEditingText(event.target.value)}
                          />
                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() => void updateFact(fact, { content: editingText })}
                              disabled={!editingText.trim()}
                            >
                              保存
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                              取消
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <p className="mt-2 whitespace-pre-wrap break-words text-[13px] leading-6 text-ink">
                          {fact.content}
                        </p>
                      )}

                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {fact.sources.length > 0 ? (
                          fact.sources.map((source, index) =>
                            source.href ? (
                              <a key={`${source.kind}-${index}`} href={source.href}>
                                <Badge tone="muted">{source.label}</Badge>
                              </a>
                            ) : (
                              <Badge key={`${source.kind}-${index}`} tone="muted">
                                {source.label}
                              </Badge>
                            ),
                          )
                        ) : (
                          <Badge tone="muted">来源：未记录</Badge>
                        )}
                      </div>

                      {editingId !== fact.id ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setEditingId(fact.id);
                              setEditingText(fact.content);
                            }}
                          >
                            编辑
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => void toggleLock(fact)}>
                            {fact.locked ? "解锁为自动" : "锁定为用户保存"}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-cinnabar"
                            onClick={() => void deleteFact(fact)}
                          >
                            删除
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>L3 学习画像</CardTitle>
                <CardDescription>
                  用户可直接编辑的长期偏好与目标。每行一条；保存后版本号递增。
                </CardDescription>
              </div>
              <Badge tone="muted">v{profile?.version ?? 1}</Badge>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              <label className="text-[13px] text-muted">
                学习偏好
                <textarea
                  className="mt-1 min-h-28 w-full rounded-sm border border-line bg-surface px-3 py-2 text-[13px] leading-6 text-ink outline-none focus:border-signal"
                  placeholder="例如：先看结构图，再看公式推导"
                  value={prefText}
                  onChange={(event) => setPrefText(event.target.value)}
                />
              </label>
              <label className="text-[13px] text-muted">
                长期学习目标
                <textarea
                  className="mt-1 min-h-28 w-full rounded-sm border border-line bg-surface px-3 py-2 text-[13px] leading-6 text-ink outline-none focus:border-signal"
                  placeholder="例如：完成 MSRS-SLAM 复现与实验对比"
                  value={goalText}
                  onChange={(event) => setGoalText(event.target.value)}
                />
              </label>
              <label className="text-[13px] text-muted md:col-span-2">
                画像摘要
                <textarea
                  className="mt-1 min-h-20 w-full rounded-sm border border-line bg-surface px-3 py-2 text-[13px] leading-6 text-ink outline-none focus:border-signal"
                  placeholder="可选：用一段话描述你的学习方式"
                  value={summaryText}
                  onChange={(event) => setSummaryText(event.target.value)}
                />
              </label>
              <div className="md:col-span-2">
                <Button variant="primary" onClick={() => void saveProfile()} disabled={profileSaving}>
                  保存学习画像
                </Button>
                <span className="ml-3 text-caption text-faint">
                  最近更新 {formatTime(profile?.updated_at)}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>记忆整理与去重</CardTitle>
                <CardDescription>
                  规则相似度生成候选：先预览，再确认应用。含用户保存（locked）的候选只会被建议，不会被自动合并或删除。
                </CardDescription>
              </div>
              <Badge tone="muted">需确认</Badge>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  className="h-9 rounded-sm border border-line bg-surface px-2 text-[13px] text-ink"
                  value={actionWorkspace}
                  onChange={(event) => setActionWorkspace(event.target.value)}
                >
                  <option value="">选择工作区…</option>
                  {workspaces.map((workspace) => (
                    <option key={workspace.id} value={workspace.id}>
                      {workspace.name}
                    </option>
                  ))}
                </select>
                <Button variant="secondary" onClick={() => void runPreview()} disabled={consolidating}>
                  生成整理预览
                </Button>
                {preview ? (
                  <>
                    <Button variant="primary" onClick={() => void applyPreview()} disabled={consolidating}>
                      确认应用
                    </Button>
                    {applyResult ? (
                      <Button variant="ghost" onClick={() => void revertPreview()} disabled={consolidating}>
                        撤销本次整理
                      </Button>
                    ) : null}
                  </>
                ) : null}
              </div>

              {preview && preview.operations.length === 0 ? (
                <p className="text-[13px] text-muted">没有发现可整理的候选，当前记忆保持原样。</p>
              ) : null}

              {preview?.operations.map((op, index) => (
                <div key={`${op.op}-${index}`} className="rounded-sm border border-line bg-paper/40 px-3 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      tone={op.op === "merge" ? "signal" : op.op === "expire" ? "amber" : "iris"}
                    >
                      {op.op === "merge" ? "合并候选" : op.op === "expire" ? "失效引用" : "仅建议（含用户保存）"}
                    </Badge>
                    {op.similarity ? (
                      <span className="text-caption text-faint">
                        相似度 {op.similarity.toFixed(2)}
                      </span>
                    ) : null}
                    {op.locked_ids.length > 0 ? (
                      <Badge tone="signal" dot>
                        {op.locked_ids.length} 条 locked
                      </Badge>
                    ) : null}
                  </div>
                  <p className="mt-1 text-[12px] leading-5 text-muted">{op.reason}</p>
                  {op.result ? (
                    <p className="mt-1 rounded-xs bg-surface px-2 py-1.5 text-[12px] leading-5 text-ink">
                      合并后：{op.result}
                    </p>
                  ) : null}
                  <div className="mt-2 space-y-1">
                    {op.facts.map((fact) => (
                      <div key={fact.id} className="flex items-start gap-2 text-[12px] text-muted">
                        <Badge tone={fact.locked ? "signal" : "muted"}>
                          {fact.locked ? "用户保存" : "自动"}
                        </Badge>
                        <span className="break-words">{fact.content}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              {applyResult ? (
                <div className="rounded-sm border border-sage/30 bg-sage/10 px-3 py-2 text-[12px] text-sage">
                  已应用 {applyResult.applied} 条，跳过 {applyResult.skipped} 条。
                  {applyResult.results.map((item, index) => (
                    <p key={index}>
                      · {item.op}：{item.message}
                    </p>
                  ))}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>L1 会话上下文</CardTitle>
                <CardDescription>仅展示近期学习痕迹，不会自动进入长期记忆。</CardDescription>
              </div>
              <Badge tone="muted">短期</Badge>
            </CardHeader>
            <CardContent className="space-y-2">
              {session?.note ? (
                <p className="rounded-xs bg-paper px-2 py-2 text-[12px] leading-5 text-muted">
                  {session.note}
                </p>
              ) : null}
              {groupedEvents.length === 0 ? (
                <p className="text-[13px] text-muted">还没有学习痕迹。</p>
              ) : (
                groupedEvents.map((event) => (
                  <div key={event.id} className="rounded-xs border border-line px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <Badge tone="muted">{SURFACE_LABELS[event.surface] ?? event.surface}</Badge>
                      <span className="text-caption text-faint">{formatTime(event.occurred_at)}</span>
                    </div>
                    <p className="mt-1 text-[12px] text-muted">{event.event_type}</p>
                    {event.workspace_name ? (
                      <p className="text-caption text-faint">{event.workspace_name}</p>
                    ) : null}
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>保存一条重点</CardTitle>
                <CardDescription>默认 locked=true，自动整理不会修改它。</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              <textarea
                className="min-h-24 w-full rounded-sm border border-line bg-surface px-3 py-2 text-[13px] leading-6 text-ink outline-none focus:border-signal"
                placeholder="例如：MSRS-SLAM 的多传感器融合是本周复习重点"
                value={newContent}
                onChange={(event) => setNewContent(event.target.value)}
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  className="h-9 rounded-sm border border-line bg-surface px-2 text-[13px] text-ink"
                  value={newCategory}
                  onChange={(event) => setNewCategory(event.target.value as MemoryCategory)}
                >
                  {CATEGORY_OPTIONS.filter((category) => category !== "ai_knowledge").map((category) => (
                    <option key={category} value={category}>
                      {CATEGORY_LABELS[category]}
                    </option>
                  ))}
                </select>
                <select
                  className="h-9 rounded-sm border border-line bg-surface px-2 text-[13px] text-ink"
                  value={newScope}
                  onChange={(event) => setNewScope(event.target.value as "account" | "workspace")}
                >
                  <option value="account">账号级</option>
                  <option value="workspace">工作区级</option>
                </select>
              </div>
              {newScope === "workspace" ? (
                <select
                  className="h-9 w-full rounded-sm border border-line bg-surface px-2 text-[13px] text-ink"
                  value={actionWorkspace}
                  onChange={(event) => setActionWorkspace(event.target.value)}
                >
                  <option value="">选择工作区…</option>
                  {workspaces.map((workspace) => (
                    <option key={workspace.id} value={workspace.id}>
                      {workspace.name}
                    </option>
                  ))}
                </select>
              ) : null}
              <label className="flex items-center gap-2 text-[12px] text-muted">
                <input
                  type="checkbox"
                  checked={newLocked}
                  onChange={(event) => setNewLocked(event.target.checked)}
                />
                锁定为用户手动保存
              </label>
              <Button variant="primary" className="w-full" onClick={() => void createFact()} disabled={saving}>
                {saving ? "保存中…" : "保存记忆"}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>工作区操作</CardTitle>
                <CardDescription>规则扫描不依赖模型；模型总结在未配置时返回 503。</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              <select
                className="h-9 w-full rounded-sm border border-line bg-surface px-2 text-[13px] text-ink"
                value={actionWorkspace}
                onChange={(event) => setActionWorkspace(event.target.value)}
              >
                <option value="">选择工作区…</option>
                {workspaces.map((workspace) => (
                  <option key={workspace.id} value={workspace.id}>
                    {workspace.name}
                  </option>
                ))}
              </select>
              <Button variant="secondary" className="w-full" onClick={() => void ingestWorkspace()} disabled={consolidating}>
                扫描工作区知识（规则）
              </Button>
              <Button variant="secondary" className="w-full" onClick={() => void summarize()}>
                AI 总结记忆
              </Button>
              <Button variant="ghost" className="w-full text-cinnabar" onClick={() => void clearWorkspace()}>
                清空当前工作区记忆
              </Button>
              <a href="/kb" className={buttonClass("ghost", "md", "w-full")}>
                打开个人知识库
                <Icon name="arrow-right" size={14} />
              </a>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
