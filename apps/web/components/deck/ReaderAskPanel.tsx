"use client";

import { useCallback, useRef, useState } from "react";
import type { FormEvent } from "react";

import { Icon } from "@/components/icons";
import { Markdown } from "@/components/ui/Markdown";
import { cn } from "@/lib/cn";
import { clientApi } from "@/lib/client-api";

type Citation = {
  rank: number;
  source_id: string;
  source_title: string;
  source_span_id: string;
  page: number | null;
  section: string | null;
  location: string;
  quote: string;
  score: number;
  keyword_hits: number;
};

type Answer = {
  mode: "demo" | "model" | "no_context";
  answer: string;
  citations: Citation[];
  answer_is_demo: boolean;
  demo_notice: string | null;
  empty: boolean;
  model: string | null;
  latency_ms: number;
  thread_id?: string | null;
  message_id?: string | null;
  persisted?: boolean;
};

type Turn = {
  id: string;
  question: string;
  answer: Answer | null;
  error: string | null;
  pending: boolean;
  createdAt: string;
};

const MODE_LABEL: Record<Answer["mode"], string> = {
  model: "真实模型回答",
  demo: "演示模式",
  no_context: "未检索到资料",
};

const MODE_TONE: Record<Answer["mode"], string> = {
  model: "border-sage/40 bg-sage/10 text-sage",
  demo: "border-amber/40 bg-amber/10 text-amber",
  no_context: "border-line bg-surface-hover text-muted",
};

const SUGGESTIONS = [
  "这一页的核心结论是什么？",
  "作者用什么证据支撑这个结论？",
  "把这一页和方法部分联系起来解释",
];

export function ReaderAskPanel({
  workspaceId,
  sourceId,
  sourceTitle,
  currentPage,
  onJumpToPage,
}: {
  workspaceId: string;
  sourceId: string | null;
  sourceTitle: string | null;
  currentPage: number | null;
  onJumpToPage: (page: number) => void;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  const scrollToBottom = useCallback(() => {
    window.setTimeout(() => {
      const node = scrollerRef.current;
      if (node) node.scrollTop = node.scrollHeight;
    }, 40);
  }, []);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || loading) return;
    const turnId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const turn: Turn = {
      id: turnId,
      question: trimmed,
      answer: null,
      error: null,
      pending: true,
      createdAt: new Date().toISOString(),
    };
    setTurns((items) => [...items, turn]);
    setQuestion("");
    setLoading(true);
    scrollToBottom();

    const controller = new AbortController();
    abortRef.current = controller;
    const body: Record<string, unknown> = { question: trimmed, limit: 6 };
    if (sourceId) body.scope = { source_ids: [sourceId] };
    if (threadId) body.thread_id = threadId;

    const response = await clientApi<Answer>(
      `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/qa`,
      {
        method: "POST",
        body: JSON.stringify(body),
        signal: controller.signal,
      },
    );
    abortRef.current = null;
    setLoading(false);
    const nextThreadId = response.ok ? response.data.thread_id ?? null : null;
    if (nextThreadId) setThreadId(nextThreadId);
    setTurns((items) =>
      items.map((item) => {
        if (item.id !== turnId) return item;
        if (response.ok) {
          return { ...item, pending: false, answer: response.data };
        }
        return {
          ...item,
          pending: false,
          error:
            response.status === 0
              ? "请求已取消或网络中断，未产生回答。"
              : response.error,
        };
      }),
    );
    scrollToBottom();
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

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <header className="flex items-center justify-between gap-2 border-b border-line px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-sm bg-iris/10 text-iris">
            <Icon name="sparkles" size={13} />
          </span>
          <div className="min-w-0">
            <p className="text-[12px] font-semibold text-ink">AI 问答</p>
            <p className="truncate text-[10px] text-faint">
              {sourceId ? `范围：${sourceTitle ?? "当前资料"}` : "范围：整个工作区"}
              {currentPage ? ` · 读到 p.${currentPage}` : ""}
            </p>
          </div>
        </div>
        {turns.length > 0 ? (
          <button
            type="button"
            onClick={() => {
              setTurns([]);
              setThreadId(null);
            }}
            className="focus-ring rounded-sm px-1.5 py-1 text-[11px] text-faint hover:bg-surface-hover hover:text-ink"
          >
            新对话
          </button>
        ) : null}
      </header>

      <div ref={scrollerRef} className="scroll-thin min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-3">
        {turns.length === 0 ? (
          <div className="space-y-3">
            <div className="rounded-md border border-dashed border-line bg-paper/60 px-3 py-3">
              <p className="text-[12px] font-medium text-ink">边读边问，回答带原文页码</p>
              <p className="mt-1 text-[11px] leading-5 text-muted">
                回答是否来自真实模型会明确标注；引用始终来自已解析原文，点击页码跳回中间原文。
              </p>
            </div>
            <div className="space-y-1.5">
              {SUGGESTIONS.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => {
                    setQuestion(item);
                    window.setTimeout(() => {
                      const input = document.getElementById(
                        "reader-ask-input",
                      ) as HTMLTextAreaElement | null;
                      input?.focus();
                    }, 20);
                  }}
                  className="block w-full rounded-sm border border-line bg-surface px-2.5 py-1.5 text-left text-[11px] text-muted transition-colors hover:border-signal/30 hover:text-ink"
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {turns.map((turn) => (
          <div key={turn.id} className="space-y-2.5">
            <div className="flex justify-end">
              <div className="max-w-[92%] rounded-lg rounded-br-sm bg-ink px-3 py-2 text-[12px] leading-5 text-paper">
                {turn.question}
              </div>
            </div>

            {turn.pending ? (
              <div className="flex items-center gap-2 rounded-md border border-line bg-paper px-3 py-2 text-[11px] text-muted">
                <Icon name="clock" size={13} className="text-amber" />
                正在检索原文并组织回答…
              </div>
            ) : turn.error ? (
              <div className="rounded-md border border-cinnabar/30 bg-cinnabar/5 px-3 py-2 text-[11px] leading-5 text-cinnabar">
                {turn.error}
              </div>
            ) : turn.answer ? (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-iris/10 text-[9px] font-semibold text-iris">
                    AI
                  </span>
                  <span
                    className={cn(
                      "rounded-full border px-1.5 py-0.5 text-[9px] font-medium",
                      MODE_TONE[turn.answer.mode],
                    )}
                  >
                    {MODE_LABEL[turn.answer.mode]}
                  </span>
                  {turn.answer.mode === "model" && turn.answer.model ? (
                    <span className="truncate text-[9px] text-faint">{turn.answer.model}</span>
                  ) : null}
                  <span className="mono ml-auto text-[9px] text-faint">
                    {turn.answer.latency_ms} ms
                  </span>
                </div>

                {turn.answer.mode === "demo" ? (
                  <p className="rounded-sm border border-amber/30 bg-amber/10 px-2 py-1.5 text-[10px] leading-4 text-amber">
                    演示模式：回答由检索片段拼装，未调用模型；下方引用仍是真实原文。
                  </p>
                ) : null}

                <Markdown text={turn.answer.answer} className="text-[13px]" />

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void copyText(turn.id, `${turn.answer?.answer ?? ""}`)
                    }
                    className="focus-ring inline-flex h-6 items-center gap-1 rounded-sm px-1.5 text-[10px] text-faint hover:bg-surface-hover hover:text-ink"
                  >
                    <Icon name="copy" size={12} />
                    {copied === turn.id ? "已复制" : "复制"}
                  </button>
                  {turn.answer.persisted === false ? (
                    <span className="text-[9px] text-amber">历史未落库</span>
                  ) : null}
                </div>

                {turn.answer.citations.length > 0 ? (
                  <div className="space-y-1.5">
                    <p className="text-[10px] uppercase tracking-[0.12em] text-faint">
                      引用证据 · {turn.answer.citations.length}
                    </p>
                    {turn.answer.citations.map((citation) => (
                      <div
                        key={citation.source_span_id}
                        className="rounded-md border border-line bg-paper/70 px-2.5 py-2"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="mono rounded-xs bg-ink px-1 py-0.5 text-[9px] text-paper">
                            {citation.rank}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[10px] font-medium text-ink">
                            {citation.source_title}
                          </span>
                          {citation.page ? (
                            <button
                              type="button"
                              data-citation-page={citation.page ?? undefined}
                              onClick={() => onJumpToPage(citation.page as number)}
                              className="focus-ring inline-flex shrink-0 items-center gap-1 rounded-full border border-signal/30 bg-signal/5 px-1.5 py-0.5 text-[9px] font-medium text-signal hover:bg-signal/10"
                            >
                              <Icon name="arrow-right" size={10} />
                              p.{citation.page}
                            </button>
                          ) : (
                            <span className="text-[9px] text-faint">{citation.location}</span>
                          )}
                        </div>
                        <p className="mt-1 line-clamp-4 text-[10px] leading-4 text-muted">
                          {citation.quote}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ))}
      </div>

      <form onSubmit={submit} className="border-t border-line bg-surface px-3 py-2.5">
        <div className="rounded-md border border-line bg-paper/60 px-2 py-1.5 focus-within:border-signal/40">
          <textarea
            id="reader-ask-input"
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
            placeholder="就当前资料提问，Enter 发送，Shift+Enter 换行"
            className="w-full resize-none border-0 bg-transparent px-1 py-0.5 text-[12px] leading-5 text-ink outline-none placeholder:text-faint"
          />
          <div className="flex items-center justify-between gap-2 pl-1">
            <span className="text-[9px] text-faint">
              {sourceId ? "仅检索当前资料" : "整个工作区"} · 引用来自 source_spans
            </span>
            <button
              type="submit"
              disabled={loading || !question.trim()}
              className="focus-ring inline-flex h-7 items-center gap-1 rounded-sm bg-signal px-2.5 text-[11px] font-medium text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Icon name="send" size={12} />
              {loading ? "检索中" : "提问"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
