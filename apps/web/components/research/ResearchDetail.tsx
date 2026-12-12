"use client";

import Link from "next/link";
import { useState } from "react";

import { Icon } from "@/components/icons";
import {
  CHANNEL_LABELS,
  RESEARCH_STATUS_ORDER,
  STANCE_LABELS,
  channelLabel,
  extractionLabel,
  researchStatusLabel,
  researchStatusTone,
  stanceLabel,
  stanceTone,
} from "@/components/research/meta";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState } from "@/components/ui/States";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/Table";
import { clientApi } from "@/lib/client-api";
import type {
  ResearchAskAnswer,
  ResearchEvidence,
  ResearchIssue,
  ResearchRevision,
  ResearchRevisionList,
  ResearchSearchResult,
  ResearchSearchRun,
} from "@/lib/contracts";
import { formatDate, formatDateTime } from "@/lib/format";

const ALL_CHANNELS = ["openalex", "crossref", "arxiv", "semantic_scholar"];

type Feedback = { tone: "ok" | "error"; text: string } | null;

type ChannelStat = {
  status: string;
  requests?: number;
  results?: number;
  duration_ms?: number | null;
  errors?: string[];
};

type RequestRecord = {
  channel: string;
  keyword: string;
  url: string;
  status_code: number | null;
  ok: boolean;
  result_count: number;
  elapsed_ms?: number | null;
  error?: string | null;
};

function StatusPill({ status }: { status: string }) {
  return (
    <Badge tone={researchStatusTone(status)} dot>
      {researchStatusLabel(status)}
    </Badge>
  );
}

export function ResearchDetail({
  workspaceId,
  initialIssue,
  initialEvidence,
  initialRuns,
  initialRevisions,
  sourceTitle,
  initialError,
}: {
  workspaceId: string;
  initialIssue: ResearchIssue;
  initialEvidence: ResearchEvidence[];
  initialRuns: ResearchSearchRun[];
  initialRevisions: ResearchRevision[];
  sourceTitle?: string | null;
  initialError?: string;
}) {
  const [issue, setIssue] = useState(initialIssue);
  const [evidence, setEvidence] = useState(initialEvidence);
  const [runs, setRuns] = useState(initialRuns);
  const [revisions, setRevisions] = useState(initialRevisions);
  const [feedback, setFeedback] = useState<Feedback>(
    initialError ? { tone: "error", text: initialError } : null,
  );

  const [status, setStatus] = useState(initialIssue.status);
  const [conclusion, setConclusion] = useState(initialIssue.conclusion ?? "");
  const [rationale, setRationale] = useState(initialIssue.status_rationale ?? "");
  const [saving, setSaving] = useState(false);

  const [keywords, setKeywords] = useState((initialIssue.search_keywords ?? []).join(", "));
  const [channels, setChannels] = useState<string[]>(ALL_CHANNELS);
  const [searching, setSearching] = useState(false);
  const [lastSearch, setLastSearch] = useState<ResearchSearchResult | null>(null);

  const [askQuestion, setAskQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<ResearchAskAnswer | null>(null);

  async function refreshAll() {
    const [issueResponse, evidenceResponse, runsResponse, revisionsResponse] = await Promise.all([
      clientApi<ResearchIssue>(`/api/v1/research/issues/${issue.id}`),
      clientApi<ResearchEvidence[]>(`/api/v1/research/issues/${issue.id}/evidence`),
      clientApi<ResearchSearchRun[]>(`/api/v1/research/issues/${issue.id}/searches`),
      clientApi<ResearchRevisionList>(`/api/v1/research/issues/${issue.id}/revisions`),
    ]);
    if (issueResponse.ok) {
      setIssue(issueResponse.data);
      setStatus(issueResponse.data.status);
      setConclusion(issueResponse.data.conclusion ?? "");
      setRationale(issueResponse.data.status_rationale ?? "");
      setKeywords((issueResponse.data.search_keywords ?? []).join(", "));
    }
    if (evidenceResponse.ok) setEvidence(evidenceResponse.data);
    if (runsResponse.ok) setRuns(runsResponse.data);
    if (revisionsResponse.ok) setRevisions(revisionsResponse.data.items);
  }

  async function saveStatus(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setFeedback(null);
    const response = await clientApi<ResearchIssue>(`/api/v1/research/issues/${issue.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        status,
        conclusion: conclusion.trim() ? conclusion : null,
        status_rationale: rationale.trim() ? rationale : null,
        version: issue.version,
      }),
    });
    setSaving(false);
    if (!response.ok) {
      setFeedback({ tone: "error", text: response.error });
      return;
    }
    setIssue(response.data);
    setFeedback({ tone: "ok", text: `状态已保存为“${researchStatusLabel(response.data.status)}”。` });
    await refreshAll();
  }

  async function adoptSuggestion() {
    setSaving(true);
    setFeedback(null);
    const response = await clientApi<ResearchIssue>(`/api/v1/research/issues/${issue.id}`, {
      method: "PATCH",
      body: JSON.stringify({ adopt_suggestion: true, version: issue.version }),
    });
    setSaving(false);
    if (!response.ok) {
      setFeedback({ tone: "error", text: response.error });
      return;
    }
    setIssue(response.data);
    setFeedback({ tone: "ok", text: "已采纳检索建议；该操作已写入问题历史。" });
    await refreshAll();
  }

  async function runSearch(event: React.FormEvent) {
    event.preventDefault();
    if (searching || channels.length === 0) return;
    setSearching(true);
    setFeedback(null);
    const parsedKeywords = keywords
      .split(/[,，\n]/)
      .map((item) => item.trim())
      .filter(Boolean);
    const response = await clientApi<ResearchSearchResult>(
      `/api/v1/research/issues/${issue.id}/search`,
      {
        method: "POST",
        body: JSON.stringify({
          keywords: parsedKeywords,
          channels,
          per_channel_limit: 5,
        }),
      },
    );
    setSearching(false);
    if (!response.ok) {
      setFeedback({ tone: "error", text: response.error });
      return;
    }
    setLastSearch(response.data);
    setIssue(response.data.issue);
    const stats = response.data.run.channel_stats as Record<string, ChannelStat>;
    const failed = Object.entries(stats).filter(([, stat]) => stat.status === "error");
    setFeedback({
      tone: failed.length > 0 ? "error" : "ok",
      text:
        failed.length > 0
          ? `检索完成，新增 ${response.data.evidence.length} 条文献；失败通道：${failed
              .map(([channel]) => channelLabel(channel))
              .join("、")}（已如实记录，不代表方向为空）。`
          : `检索完成，新增 ${response.data.evidence.length} 条文献；状态仍需人工确认或采纳建议。`,
    });
    await refreshAll();
  }

  async function ask(event: React.FormEvent) {
    event.preventDefault();
    if (!askQuestion.trim() || asking) return;
    setAsking(true);
    setFeedback(null);
    setAnswer(null);
    const response = await clientApi<ResearchAskAnswer>(
      `/api/v1/research/issues/${issue.id}/ask`,
      {
        method: "POST",
        body: JSON.stringify({ question: askQuestion.trim() }),
      },
    );
    setAsking(false);
    if (!response.ok) {
      setFeedback({
        tone: "error",
        text:
          response.code === "capability_unavailable"
            ? response.error
            : `继续提问失败：${response.error}`,
      });
      return;
    }
    setAnswer(response.data);
  }

  async function revert(revisionNo: number) {
    setFeedback(null);
    const response = await clientApi<ResearchIssue>(`/api/v1/research/issues/${issue.id}/revert`, {
      method: "POST",
      body: JSON.stringify({ revision_no: revisionNo, version: issue.version }),
    });
    if (!response.ok) {
      setFeedback({ tone: "error", text: response.error });
      return;
    }
    setIssue(response.data);
    setFeedback({ tone: "ok", text: `已回退到第 ${revisionNo} 版（产生新版本 v${response.data.version}）。` });
    await refreshAll();
  }

  const latestRun = lastSearch?.run ?? runs[0] ?? null;
  const suggestion = lastSearch?.suggestion;
  const evidenceCounts = issue.evidence_counts ?? {};
  const channelStats = (latestRun?.channel_stats ?? {}) as Record<string, ChannelStat>;
  const requestRecords = (latestRun?.requests ?? []) as unknown as RequestRecord[];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={
          <Link
            href={`/w/${workspaceId}/research`}
            className="inline-flex items-center gap-1 text-muted hover:text-ink"
          >
            <Icon name="chevron-left" size={14} />
            问题账本
          </Link>
        }
        title={issue.question}
        description={
          issue.extraction_note ??
          "该问题尚无提取说明。结论与状态由人工维护；检索建议不会自动写入。"
        }
        meta={
          <>
            <StatusPill status={issue.status} />
            <Badge tone={issue.extraction_method === "rule" ? "iris" : "muted"}>
              {extractionLabel(issue.extraction_method)}
            </Badge>
            <Badge tone="muted">v{issue.version}</Badge>
            <Badge tone="muted">最近检索 {formatDateTime(issue.last_checked_at)}</Badge>
            {sourceTitle ? <Badge tone="muted">来源：{sourceTitle}</Badge> : null}
            {issue.page_id ? <Badge tone="muted">页面：{issue.page_id.slice(0, 8)}</Badge> : null}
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

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>检索过程</CardTitle>
                <CardDescription>
                  检索四个无需密钥的公开学术接口，并保存实际关键词、请求 URL、返回数量与失败原因。
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={runSearch} className="space-y-3">
                <div>
                  <label className="mb-1 block text-caption text-muted">检索关键词（逗号分隔）</label>
                  <input
                    value={keywords}
                    onChange={(event) => setKeywords(event.target.value)}
                    placeholder="留空则由问题文本自动生成关键词"
                    className="h-9 w-full rounded-sm border border-line bg-paper px-3 text-body text-ink placeholder:text-faint focus-ring"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {ALL_CHANNELS.map((channel) => (
                    <label key={channel} className="inline-flex items-center gap-1.5 text-small text-muted">
                      <input
                        type="checkbox"
                        checked={channels.includes(channel)}
                        onChange={(event) =>
                          setChannels((current) =>
                            event.target.checked
                              ? [...current, channel]
                              : current.filter((item) => item !== channel),
                          )
                        }
                        className="h-3.5 w-3.5 rounded-xs border-line"
                      />
                      {CHANNEL_LABELS[channel]}
                    </label>
                  ))}
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={searching || channels.length === 0}
                  >
                    <Icon name="refresh" size={14} />
                    {searching ? "检索中…" : "运行检索"}
                  </Button>
                </div>
              </form>

              {latestRun ? (
                <div className="mt-5 space-y-4">
                  <div className="grid gap-2 sm:grid-cols-2">
                    {Object.entries(channelStats).map(([channel, stat]) => (
                      <div
                        key={channel}
                        className="rounded-sm border border-line bg-paper px-3 py-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-small font-medium text-ink">{channelLabel(channel)}</span>
                          <Badge
                            tone={
                              stat.status === "ok"
                                ? "signal"
                                : stat.status === "empty"
                                  ? "amber"
                                  : "cinnabar"
                            }
                          >
                            {stat.status === "ok"
                              ? "正常"
                              : stat.status === "empty"
                                ? "0 条结果"
                                : "失败"}
                          </Badge>
                        </div>
                        <p className="mt-1 text-caption text-faint">
                          {stat.requests} 次请求 · 返回 {stat.results} 条 · {stat.duration_ms ?? "—"} ms
                        </p>
                        {stat.errors?.length ? (
                          <p className="mt-1 break-words text-caption text-cinnabar">
                            {stat.errors[0]}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>

                  <details className="rounded-sm border border-line bg-paper px-3 py-2">
                    <summary className="cursor-pointer text-small text-muted">
                      查看实际请求 URL（{requestRecords.length} 条）
                    </summary>
                    <div className="mt-2 space-y-2">
                      {requestRecords.map((request, index) => (
                        <div key={`${request.url}-${index}`} className="text-caption">
                          <p className="flex flex-wrap items-center gap-2">
                            <Badge tone={request.ok ? "signal" : "cinnabar"}>
                              {channelLabel(request.channel)} · HTTP {request.status_code ?? "—"}
                            </Badge>
                            <span className="text-muted">关键词：{request.keyword}</span>
                            <span className="text-faint">
                              {request.result_count} 条 · {request.elapsed_ms ?? "—"} ms
                            </span>
                          </p>
                          <a
                            href={request.url}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-0.5 block break-all text-signal hover:underline"
                          >
                            {request.url}
                          </a>
                          {request.error ? (
                            <p className="mt-0.5 break-words text-cinnabar">{request.error}</p>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </details>

                  <details className="rounded-sm border border-line bg-paper px-3 py-2" open>
                    <summary className="cursor-pointer text-small text-muted">
                      检索历史（{runs.length} 次）
                    </summary>
                    <div className="mt-2 space-y-2">
                      {runs.map((run) => (
                        <div key={run.id} className="rounded-xs border border-line bg-surface px-3 py-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge
                              tone={
                                run.status === "succeeded"
                                  ? "signal"
                                  : run.status === "failed"
                                    ? "cinnabar"
                                    : "amber"
                              }
                            >
                              {run.status}
                            </Badge>
                            <span className="text-caption text-muted">{formatDateTime(run.created_at)}</span>
                            <span className="text-caption text-faint">
                              新增 {run.result_count ?? 0} 条
                            </span>
                          </div>
                          <p className="mt-1 break-words text-caption text-muted">
                            关键词：{run.keywords.length ? run.keywords.join(" / ") : "（自动生成）"}
                          </p>
                        </div>
                      ))}
                    </div>
                  </details>
                </div>
              ) : (
                <p className="mt-4 text-small text-faint">这个问题还没有检索记录。</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>证据矩阵</CardTitle>
                <CardDescription>
                  立场由关键词相似度规则判断并附带说明，未调用模型；请结合原文复核。
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(STANCE_LABELS).map(([stance, label]) => (
                  <Badge key={stance} tone={stanceTone(stance)}>
                    {label} {evidenceCounts[stance] ?? 0}
                  </Badge>
                ))}
              </div>
            </CardHeader>
            <CardContent>
              {evidence.length === 0 ? (
                <p className="text-small text-faint">
                  暂无证据。运行检索后，公开接口返回的文献会保存在这里。
                </p>
              ) : (
                <Table>
                  <THead>
                    <TR>
                      <TH>文献</TH>
                      <TH>年份</TH>
                      <TH>来源</TH>
                      <TH>立场</TH>
                      <TH>被引</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {evidence.map((item) => (
                      <TR key={item.id}>
                        <TD>
                          <div className="min-w-[240px] max-w-[520px] space-y-1">
                            {item.url ? (
                              <a
                                href={item.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-start gap-1 font-medium text-ink hover:text-signal"
                              >
                                {item.title}
                                <Icon name="external" size={12} className="mt-1 shrink-0" />
                              </a>
                            ) : (
                              <span className="font-medium text-ink">{item.title}</span>
                            )}
                            <p className="text-caption text-faint">
                              {[item.venue, item.doi].filter(Boolean).join(" · ") || "未提供期刊/DOI"}
                            </p>
                            {(item.keywords_matched ?? []).length ? (
                              <p className="text-caption text-faint">
                                命中：{(item.keywords_matched ?? []).join("、")}
                              </p>
                            ) : null}
                            {item.notes ? (
                              <p className="text-caption text-faint">{item.notes}</p>
                            ) : null}
                            {item.abstract ? (
                              <details>
                                <summary className="cursor-pointer text-caption text-muted">摘要</summary>
                                <p className="mt-1 text-caption leading-5 text-muted">{item.abstract}</p>
                              </details>
                            ) : null}
                          </div>
                        </TD>
                        <TD className="whitespace-nowrap text-small text-muted">
                          {formatDate(item.published_at)}
                        </TD>
                        <TD className="whitespace-nowrap text-small text-muted">
                          {item.provider ?? "—"}
                        </TD>
                        <TD>
                          <Badge tone={stanceTone(item.stance)}>{stanceLabel(item.stance)}</Badge>
                          {item.confidence != null ? (
                            <p className="mt-1 text-caption text-faint">
                              置信 {Math.round(item.confidence * 100)}%
                            </p>
                          ) : null}
                        </TD>
                        <TD className="mono text-small text-muted">{item.citations_count ?? "—"}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>继续提问</CardTitle>
                <CardDescription>
                  依赖已配置的模型；未配置时会明确提示，不会伪造回答。
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={ask} className="flex flex-wrap gap-2">
                <input
                  value={askQuestion}
                  onChange={(event) => setAskQuestion(event.target.value)}
                  placeholder="例如：这些方法在动态场景下的主要失败模式是什么？"
                  className="h-9 min-w-[240px] flex-1 rounded-sm border border-line bg-paper px-3 text-body text-ink placeholder:text-faint focus-ring"
                />
                <Button type="submit" variant="secondary" disabled={asking || !askQuestion.trim()}>
                  <Icon name="message" size={15} />
                  {asking ? "提问中…" : "提问"}
                </Button>
              </form>
              {answer ? (
                <div className="mt-4 space-y-3 rounded-sm border border-line bg-paper px-4 py-3">
                  <p className="whitespace-pre-wrap text-body leading-6 text-ink">{answer.answer}</p>
                  <p className="text-caption text-faint">模型：{answer.model} · {answer.note}</p>
                  {answer.citations?.length ? (
                    <div className="space-y-1 border-t border-line pt-2">
                      <p className="text-caption text-muted">上下文证据</p>
                      {(answer.citations ?? []).map((citation) => (
                        <p key={citation.evidence_id} className="text-caption">
                          {citation.url ? (
                            <a
                              href={citation.url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-signal hover:underline"
                            >
                              {citation.title}
                            </a>
                          ) : (
                            citation.title
                          )}
                          <span className="ml-2 text-faint">{stanceLabel(citation.stance)}</span>
                        </p>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>

        <aside className="space-y-4">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>结论与状态</CardTitle>
                <CardDescription>问题状态由人工维护，检索只给出建议。</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={saveStatus} className="space-y-3">
                <div>
                  <label className="mb-1 block text-caption text-muted">状态</label>
                  <select
                    value={status}
                    onChange={(event) => setStatus(event.target.value)}
                    className="h-9 w-full rounded-sm border border-line bg-surface px-2 text-body text-ink focus-ring"
                  >
                    {RESEARCH_STATUS_ORDER.map((value) => (
                      <option key={value} value={value}>
                        {researchStatusLabel(value)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-caption text-muted">结论</label>
                  <textarea
                    value={conclusion}
                    onChange={(event) => setConclusion(event.target.value)}
                    rows={4}
                    className="w-full rounded-sm border border-line bg-paper px-3 py-2 text-body text-ink placeholder:text-faint focus-ring"
                    placeholder="写出人工确认后的结论，并保留可追溯的文献链接。"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-caption text-muted">状态依据（可选）</label>
                  <textarea
                    value={rationale}
                    onChange={(event) => setRationale(event.target.value)}
                    rows={2}
                    className="w-full rounded-sm border border-line bg-paper px-3 py-2 text-body text-ink placeholder:text-faint focus-ring"
                  />
                </div>
                <Button type="submit" variant="primary" disabled={saving}>
                  <Icon name="check" size={15} />
                  {saving ? "保存中…" : "保存结论"}
                </Button>
              </form>
            </CardContent>
          </Card>

          {issue.suggested_status || issue.suggested_conclusion ? (
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>检索建议</CardTitle>
                  <CardDescription>系统建议不会自动改变问题状态。</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={researchStatusTone(issue.suggested_status)}>
                    建议：{researchStatusLabel(issue.suggested_status)}
                  </Badge>
                  <Button type="button" variant="accent" size="sm" disabled={saving} onClick={adoptSuggestion}>
                    <Icon name="check" size={14} />
                    采纳建议
                  </Button>
                </div>
                {issue.suggested_conclusion ? (
                  <p className="text-small leading-5 text-muted">{issue.suggested_conclusion}</p>
                ) : null}
                {issue.status_rationale ? (
                  <p className="text-caption leading-5 text-faint">{issue.status_rationale}</p>
                ) : null}
                {suggestion ? (
                  <p className="text-caption text-faint">
                    本建议基于 {suggestion.heuristic}，未自动修改状态。
                  </p>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <div>
                <CardTitle>历史版本</CardTitle>
                <CardDescription>每次创建、修改、检索与回退都会生成快照。</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              {revisions.length === 0 ? (
                <p className="text-small text-faint">暂无历史。</p>
              ) : (
                <div className="space-y-2">
                  {revisions.map((revision) => {
                    const snapshotStatus =
                      typeof revision.snapshot.status === "string" ? revision.snapshot.status : "";
                    const snapshotQuestion =
                      typeof revision.snapshot.question === "string" ? revision.snapshot.question : "";
                    return (
                      <div
                        key={revision.id}
                        className="rounded-xs border border-line bg-paper px-3 py-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="mono text-caption text-ink">v{revision.revision_no}</span>
                            {snapshotStatus ? <StatusPill status={snapshotStatus} /> : null}
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => revert(revision.revision_no)}
                          >
                            <Icon name="history" size={13} />
                            回退
                          </Button>
                        </div>
                        <p className="mt-1 text-caption text-faint">
                          {formatDateTime(revision.created_at)}
                        </p>
                        {snapshotQuestion ? (
                          <p className="mt-1 line-clamp-2 text-caption text-muted">
                            {snapshotQuestion}
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
