"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClass } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { clientApi } from "@/lib/client-api";
import type { SourceSummary } from "@/lib/contracts";

type QaCitation = {
  rank: number;
  source_id: string;
  source_title: string;
  source_type: string;
  source_span_id: string;
  page: number | null;
  section: string | null;
  location: string;
  quote: string;
  score: number;
  keyword_hits: number;
  demo: false;
};

type QaAnswer = {
  mode: "demo" | "model" | "no_context";
  answer: string;
  citations: QaCitation[];
  citations_are_demo: false;
  answer_is_demo: boolean;
  demo_notice: string | null;
  retrieval: {
    method: string;
    scope: Record<string, unknown>;
    total_hits: number;
    tokens: string[];
  };
  empty: boolean;
  model: string | null;
  usage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  } | null;
  latency_ms: number;
  thread_id?: string | null;
  message_id?: string | null;
  persisted?: boolean;
};

type QaThread = {
  id: string;
  title: string | null;
  scope_type: string;
  scope_id: string | null;
  last_message_at: string | null;
  created_at: string;
  message_count: number;
};

type QaHistoryCitation = {
  source_span_id: string | null;
  title: string | null;
  quote: string | null;
  rank: number;
};

type QaHistoryMessage = {
  id: string;
  role: string;
  content: string | null;
  status: string;
  model: string | null;
  latency_ms: number | null;
  mode: string | null;
  created_at: string;
  citations: QaHistoryCitation[];
};

type QaThreadDetail = { thread: QaThread; messages: QaHistoryMessage[] };

type RequestError = {
  status: number;
  code?: string;
  message: string;
};

const SOURCE_STATUS: Record<string, string> = {
  ready: "已就绪",
  parsed_browser: "浏览器已解析",
  partial: "部分解析",
  pending_manual: "待解析",
  queued: "排队中",
  parsing: "解析中",
  failed: "解析失败",
  error: "解析失败",
};

const MODE_META: Record<
  QaAnswer["mode"],
  { label: string; tone: "sage" | "amber" | "muted" }
> = {
  model: { label: "真实模型回答", tone: "sage" },
  demo: { label: "演示模式", tone: "amber" },
  no_context: { label: "未检索到资料", tone: "muted" },
};

function errorTitle(error: RequestError): string {
  if (error.status === 501) return "问答能力尚未实现（501）";
  if (error.status === 503) return "模型服务暂不可用（503）";
  if (error.status === 504) return "模型服务响应超时（504）";
  if (error.status === 401) return "登录状态已失效（401）";
  if (error.status === 429) return "请求过于频繁（429）";
  if (error.status === 0) return "请求失败";
  return `问答请求失败（HTTP ${error.status}）`;
}

function errorDetail(error: RequestError): string {
  if (error.status === 503) {
    return `${error.message}。服务端没有配置真实模型，或模型服务暂时不可用；本页不会把失败伪装成回答。`;
  }
  if (error.status === 501) {
    return `${error.message}。该接口在当前部署里尚未迁移，请保留这条错误码用于排查。`;
  }
  return error.message;
}

function citationHref(workspaceId: string, citation: QaCitation): string {
  const params = new URLSearchParams({ source: citation.source_id });
  if (citation.page) {
    params.set("sourcePage", String(citation.page));
  }
  return `/w/${workspaceId}/explain?${params.toString()}`;
}

function pdfHref(citation: QaCitation): string {
  const page = citation.page ? `#page=${citation.page}` : "";
  return `/api/backend/api/v1/sources/${encodeURIComponent(citation.source_id)}/download${page}`;
}

export function AskLens({
  workspaceId,
  sources,
  sourcesError,
}: {
  workspaceId: string;
  sources: SourceSummary[];
  sourcesError: string | null;
}) {
  const [question, setQuestion] = useState("");
  const [scopeId, setScopeId] = useState("");
  const [loading, setLoading] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [slow, setSlow] = useState(false);
  const [answer, setAnswer] = useState<QaAnswer | null>(null);
  const [error, setError] = useState<RequestError | null>(null);
  const [threads, setThreads] = useState<QaThread[]>([]);
  const [threadsLoading, setThreadsLoading] = useState(true);
  const [threadsError, setThreadsError] = useState("");
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [history, setHistory] = useState<QaHistoryMessage[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const cancelReasonRef = useRef<"user" | "timeout" | null>(null);

  const loadThreads = useCallback(async () => {
    setThreadsLoading(true);
    const response = await clientApi<{ items: QaThread[] }>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/qa/threads?limit=20`,
    );
    setThreadsLoading(false);
    if (!response.ok) {
      setThreadsError(response.error);
      return;
    }
    setThreadsError("");
    setThreads(response.data.items);
  }, [workspaceId]);

  const openThread = useCallback(async (threadId: string) => {
    setActiveThreadId(threadId);
    setHistoryLoading(true);
    setHistoryError("");
    const response = await clientApi<QaThreadDetail>(
      `/api/v1/qa/threads/${encodeURIComponent(threadId)}/messages`,
    );
    setHistoryLoading(false);
    if (!response.ok) {
      setHistoryError(response.error);
      setHistory([]);
      return;
    }
    setHistory(response.data.messages);
  }, []);

  useEffect(() => {
    void loadThreads();
  }, [loadThreads]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  function cancel(reason: "user" | "timeout") {
    cancelReasonRef.current = reason;
    abortRef.current?.abort();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || loading) {
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    cancelReasonRef.current = null;
    const startedAt = Date.now();
    setLoading(true);
    setElapsed(0);
    setSlow(false);
    setError(null);
    setAnswer(null);

    const ticker = window.setInterval(() => {
      const seconds = Math.floor((Date.now() - startedAt) / 1000);
      setElapsed(seconds);
      if (seconds >= 25) {
        setSlow(true);
      }
    }, 1000);
    // Hard ceiling so a dead connection cannot leave the page spinning forever.
    const hardStop = window.setTimeout(() => cancel("timeout"), 120_000);

    const body: Record<string, unknown> = { question: trimmed, limit: 6 };
    if (scopeId) {
      body.scope = { source_id: scopeId };
    }
    if (activeThreadId) {
      body.thread_id = activeThreadId;
    }

    try {
      const response = await clientApi<QaAnswer>(
        `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/qa`,
        {
          method: "POST",
          body: JSON.stringify(body),
          signal: controller.signal,
        },
      );
      if (response.ok) {
        setAnswer(response.data);
        if (response.data.persisted) {
          void loadThreads();
          if (activeThreadId) {
            void openThread(activeThreadId);
          }
        }
      } else if (response.status === 0 && cancelReasonRef.current) {
        setError({
          status: 0,
          message:
            cancelReasonRef.current === "timeout"
              ? "请求超过 120 秒仍未返回，已自动取消。请缩小资料范围后重试。"
              : "请求已取消。",
        });
      } else {
        setError({
          status: response.status,
          code: response.code,
          message: response.error,
        });
      }
    } catch (caught) {
      setError({
        status: 0,
        message: caught instanceof Error ? caught.message : "网络请求失败",
      });
    } finally {
      window.clearInterval(ticker);
      window.clearTimeout(hardStop);
      abortRef.current = null;
      setLoading(false);
      setSlow(false);
    }
  }

  return (
    <div className="min-w-0">
      <PageHeader
        eyebrow={
          <>
            <span className="mono text-[10px] uppercase tracking-[0.18em] text-faint">
              工作区镜头
            </span>
            <span className="text-line">/</span>
            <span>问答</span>
          </>
        }
        title="问答"
        description="基于工作区已解析资料检索原文片段并回答。引用始终来自数据库；回答是否为演示数据会明确标注。"
        actions={
          <>
            <Link
              href={`/w/${workspaceId}/overview`}
              className={buttonClass("secondary", "sm")}
            >
              <Icon name="layout" size={15} />
              返回总览
            </Link>
            <Link href="/import" className={buttonClass("primary", "sm")}>
              <Icon name="file" size={15} />
              导入资料
            </Link>
          </>
        }
      />

      {sourcesError ? (
        <div className="mt-4">
          <ErrorState
            title="资料范围加载失败"
            message={`${sourcesError}。仍可对整个工作区提问，但无法按单份资料筛选。`}
          />
        </div>
      ) : null}

      <Card className="mt-6">
        <CardHeader>
          <div className="min-w-0">
            <CardTitle>提问</CardTitle>
            <p className="mt-1 text-small text-muted">
              检索使用原文关键词与 trigram 相似度，不做向量语义检索；没有命中的回答会明确说明。
            </p>
          </div>
          <Badge tone="muted">{sources.length} 份资料可选</Badge>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-3">
            <label className="block space-y-1.5">
              <span className="text-small font-medium text-ink">问题</span>
              <textarea
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                rows={3}
                maxLength={2000}
                placeholder="例如：这份资料第 2 页讲了什么？关键结论是什么？"
                className="focus-ring w-full resize-y rounded-sm border border-line bg-surface px-3 py-2 text-sm leading-6 text-ink placeholder:text-faint"
              />
              <span className="block text-caption text-faint">
                {question.length}/2000 · 最多等待 120 秒，超过 25 秒会提示进度
              </span>
            </label>

            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <label className="block min-w-0 space-y-1.5">
                <span className="text-small font-medium text-ink">资料范围</span>
                <select
                  value={scopeId}
                  onChange={(event) => setScopeId(event.target.value)}
                  className="focus-ring h-9 w-full rounded-sm border border-line bg-surface px-3 text-sm text-ink"
                >
                  <option value="">整个工作区（全部资料）</option>
                  {sources.map((source) => {
                    const status = SOURCE_STATUS[source.status] ?? source.status;
                    return (
                      <option key={source.id} value={source.id}>
                        {source.title} · {status}
                      </option>
                    );
                  })}
                </select>
              </label>
              <Button
                type="submit"
                variant="primary"
                disabled={loading || !question.trim()}
              >
                <Icon name={loading ? "clock" : "message"} size={16} />
                {loading ? `正在检索… ${elapsed}s` : "提问"}
              </Button>
            </div>

            {loading ? (
              <div
                role="status"
                className="rounded-sm border border-line bg-paper px-3 py-2 text-small text-muted"
              >
                <span className="inline-flex items-center gap-2">
                  <Icon name="clock" size={15} className="text-amber" />
                  {slow
                    ? `已等待 ${elapsed} 秒，服务仍在处理。可以继续等待，或取消后缩小资料范围重试。`
                    : `正在检索资料并生成回答… 已等待 ${elapsed} 秒`}
                </span>
                <button
                  type="button"
                  onClick={() => cancel("user")}
                  className="ml-3 inline-flex h-6 items-center rounded-xs border border-line bg-surface px-2 text-caption text-ink hover:bg-surface-hover"
                >
                  取消请求
                </button>
              </div>
            ) : null}
          </form>
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <div className="min-w-0">
            <CardTitle>问答历史</CardTitle>
            <p className="mt-1 text-small text-muted">
              线程与消息真实写入 qa_threads / qa_messages / citations；选中一个线程后继续提问会追加在同一线程里。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone="muted">{threads.length} 个线程</Badge>
            {activeThreadId ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setActiveThreadId(null);
                  setHistory([]);
                  setHistoryError("");
                }}
              >
                新对话
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {threadsLoading ? (
            <p className="text-small text-muted">正在加载历史线程…</p>
          ) : threadsError ? (
            <p className="text-small text-cinnabar">历史线程加载失败：{threadsError}</p>
          ) : threads.length === 0 ? (
            <p className="text-small text-muted">
              还没有历史线程。提出第一个问题后，这里会出现真实落库的线程。
            </p>
          ) : (
            <ul className="max-h-52 space-y-1 overflow-y-auto scroll-thin">
              {threads.map((thread) => (
                <li key={thread.id}>
                  <button
                    type="button"
                    onClick={() => void openThread(thread.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-sm border px-2.5 py-2 text-left transition-colors ${
                      activeThreadId === thread.id
                        ? "border-signal/40 bg-signal/10"
                        : "border-line bg-paper hover:bg-surface-hover"
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate text-small text-ink">
                      {thread.title ?? "未命名线程"}
                    </span>
                    <span className="mono shrink-0 text-caption text-faint">
                      {thread.message_count} 条 · {thread.last_message_at?.slice(0, 16).replace("T", " ") ?? "—"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {activeThreadId ? (
            <div className="border-t border-line pt-3">
              {historyLoading ? (
                <p className="text-small text-muted">正在读取线程消息…</p>
              ) : historyError ? (
                <p className="text-small text-cinnabar">线程消息加载失败：{historyError}</p>
              ) : history.length === 0 ? (
                <p className="text-small text-muted">这个线程还没有消息。</p>
              ) : (
                <ol className="space-y-2">
                  {history.map((message) => (
                    <li
                      key={message.id}
                      className={`rounded-sm border px-3 py-2 ${
                        message.role === "user"
                          ? "border-line bg-paper"
                          : "border-sage/30 bg-sage/5"
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2 text-caption text-faint">
                        <span className="mono">{message.role === "user" ? "我" : "助手"}</span>
                        {message.role === "assistant" ? (
                          <Badge tone={message.mode === "model" ? "sage" : "amber"}>
                            {message.mode === "model" ? "真实模型" : "演示模式"}
                          </Badge>
                        ) : null}
                        <span>{message.created_at.slice(0, 16).replace("T", " ")}</span>
                        {message.citations.length > 0 ? (
                          <span>引用 {message.citations.length} 条</span>
                        ) : null}
                      </div>
                      <p className="mt-1 whitespace-pre-wrap break-words text-small leading-6 text-ink">
                        {message.content ?? ""}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {error ? (
        <div className="mt-4">
          <ErrorState
            title={errorTitle(error)}
            message={errorDetail(error)}
            action={
              error.code ? (
                <span className="mono rounded-xs border border-line bg-surface px-2 py-1 text-caption text-muted">
                  error.code: {error.code}
                </span>
              ) : null
            }
          />
        </div>
      ) : null}

      {answer ? (
        <div className="mt-6 min-w-0 space-y-4">
          {answer.persisted === false ? (
            <div
              role="status"
              className="rounded-md border border-cinnabar/40 bg-cinnabar/5 px-4 py-3 text-small text-cinnabar"
            >
              本次回答已生成，但历史未能写入数据库（persisted=false），刷新后不会出现在「问答历史」里。
            </div>
          ) : answer.thread_id ? (
            <p className="text-caption text-faint">
              已写入问答线程 {answer.thread_id}，可在上方「问答历史」继续提问。
            </p>
          ) : null}
          {answer.mode === "demo" ? (
            <div
              role="status"
              className="rounded-md border border-amber/40 bg-amber/10 px-4 py-3"
            >
              <div className="flex items-start gap-3">
                <Icon name="alert" size={18} className="mt-0.5 shrink-0 text-amber" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-amber">
                    演示数据，未调用真实模型
                  </p>
                  <p className="mt-1 break-words text-small leading-5 text-amber/90">
                    {answer.demo_notice ??
                      "这是演示数据，未调用真实模型。"}
                    回答文本由检索到的原文片段拼装，不代表模型生成；下方引用仍是数据库里的真实检索结果。
                  </p>
                </div>
              </div>
            </div>
          ) : null}

          <Card>
            <CardHeader>
              <div className="min-w-0">
                <CardTitle>回答</CardTitle>
                <p className="mt-1 text-small text-muted">
                  {answer.mode === "model"
                    ? `由 ${answer.model ?? "真实模型"} 生成，耗时 ${answer.latency_ms} ms。`
                    : `耗时 ${answer.latency_ms} ms · 检索方式 ${answer.retrieval.method}`}
                </p>
              </div>
              <Badge tone={MODE_META[answer.mode].tone} dot>
                {MODE_META[answer.mode].label}
              </Badge>
            </CardHeader>
            <CardContent>
              <p className="whitespace-pre-wrap break-words text-[15px] leading-7 text-ink">
                {answer.answer}
              </p>
            </CardContent>
          </Card>

          <Card className="border-sage/40">
            <CardHeader>
              <div className="min-w-0">
                <CardTitle>引用 · 真实检索结果</CardTitle>
                <p className="mt-1 text-small text-muted">
                  每条引用都来自 source_spans 中的真实原文片段，与回答是否为演示无关；点击可回到阅读器对应页。
                </p>
              </div>
              <Badge tone="sage" dot>
                来自数据库 · 非演示
              </Badge>
            </CardHeader>
            <CardContent>
              {answer.citations.length === 0 ? (
                <EmptyState
                  icon="search"
                  title="没有检索到引用"
                  description="当前资料范围内没有匹配的原文片段，因此本次回答没有可展示的来源。请先导入并解析资料，或换用资料中出现的具体关键词。"
                  hint={`检索词：${answer.retrieval.tokens.join(" / ") || "无（问题太短）"}`}
                />
              ) : (
                <ol className="space-y-3">
                  {answer.citations.map((citation) => (
                    <li
                      key={citation.source_span_id}
                      className="min-w-0 rounded-md border border-line bg-paper/60 px-3 py-3"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="mono rounded-xs bg-ink px-1.5 py-0.5 text-[11px] text-paper">
                          [{citation.rank}]
                        </span>
                        <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">
                          {citation.source_title}
                        </span>
                        <Badge tone="sage">
                          {citation.page ? `第 ${citation.page} 页` : citation.location}
                        </Badge>
                      </div>
                      <blockquote className="mt-2 whitespace-pre-wrap break-words border-l-2 border-sage/60 bg-surface px-3 py-2 text-[13px] leading-6 text-ink/85">
                        {citation.quote}
                      </blockquote>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Link
                          href={citationHref(workspaceId, citation)}
                          className={buttonClass("secondary", "sm")}
                        >
                          <Icon name="presentation" size={14} />
                          在阅读器查看
                          {citation.page ? `第 ${citation.page} 页` : "对应位置"}
                        </Link>
                        <a
                          href={pdfHref(citation)}
                          target="_blank"
                          rel="noreferrer"
                          className={buttonClass("ghost", "sm")}
                        >
                          <Icon name="external" size={14} />
                          打开原始 PDF
                          {citation.page ? `（第 ${citation.page} 页）` : ""}
                        </a>
                        <span className="mono text-caption text-faint">
                          命中 {citation.keyword_hits} 个关键词
                        </span>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>

          <p className="break-words text-caption text-faint">
            检索范围：
            {typeof answer.retrieval.scope.source_id === "string"
              ? `单份资料 ${answer.retrieval.scope.source_id}`
              : "整个工作区"}
            {" · "}命中 {answer.retrieval.total_hits} 条 · 检索词{" "}
            {answer.retrieval.tokens.join(" / ") || "无"}
          </p>
        </div>
      ) : null}
    </div>
  );
}
