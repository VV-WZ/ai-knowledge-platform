"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { Icon } from "@/components/icons";
import { useNotebookCollect } from "@/components/notebook/useNotebookCollect";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Markdown } from "@/components/ui/Markdown";
import { cn } from "@/lib/cn";
import { clientApi } from "@/lib/client-api";
import type { Notebook, SourceSummary } from "@/lib/contracts";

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
  source_id?: string | null;
  title: string | null;
  quote: string | null;
  page?: number | null;
  section?: string | null;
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

type Mode = "demo" | "model" | "no_context";

type DisplayCitation = {
  rank: number;
  title: string;
  quote: string;
  page: number | null;
  sourceId: string | null;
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

const MODE_META: Record<Mode, { label: string; tone: "sage" | "amber" | "muted" }> = {
  model: { label: "真实模型回答", tone: "sage" },
  demo: { label: "演示模式", tone: "amber" },
  no_context: { label: "未检索到资料", tone: "muted" },
};

const SAMPLE_QUESTIONS = [
  "这份资料的核心贡献是什么？",
  "作者用什么证据支撑结论？",
  "第 2 页讲了什么？",
];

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

function citationHref(workspaceId: string, citation: DisplayCitation): string {
  const params = new URLSearchParams();
  if (citation.sourceId) params.set("source", citation.sourceId);
  if (citation.page) params.set("sourcePage", String(citation.page));
  return `/w/${workspaceId}/explain${params.size ? `?${params.toString()}` : ""}`;
}

function normalizeMode(value: string | null): Mode {
  return value === "model" || value === "demo" || value === "no_context" ? value : "demo";
}

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function AskLens({
  workspaceId,
  sources,
  sourcesError,
  initialNotebooks,
  initialMessageId,
}: {
  workspaceId: string;
  sources: SourceSummary[];
  sourcesError: string | null;
  initialNotebooks: Notebook[];
  initialMessageId?: string | null;
}) {
  const [question, setQuestion] = useState("");
  const [scopeId, setScopeId] = useState("");
  const [loading, setLoading] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [slow, setSlow] = useState(false);
  const [answer, setAnswer] = useState<QaAnswer | null>(null);
  const [lastQuestion, setLastQuestion] = useState("");
  const [error, setError] = useState<RequestError | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const [threads, setThreads] = useState<QaThread[]>([]);
  const [threadsLoading, setThreadsLoading] = useState(true);
  const [threadsError, setThreadsError] = useState("");
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [history, setHistory] = useState<QaHistoryMessage[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [focusMessageId, setFocusMessageId] = useState<string | null>(
    initialMessageId ?? null,
  );
  const abortRef = useRef<AbortController | null>(null);
  const cancelReasonRef = useRef<"user" | "timeout" | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const notebookCollect = useNotebookCollect(workspaceId, initialNotebooks);

  const loadThreads = useCallback(async () => {
    setThreadsLoading(true);
    const response = await clientApi<{ items: QaThread[] }>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/qa/threads?limit=30`,
    );
    setThreadsLoading(false);
    if (!response.ok) {
      setThreadsError(response.error);
      return;
    }
    setThreadsError("");
    setThreads(response.data.items);
  }, [workspaceId]);

  const openThread = useCallback(async (threadId: string): Promise<boolean> => {
    setActiveThreadId(threadId);
    setHistoryOpen(false);
    setHistoryLoading(true);
    setHistoryError("");
    setAnswer(null);
    setError(null);
    setTimedOut(false);
    const response = await clientApi<QaThreadDetail>(
      `/api/v1/qa/threads/${encodeURIComponent(threadId)}/messages`,
    );
    setHistoryLoading(false);
    if (!response.ok) {
      setHistoryError(response.error);
      setHistory([]);
      return false;
    }
    setHistory(response.data.messages);
    return true;
  }, []);

  useEffect(() => {
    void loadThreads();
  }, [loadThreads]);

  // Deep link from a notebook source chip: `?message=<id>` must open the thread
  // that message belongs to and highlight it instead of showing the empty state.
  useEffect(() => {
    if (!initialMessageId) return;
    let cancelled = false;
    void (async () => {
      const response = await clientApi<{ id: string; thread_id: string }>(
        `/api/v1/qa/messages/${encodeURIComponent(initialMessageId)}`,
      );
      if (cancelled || !response.ok) return;
      setFocusMessageId(initialMessageId);
      const loaded = await openThread(response.data.thread_id);
      if (!loaded || cancelled) return;
      window.setTimeout(() => {
        document
          .getElementById(`qa-message-${initialMessageId}`)
          ?.scrollIntoView({ block: "center" });
      }, 120);
    })();
    return () => {
      cancelled = true;
    };
  }, [initialMessageId, openThread]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [history.length, answer, loading]);

  function cancel(reason: "user" | "timeout") {
    cancelReasonRef.current = reason;
    abortRef.current?.abort();
  }

  function newConversation() {
    setActiveThreadId(null);
    setHistory([]);
    setHistoryError("");
    setAnswer(null);
    setError(null);
    setTimedOut(false);
    setLastQuestion("");
    setQuestion("");
    setHistoryOpen(false);
  }

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied((value) => (value === key ? null : value)), 1800);
    } catch {
      setCopied(null);
    }
  }

  async function submit(event?: FormEvent, override?: string) {
    event?.preventDefault();
    const trimmed = (override ?? question).trim();
    if (!trimmed || loading) return;

    const controller = new AbortController();
    abortRef.current = controller;
    cancelReasonRef.current = null;
    const startedAt = Date.now();
    setLoading(true);
    setElapsed(0);
    setSlow(false);
    setError(null);
    setTimedOut(false);
    setAnswer(null);
    setLastQuestion(trimmed);
    setHistoryOpen(false);

    const ticker = window.setInterval(() => {
      const seconds = Math.floor((Date.now() - startedAt) / 1000);
      setElapsed(seconds);
      if (seconds >= 25) setSlow(true);
    }, 1000);
    const hardStop = window.setTimeout(() => cancel("timeout"), 120_000);

    const body: Record<string, unknown> = { question: trimmed, limit: 6 };
    if (scopeId) body.scope = { source_ids: [scopeId] };
    if (activeThreadId) body.thread_id = activeThreadId;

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
        setQuestion("");
        if (response.data.persisted) {
          void loadThreads();
          if (response.data.thread_id) {
            const loaded = await openThread(response.data.thread_id);
            if (loaded) setAnswer(null);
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
        if (cancelReasonRef.current === "timeout") setTimedOut(true);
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

  const activeThread = threads.find((thread) => thread.id === activeThreadId) ?? null;
  const liveInHistory =
    Boolean(answer?.message_id) &&
    history.some((message) => message.id === answer?.message_id);
  const hasConversation = history.length > 0 || Boolean(answer) || loading;
  const showWelcome = !hasConversation && !activeThreadId && !error;

  function renderThreadList(onPick?: () => void) {
    if (threadsLoading) {
      return <p className="px-2 py-3 text-micro text-muted">正在加载历史…</p>;
    }
    if (threadsError) {
      return <p className="px-2 py-3 text-micro text-cinnabar">历史加载失败：{threadsError}</p>;
    }
    if (threads.length === 0) {
      return (
        <p className="px-2 py-3 text-micro leading-5 text-faint">
          还没有历史对话。提出第一个问题后，线程会真实写入数据库。
        </p>
      );
    }
    return (
      <div className="space-y-0.5">
        {threads.map((thread) => (
          <button
            key={thread.id}
            type="button"
            onClick={() => {
              void openThread(thread.id);
              onPick?.();
            }}
            className={cn(
              "flex w-full items-start gap-2 rounded-sm px-2 py-2 text-left transition-colors",
              activeThreadId === thread.id
                ? "bg-signal/10"
                : "hover:bg-surface-hover",
            )}
          >
            <Icon
              name="message"
              size={13}
              className={cn("mt-0.5 shrink-0", activeThreadId === thread.id ? "text-signal" : "text-faint")}
            />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-1 block text-micro font-medium text-ink">
                {thread.title ?? "未命名对话"}
              </span>
              <span className="mono mt-0.5 block text-micro text-faint">
                {thread.message_count} 条 |{" "}
                {formatTime(thread.last_message_at ?? thread.created_at)}
              </span>
            </span>
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100dvh-9rem)] min-h-[560px] bg-paper">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-line bg-surface md:flex">
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line px-3">
          <div className="flex items-center gap-1.5">
            <Icon name="message" size={14} className="text-faint" />
            <span className="text-micro font-semibold text-ink">对话历史</span>
            <span className="mono text-micro text-faint">{threads.length}</span>
          </div>
          <button
            type="button"
            onClick={newConversation}
            className="focus-ring inline-flex h-10 w-10 items-center justify-center rounded-sm text-muted hover:bg-surface-hover hover:text-ink md:h-8 md:w-8"
            aria-label="新对话"
            title="新对话"
          >
            <Icon name="plus" size={13} />
          </button>
        </div>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-2">{renderThreadList()}</div>
        <div className="border-t border-line px-3 py-2.5">
          <p className="flex items-center gap-1 text-micro text-faint">
            <span className="h-1.5 w-1.5 rounded-full bg-amber" />
            演示回答会明确标注，引用始终来自原文
          </p>
        </div>
      </aside>

      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-surface px-3">
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="focus-ring inline-flex h-8 w-8 items-center justify-center rounded-sm border border-line text-muted md:hidden"
            aria-label="打开历史对话"
          >
            <Icon name="menu" size={15} />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-caption font-semibold text-ink">
              {activeThread?.title ?? "AI 文献问答"}
            </p>
            <p className="truncate text-micro text-faint">
              {activeThread
                ? `${activeThread.message_count} 条消息 | 继续提问会追加到同一线程`
                : "基于已解析原文检索 | 引用可跳回阅读器"}
            </p>
          </div>
          <select
            value={scopeId}
            onChange={(event) => setScopeId(event.target.value)}
            aria-label="资料范围"
            className="focus-ring hidden h-8 max-w-[220px] rounded-sm border border-line bg-surface px-2 text-micro text-ink sm:block"
          >
            <option value="">整个工作区</option>
            {sources.map((source) => (
              <option key={source.id} value={source.id}>
                {source.title} | {SOURCE_STATUS[source.status] ?? source.status}
              </option>
            ))}
          </select>
          <Badge tone="muted" className="hidden lg:inline-flex">
            {sources.length} 份资料
          </Badge>
          <button
            type="button"
            onClick={newConversation}
            className="focus-ring inline-flex h-10 w-10 items-center justify-center rounded-sm border border-line text-muted hover:bg-surface-hover md:hidden"
            aria-label="新对话"
          >
            <Icon name="plus" size={15} />
          </button>
        </header>

        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[820px] px-4 py-5">
            {sourcesError ? (
              <div className="mb-4 rounded-md border border-cinnabar/30 bg-cinnabar/5 px-3 py-2 text-micro text-cinnabar">
                资料范围加载失败：{sourcesError}。仍可对整个工作区提问。
              </div>
            ) : null}

            {showWelcome ? (
              <div className="mx-auto max-w-lg py-8 text-center">
                <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-iris/10 text-iris">
                  <Icon name="sparkles" size={22} />
                </span>
                <h1 className="mt-4 font-display text-h2 font-semibold text-ink">
                  基于工作区资料提问
                </h1>
                <p className="mx-auto mt-1.5 max-w-md text-caption leading-6 text-muted">
                  从已解析原文检索片段并回答。引用来自数据库；回答由真实模型还是演示模式生成，会逐条标注。
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5">
                  {SAMPLE_QUESTIONS.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => {
                        setQuestion(item);
                        document.getElementById("ask-input")?.focus();
                      }}
                      className="focus-ring text-small text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary"
                    >
                      {item}
                    </button>
                  ))}
                </div>
                <p className="mt-4 text-caption text-faint">
                  检索使用原文关键词与 trigram 相似度；无命中时会明确说明。
                </p>
              </div>
            ) : null}

            {historyLoading && history.length === 0 && !answer ? (
              <p className="py-6 text-center text-micro text-muted">正在读取对话…</p>
            ) : null}

            {!historyLoading && activeThreadId && history.length === 0 && !answer && !loading ? (
              <p className="py-6 text-center text-micro text-muted">
                {historyError ? `对话加载失败：${historyError}` : "这个对话还没有消息。"}
              </p>
            ) : null}

            <div className="space-y-5">
              {history.map((message) => (
                <div
                  key={message.id}
                  id={`qa-message-${message.id}`}
                  className={cn(
                    "rounded-lg transition-shadow duration-200",
                    focusMessageId === message.id
                      ? "ring-2 ring-signal/40 ring-offset-2 ring-offset-paper"
                      : undefined,
                  )}
                >
                  {message.role === "user" ? (
                    <div className="flex justify-end">
                      <div className="max-w-[88%] rounded-lg rounded-br-sm bg-ink px-3.5 py-2.5 text-small leading-6 text-paper">
                        {message.content ?? ""}
                      </div>
                    </div>
                  ) : (
                    <AssistantMessage
                      workspaceId={workspaceId}
                      content={message.content ?? ""}
                      mode={normalizeMode(message.mode)}
                      model={message.model}
                      createdAt={message.created_at}
                      citations={message.citations.map((citation) => ({
                        rank: citation.rank,
                        title: citation.title ?? "原文片段",
                        quote: citation.quote ?? "",
                        page: citation.page ?? null,
                        sourceId: citation.source_id ?? null,
                      }))}
                      copied={copied === message.id}
                      onCopy={() => void copyText(message.id, message.content ?? "")}
                      canCollect={Boolean(message.id)}
                      collectBusy={notebookCollect.busy}
                      onCollect={() =>
                        void notebookCollect.collect({ type: "qa_message", id: message.id })
                      }
                    />
                  )}
                </div>
              ))}

              {loading ? (
                <>
                  <div className="flex justify-end">
                    <div className="max-w-[88%] rounded-lg rounded-br-sm bg-ink px-3.5 py-2.5 text-small leading-6 text-paper">
                      {lastQuestion}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 rounded-md border border-line bg-surface px-3 py-2.5 text-micro text-muted">
                    <Icon name="clock" size={13} className="text-amber" />
                    {slow
                      ? `已等待 ${elapsed} 秒，服务仍在处理。可以继续等待，或取消后缩小资料范围。`
                      : `正在检索资料并组织回答… 已等待 ${elapsed} 秒`}
                  </div>
                </>
              ) : null}

              {answer && !liveInHistory ? (
                <>
                  <div className="flex justify-end">
                    <div className="max-w-[88%] rounded-lg rounded-br-sm bg-ink px-3.5 py-2.5 text-small leading-6 text-paper">
                      {lastQuestion}
                    </div>
                  </div>
                  <AssistantMessage
                    workspaceId={workspaceId}
                    content={answer.answer}
                    mode={answer.mode}
                    model={answer.model}
                    createdAt={new Date().toISOString()}
                    latency={answer.latency_ms}
                    demoNotice={answer.demo_notice}
                    persisted={answer.persisted}
                    citations={answer.citations.map((citation) => ({
                      rank: citation.rank,
                      title: citation.source_title,
                      quote: citation.quote,
                      page: citation.page,
                      sourceId: citation.source_id,
                    }))}
                    copied={copied === answer.message_id}
                    onCopy={() => void copyText(answer.message_id ?? "live", answer.answer)}
                    canCollect={Boolean(answer.message_id)}
                    collectBusy={notebookCollect.busy}
                    onCollect={() => {
                      if (answer.message_id) {
                        void notebookCollect.collect({
                          type: "qa_message",
                          id: answer.message_id,
                        });
                      }
                    }}
                  />
                  <p className="break-words text-micro text-faint">
                    检索范围：
                    {typeof answer.retrieval.scope.source_id === "string"
                      ? "单份资料"
                      : "整个工作区"}
                    {" | "}命中 {answer.retrieval.total_hits} 条 | 检索词{" "}
                    {answer.retrieval.tokens.join(" / ") || "无"}
                  </p>
                </>
              ) : null}
            </div>

            {timedOut && error ? (
              <div className="mt-5 rounded-md border border-amber/35 bg-amber/10 px-4 py-3">
                <p className="text-caption font-semibold text-amber">回答超时（120 秒）</p>
                <p className="mt-1 text-micro leading-5 text-muted">
                  问题已保留，可直接重试；也可以缩小资料范围后再提问。
                </p>
                <p className="mt-2 rounded-sm border border-line bg-surface px-2.5 py-2 text-small leading-6 text-ink">
                  {lastQuestion}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setQuestion(lastQuestion);
                      void submit(undefined, lastQuestion);
                    }}
                    disabled={loading || !lastQuestion}
                    className={buttonClass("primary", "sm")}
                  >
                    <Icon name="refresh" size={12} />
                    重试
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuestion(lastQuestion);
                      setTimedOut(false);
                      document.getElementById("ask-input")?.focus();
                    }}
                    className={buttonClass("secondary", "sm")}
                  >
                    修改问题
                  </button>
                </div>
              </div>
            ) : null}

            {error && !timedOut ? (
              <div className="mt-5 rounded-md border border-cinnabar/30 bg-cinnabar/5 px-4 py-3">
                <p className="text-caption font-semibold text-cinnabar">{errorTitle(error)}</p>
                <p className="mt-1 text-micro leading-5 text-cinnabar/90">
                  {errorDetail(error)}
                </p>
                {lastQuestion ? (
                  <button
                    type="button"
                    onClick={() => {
                      setQuestion(lastQuestion);
                      document.getElementById("ask-input")?.focus();
                    }}
                    className="mt-2 inline-flex h-7 items-center gap-1 rounded-sm border border-cinnabar/30 bg-surface px-2 text-micro text-cinnabar"
                  >
                    <Icon name="refresh" size={11} />
                    重新编辑问题
                  </button>
                ) : null}
              </div>
            ) : null}

            <div ref={endRef} />
          </div>
        </div>

        <form onSubmit={submit} className="shrink-0 border-t border-line bg-surface px-3 py-3">
          <div className="mx-auto w-full max-w-[820px]">
            <div className="rounded-lg border border-line bg-paper/50 px-2.5 py-2 transition-colors focus-within:border-signal/45">
              <textarea
                id="ask-input"
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void submit();
                  }
                }}
                rows={2}
                maxLength={2000}
                placeholder="问一个关于资料的问题，例如：第 2 页的关键结论是什么？"
                className="w-full resize-none border-0 bg-transparent px-1 py-0.5 text-small leading-6 text-ink outline-none placeholder:text-faint"
              />
              <div className="mt-1 flex items-center gap-2">
                <select
                  value={scopeId}
                  onChange={(event) => setScopeId(event.target.value)}
                  aria-label="资料范围"
                  className="focus-ring h-7 max-w-[170px] rounded-sm border border-line bg-surface px-1.5 text-micro text-ink sm:hidden"
                >
                  <option value="">整个工作区</option>
                  {sources.map((source) => (
                    <option key={source.id} value={source.id}>
                      {source.title}
                    </option>
                  ))}
                </select>
                <span className="hidden truncate text-micro text-faint sm:inline">
                  Enter 发送 | Shift+Enter 换行 | 最多 120 秒
                </span>
                {loading ? (
                  <button
                    type="button"
                    onClick={() => cancel("user")}
                    className="ml-auto inline-flex h-8 items-center rounded-sm border border-line bg-surface px-2.5 text-micro text-muted hover:text-ink"
                  >
                    取消
                  </button>
                ) : null}
                <button
                  type="submit"
                  disabled={loading || !question.trim()}
                  className={buttonClass(
                    "primary",
                    "md",
                    cn("ml-auto", loading && "pointer-events-none"),
                  )}
                >
                  <Icon name="send" size={14} />
                  {loading ? "检索中" : "提问"}
                </button>
              </div>
            </div>
            <p className="mt-1.5 flex items-center gap-2 text-micro text-faint">
              <span className="mono">{question.length}/2000</span>
              <span className="h-1 w-1 rounded-full bg-line-strong" />
              <span>回答是否为演示模式会逐条标注</span>
              {notebookCollect.notice ? (
                <span className="ml-auto text-signal">{notebookCollect.notice}</span>
              ) : notebookCollect.error ? (
                <span className="ml-auto text-cinnabar">{notebookCollect.error}</span>
              ) : null}
            </p>
          </div>
        </form>
      </main>

      {historyOpen ? (
        <div className="fixed inset-0 z-40 md:hidden">
          <button
            type="button"
            aria-label="关闭历史对话"
            className="absolute inset-0 bg-ink/30"
            onClick={() => setHistoryOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 flex w-[86vw] max-w-xs flex-col border-r border-line bg-surface shadow-modal">
            <div className="flex h-11 items-center justify-between border-b border-line px-3">
              <span className="text-micro font-semibold text-ink">对话历史</span>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="flex h-7 w-7 items-center justify-center rounded-sm text-muted hover:bg-surface-hover"
                aria-label="关闭"
              >
                <Icon name="x" size={15} />
              </button>
            </div>
            <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-2">
              {renderThreadList()}
            </div>
            <div className="border-t border-line p-2">
              <button
                type="button"
                onClick={() => {
                  newConversation();
                  setHistoryOpen(false);
                }}
                className="focus-ring inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-sm border border-dashed border-line text-micro text-muted hover:border-signal/40 hover:text-signal"
              >
                <Icon name="plus" size={12} />
                新对话
              </button>
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
}

function AssistantMessage({
  workspaceId,
  content,
  mode,
  model,
  createdAt,
  latency,
  demoNotice,
  persisted,
  citations,
  copied,
  onCopy,
  canCollect,
  collectBusy,
  onCollect,
}: {
  workspaceId: string;
  content: string;
  mode: Mode;
  model: string | null;
  createdAt: string;
  latency?: number;
  demoNotice?: string | null;
  persisted?: boolean;
  citations: DisplayCitation[];
  copied: boolean;
  onCopy: () => void;
  canCollect: boolean;
  collectBusy: boolean;
  onCollect: () => void;
}) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-iris/10 text-micro font-semibold text-iris">
        AI
      </span>
      <div className="min-w-0 flex-1">
        <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
          <span className="text-micro font-semibold text-ink">助手</span>
          <Badge tone={MODE_META[mode].tone} dot>
            {MODE_META[mode].label}
          </Badge>
          {mode === "model" && model ? (
            <span className="truncate text-micro text-faint">{model}</span>
          ) : null}
          <span className="mono text-micro text-faint">{formatTime(createdAt)}</span>
          {latency != null ? (
            <span className="mono text-micro text-faint">{latency} ms</span>
          ) : null}
        </div>

        {mode === "demo" ? (
          <div className="mb-2 rounded-sm border border-amber/35 bg-amber/10 px-2.5 py-2">
            <p className="text-small font-semibold text-amber">演示数据，未调用真实模型</p>
            <p className="mt-0.5 text-caption text-amber/90">
              {demoNotice ?? "回答文本由检索到的原文片段拼装，不代表模型生成。"}
              下方引用仍是数据库里的真实检索结果。
            </p>
          </div>
        ) : null}

        <div className="rounded-lg rounded-tl-sm border border-line bg-surface px-3.5 py-3">
          <Markdown text={content} />
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={onCopy}
            className="focus-ring inline-flex h-6 items-center gap-1 rounded-sm px-1.5 text-micro text-faint hover:bg-surface-hover hover:text-ink"
          >
            <Icon name={copied ? "check" : "copy"} size={11} />
            {copied ? "已复制" : "复制"}
          </button>
          <button
            type="button"
            onClick={onCollect}
            disabled={!canCollect || collectBusy}
            title={canCollect ? "把这条回答存进笔记本" : "该回答没有落库，无法存入笔记"}
            className="focus-ring inline-flex h-6 items-center gap-1 rounded-sm px-1.5 text-micro text-faint hover:bg-surface-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Icon name="bookmark" size={11} />
            存入笔记
          </button>
          {persisted === false ? (
            <span className="text-micro text-amber">历史未落库</span>
          ) : null}
          {citations.length > 0 ? (
            <span className="mono ml-auto text-micro text-faint">
              引用 {citations.length} 条
            </span>
          ) : null}
        </div>

        {citations.length > 0 ? (
          <div className="mt-2 space-y-2">
            <p className="text-caption text-faint">
              引用证据 | 真实检索结果
            </p>
            {citations.map((citation) => (
              <div
                key={`${citation.rank}-${citation.title}-${citation.page ?? "x"}`}
                className="rounded-md border border-line bg-surface-subtle px-3 py-2.5"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mono rounded-xs bg-ink px-1.5 py-0.5 text-micro text-paper">
                    [{citation.rank}]
                  </span>
                  <span className="min-w-0 flex-1 truncate text-micro font-medium text-ink">
                    {citation.title}
                  </span>
                  {citation.page ? (
                    <span className="mono rounded-full border border-sage/40 bg-sage/5 px-1.5 py-0.5 text-micro text-sage">
                      第 {citation.page} 页
                    </span>
                  ) : (
                    <span className="text-micro text-faint">历史引用</span>
                  )}
                </div>
                <blockquote className="mt-1.5 line-clamp-4 border-l-2 border-sage/50 bg-surface-subtle px-2.5 py-1.5 text-small leading-6 text-muted">
                  {citation.quote || "该引用没有可展示的原文片段。"}
                </blockquote>
                <div className="mt-1.5">
                  <Link
                    href={citationHref(workspaceId, citation)}
                    data-citation-page={citation.page ?? undefined}
                    className="focus-ring inline-flex h-6 items-center gap-1 rounded-sm border border-line bg-surface px-1.5 text-micro text-muted hover:border-signal/40 hover:text-signal"
                  >
                    <Icon name="presentation" size={11} />
                    {citation.page && citation.sourceId
                      ? `在阅读器定位第 ${citation.page} 页`
                      : "在阅读器中查看来源"}
                  </Link>
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
