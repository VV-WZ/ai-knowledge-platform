"use client";

import { FormEvent, useEffect, useState } from "react";

import { Icon } from "@/components/icons";
import { clientApi } from "@/lib/client-api";
import type { PageComment, PageDetail } from "@/lib/contracts";

export function CommentsPanel({
  page,
  currentUserId,
  onClose,
  onCountChange,
}: {
  page: PageDetail;
  currentUserId: string | null;
  onClose: () => void;
  onCountChange?: (count: number) => void;
}) {
  const [comments, setComments] = useState<PageComment[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    clientApi<PageComment[]>(`/api/v1/pages/${page.id}/comments`).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setComments(result.data);
        onCountChange?.(result.data.length);
        setError(null);
      } else {
        setError(result.error);
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [page.id]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || submitting) return;
    setSubmitting(true);
    const result = await clientApi<PageComment>(`/api/v1/pages/${page.id}/comments`, {
      method: "POST",
      body: JSON.stringify({ content }),
    });
    if (result.ok) {
      const next = [...comments, result.data];
      setComments(next);
      onCountChange?.(next.length);
      setDraft("");
      setError(null);
    } else {
      setError(result.error);
    }
    setSubmitting(false);
  }

  async function remove(comment: PageComment) {
    const result = await clientApi<null>(`/api/v1/comments/${comment.id}`, { method: "DELETE" });
    if (result.ok) {
      const next = comments.filter((item) => item.id !== comment.id);
      setComments(next);
      onCountChange?.(next.length);
    } else {
      setError(result.error);
    }
  }

  async function resolve(comment: PageComment) {
    const next = comment.status === "resolved" ? "open" : "resolved";
    const result = await clientApi<PageComment>(`/api/v1/comments/${comment.id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: next }),
    });
    if (result.ok) {
      setComments((items) => items.map((item) => (item.id === comment.id ? result.data : item)));
    } else {
      setError(result.error);
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex justify-end">
      <button
        type="button"
        aria-label="关闭批注"
        className="absolute inset-0 bg-ink/30 "
        onClick={onClose}
      />
      <aside className="relative flex h-full w-full max-w-sm flex-col border-l border-line bg-surface shadow-modal">
        <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            <p className="text-micro text-faint">页面批注</p>
            <h2 className="mt-1 font-display text-h3 font-semibold text-ink">
              {page.title}
            </h2>
            <p className="mt-1 text-micro text-muted">
              {comments.length} 条批注 | 第 {page.order_index + 1} 页
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-sm border border-line text-muted hover:bg-surface-hover"
            aria-label="关闭"
          >
            <Icon name="x" size={16} />
          </button>
        </header>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
          {loading ? (
            <p className="text-caption text-muted">正在加载批注…</p>
          ) : comments.length === 0 ? (
            <div className="rounded-md border border-dashed border-line px-4 py-8 text-center">
              <Icon name="message" size={22} className="mx-auto text-faint" />
              <p className="mt-2 text-caption text-muted">还没有批注，写下第一条阅读记录。</p>
            </div>
          ) : (
            comments.map((comment) => {
              const mine = comment.user_id === currentUserId;
              return (
                <article
                  key={comment.id}
                  className={`rounded-md border px-3 py-2.5 ${
                    comment.status === "resolved"
                      ? "border-line/60 bg-surface-hover/30 opacity-70"
                      : "border-line bg-paper/50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-micro font-medium text-ink">
                      {comment.author_name}
                      {mine ? "（我）" : ""}
                    </span>
                    <time className="text-micro text-faint">
                      {new Date(comment.created_at).toLocaleString("zh-CN", {
                        month: "2-digit",
                        day: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-small leading-6 text-ink/85">
                    {comment.content}
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    {comment.status === "resolved" ? (
                      <span className="rounded-full bg-sage/15 px-2 py-0.5 text-micro text-sage">
                        已解决
                      </span>
                    ) : null}
                    {mine ? (
                      <>
                        <button
                          type="button"
                          onClick={() => resolve(comment)}
                          className="text-micro text-muted hover:text-signal"
                        >
                          {comment.status === "resolved" ? "重新打开" : "标记解决"}
                        </button>
                        <button
                          type="button"
                          onClick={() => remove(comment)}
                          className="ml-auto inline-flex items-center gap-1 text-micro text-faint hover:text-cinnabar"
                        >
                          <Icon name="trash" size={11} />
                          删除
                        </button>
                      </>
                    ) : null}
                  </div>
                </article>
              );
            })
          )}
          {error ? <p className="text-micro text-cinnabar">{error}</p> : null}
        </div>

        <form onSubmit={submit} className="border-t border-line px-4 py-3">
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            rows={3}
            placeholder="添加批注，例如：这里与第 3 页的公式对应…"
            className="w-full resize-none rounded-sm border border-line bg-surface px-3 py-2 text-small leading-6 text-ink outline-none placeholder:text-faint focus:border-signal/50 focus:ring-2 focus:ring-signal/15"
          />
          <div className="mt-2 flex items-center justify-between">
            <span className="text-micro text-faint">批注保存在当前工作区</span>
            <button
              type="submit"
              disabled={!draft.trim() || submitting}
              className="inline-flex h-8 items-center gap-1.5 rounded-sm bg-signal px-3 text-caption font-medium text-white transition hover:bg-signal/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Icon name="plus" size={13} />
              添加批注
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}
