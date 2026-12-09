"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { Icon } from "@/components/icons";
import {
  RESEARCH_STATUS_ORDER,
  extractionLabel,
  researchStatusLabel,
  researchStatusTone,
} from "@/components/research/meta";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { clientApi } from "@/lib/client-api";
import type {
  ResearchExtractResult,
  ResearchIssue,
  ResearchIssueList,
  SourceSummary,
} from "@/lib/contracts";
import { formatDateTime } from "@/lib/format";

type Feedback = { tone: "ok" | "error"; text: string } | null;

export function ResearchWorkbench({
  workspaceId,
  initialIssues,
  initialSources,
  initialError,
}: {
  workspaceId: string;
  initialIssues: ResearchIssueList;
  initialSources: SourceSummary[];
  initialError?: string;
}) {
  const [issues, setIssues] = useState<ResearchIssueList>(initialIssues);
  const [sources] = useState<SourceSummary[]>(initialSources);
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [feedback, setFeedback] = useState<Feedback>(
    initialError ? { tone: "error", text: initialError } : null,
  );

  const [question, setQuestion] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [creating, setCreating] = useState(false);
  const [extracting, setExtracting] = useState(false);

  const visibleIssues = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return issues.items.filter((issue) => {
      if (statusFilter && issue.status !== statusFilter) return false;
      if (keyword && !issue.question.toLowerCase().includes(keyword)) return false;
      return true;
    });
  }, [issues.items, query, statusFilter]);

  async function loadIssues() {
    const response = await clientApi<ResearchIssueList>(
      `/api/v1/workspaces/${workspaceId}/research/issues`,
    );
    if (!response.ok) {
      setFeedback({ tone: "error", text: response.error });
      return;
    }
    setIssues(response.data);
  }

  async function createIssue(event: React.FormEvent) {
    event.preventDefault();
    if (!question.trim() || creating) return;
    setCreating(true);
    setFeedback(null);
    const response = await clientApi<ResearchIssue>(
      `/api/v1/workspaces/${workspaceId}/research/issues`,
      {
        method: "POST",
        body: JSON.stringify({
          question: question.trim(),
          source_id: sourceId || null,
          status: "insufficient",
        }),
      },
    );
    setCreating(false);
    if (!response.ok) {
      setFeedback({ tone: "error", text: response.error });
      return;
    }
    setQuestion("");
    setFeedback({ tone: "ok", text: "问题已加入账本，状态默认为“证据不足”，检索后可采纳建议。" });
    await loadIssues();
  }

  async function extractIssues() {
    if (!sourceId || extracting) return;
    setExtracting(true);
    setFeedback(null);
    const response = await clientApi<ResearchExtractResult>(
      `/api/v1/workspaces/${workspaceId}/research/issues/extract`,
      {
        method: "POST",
        body: JSON.stringify({ source_id: sourceId, max_issues: 6 }),
      },
    );
    setExtracting(false);
    if (!response.ok) {
      setFeedback({ tone: "error", text: response.error });
      return;
    }
    const created = response.data.created?.length ?? 0;
    const skipped = response.data.skipped?.length ?? 0;
    setFeedback({
      tone: "ok",
      text:
        created > 0
          ? `规则提取完成：新增 ${created} 个候选问题${skipped ? `，跳过 ${skipped} 条` : ""}。这些是原文句子，未调用模型改写。`
          : `本次没有新增问题${skipped ? `（跳过 ${skipped} 条重复或超限句子）` : ""}。`,
    });
    await loadIssues();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={
          <>
            <Icon name="compass" size={14} />
            研究镜头
          </>
        }
        title="问题研究账本"
        description="把资料中的“局限 / 未来工作”变成可检索、可对比、可回到原文的问题。检索走真实公开学术接口；没有检索到结果也会如实记录，不代表全新方向。"
        meta={
          <>
            <Badge tone="muted">共 {issues.total} 个问题</Badge>
            <Badge tone="iris">结论需人工确认</Badge>
          </>
        }
      />

      {feedback ? (
        feedback.tone === "error" ? (
          <ErrorState title="操作未完成" message={feedback.text} />
        ) : (
          <div className="rounded-md border border-signal/25 bg-signal/5 px-4 py-3 text-small text-signal">
            {feedback.text}
          </div>
        )
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setStatusFilter(null)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-sm border px-3 text-[13px] ${
                statusFilter === null
                  ? "border-signal/30 bg-signal/10 text-signal"
                  : "border-line bg-surface text-muted hover:text-ink"
              }`}
            >
              全部
              <span className="mono text-[11px]">{issues.total}</span>
            </button>
            {RESEARCH_STATUS_ORDER.map((status) => {
              const count = issues.status_counts?.[status] ?? 0;
              return (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(statusFilter === status ? null : status)}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-sm border px-3 text-[13px] ${
                    statusFilter === status
                      ? "border-signal/30 bg-signal/10 text-signal"
                      : "border-line bg-surface text-muted hover:text-ink"
                  }`}
                >
                  {researchStatusLabel(status)}
                  <span className="mono text-[11px]">{count}</span>
                </button>
              );
            })}
          </div>

          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint">
              <Icon name="search" size={16} />
            </span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="按问题文本筛选"
              className="h-10 w-full rounded-sm border border-line bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-faint focus-ring"
            />
          </div>

          {visibleIssues.length === 0 ? (
            <EmptyState
              icon="compass"
              title="还没有符合筛选的问题"
              description="可以从右侧手工新建问题，或选择一个已解析资料，用规则提取“局限 / 未来工作”段落中的原句。"
            />
          ) : (
            <div className="space-y-3">
              {visibleIssues.map((issue) => (
                <Link
                  key={issue.id}
                  href={`/w/${workspaceId}/research/${issue.id}`}
                  className="block rounded-md border border-line bg-surface px-5 py-4 transition-colors hover:border-line-strong hover:bg-surface-hover/40"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={researchStatusTone(issue.status)} dot>
                          {researchStatusLabel(issue.status)}
                        </Badge>
                        <Badge tone={issue.extraction_method === "rule" ? "iris" : "muted"}>
                          {extractionLabel(issue.extraction_method)}
                        </Badge>
                        <span className="text-caption text-faint">v{issue.version}</span>
                      </div>
                      <h3 className="mt-2 text-pretty text-[15px] font-medium leading-6 text-ink">
                        {issue.question}
                      </h3>
                      {issue.conclusion ? (
                        <p className="mt-1 line-clamp-2 text-small leading-5 text-muted">
                          {issue.conclusion}
                        </p>
                      ) : (
                        <p className="mt-1 text-small text-faint">尚未形成结论。</p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-3 text-right">
                      <div>
                        <p className="mono text-[15px] text-ink">{issue.evidence_counts?.supports ?? 0}</p>
                        <p className="text-caption text-faint">支持文献</p>
                      </div>
                      <div>
                        <p className="mono text-[15px] text-ink">{issue.search_run_count}</p>
                        <p className="text-caption text-faint">检索次数</p>
                      </div>
                      <Icon name="chevron-right" size={18} className="text-faint" />
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-2 text-caption text-faint">
                    <span>最近检索：{formatDateTime(issue.last_checked_at)}</span>
                    {issue.suggested_status ? (
                      <span>
                        系统建议：{researchStatusLabel(issue.suggested_status)}（未自动修改）
                      </span>
                    ) : null}
                    {issue.source_id ? <span>已关联资料</span> : <span>手工问题</span>}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        <aside className="space-y-4">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>手工新建问题</CardTitle>
                <CardDescription>可以直接写研究问题，也可以关联一份资料。</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={createIssue} className="space-y-3">
                <textarea
                  value={question}
                  onChange={(event) => setQuestion(event.target.value)}
                  rows={3}
                  placeholder="例如：动态环境下稀疏传感器 SLAM 是否已有可靠方案？"
                  className="w-full rounded-sm border border-line bg-paper px-3 py-2 text-sm text-ink placeholder:text-faint focus-ring"
                />
                <select
                  value={sourceId}
                  onChange={(event) => setSourceId(event.target.value)}
                  className="h-9 w-full rounded-sm border border-line bg-surface px-2 text-sm text-ink focus-ring"
                >
                  <option value="">不关联资料</option>
                  {sources.map((source) => (
                    <option key={source.id} value={source.id}>
                      {source.title}
                    </option>
                  ))}
                </select>
                <Button type="submit" variant="primary" disabled={creating || !question.trim()}>
                  <Icon name="plus" size={15} />
                  {creating ? "创建中…" : "加入问题账本"}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>从资料规则提取</CardTitle>
                <CardDescription>
                  只定位“局限 / 未来工作”等段落中的原句，明确标注为规则提取，不冒充模型结论。
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <select
                value={sourceId}
                onChange={(event) => setSourceId(event.target.value)}
                className="h-9 w-full rounded-sm border border-line bg-surface px-2 text-sm text-ink focus-ring"
              >
                <option value="">选择一份已解析资料</option>
                {sources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {source.title}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                variant="secondary"
                disabled={!sourceId || extracting}
                onClick={extractIssues}
              >
                <Icon name="file" size={15} />
                {extracting ? "提取中…" : "提取候选问题"}
              </Button>
              <p className="text-caption leading-5 text-faint">
                提取结果会写入账本，状态为“证据不足”，并保留原文片段锚点；请在检索前人工确认问题表述。
              </p>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
