"use client";

import { useEffect, useState } from "react";

import { Icon } from "@/components/icons";
import { clientApi } from "@/lib/client-api";
import type { PageDetail, PageRevision } from "@/lib/contracts";

export function RevisionsPanel({
  page,
  onClose,
  onRestored,
}: {
  page: PageDetail;
  onClose: () => void;
  onRestored: (page: PageDetail) => void;
}) {
  const [revisions, setRevisions] = useState<PageRevision[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    clientApi<{ items: PageRevision[] }>(`/api/v1/pages/${page.id}/revisions`).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setRevisions(result.data.items);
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

  async function restore(revision: PageRevision) {
    setBusy(revision.revision_no);
    const result = await clientApi<PageDetail>(`/api/v1/pages/${page.id}/revert`, {
      method: "POST",
      body: JSON.stringify({ revision_no: revision.revision_no, version: page.version }),
    });
    if (result.ok) {
      onRestored(result.data);
      onClose();
    } else {
      setError(result.error);
    }
    setBusy(null);
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-ink/40 p-3 backdrop-blur-sm md:p-8">
      <button type="button" aria-label="关闭版本记录" className="absolute inset-0" onClick={onClose} />
      <div className="relative flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-lg border border-line bg-surface shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            <p className="text-[10px] uppercase tracking-[0.16em] text-faint">版本记录</p>
            <h2 className="mt-1 font-display text-lg font-semibold text-ink">
              {page.title}
            </h2>
            <p className="mt-1 text-[11px] text-muted">当前 v{page.version} · 最近 20 个版本</p>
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
        <div className="flex-1 space-y-2 overflow-y-auto px-4 py-4">
          {loading ? <p className="text-[12px] text-muted">正在加载版本…</p> : null}
          {error ? <p className="text-[12px] text-cinnabar">{error}</p> : null}
          {revisions.map((revision) => (
            <div
              key={revision.id}
              className="flex items-center gap-3 rounded-md border border-line bg-paper/50 px-3 py-2.5"
            >
              <span className="mono flex h-8 min-w-8 items-center justify-center rounded-sm bg-ink text-[11px] text-paper">
                v{revision.revision_no}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-medium text-ink">{revision.title}</p>
                <p className="text-[10px] text-faint">
                  {new Date(revision.created_at).toLocaleString("zh-CN")} ·{" "}
                  {revision.block_count} 块
                </p>
              </div>
              <button
                type="button"
                disabled={busy !== null || revision.revision_no === page.version}
                onClick={() => restore(revision)}
                className="inline-flex h-7 items-center gap-1 rounded-sm border border-line px-2 text-[10px] text-muted hover:border-signal/40 hover:text-signal disabled:cursor-not-allowed disabled:opacity-40"
              >
                {busy === revision.revision_no ? "恢复中…" : "恢复"}
              </button>
            </div>
          ))}
          {!loading && revisions.length === 0 ? (
            <p className="text-[12px] text-muted">还没有版本记录。</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
