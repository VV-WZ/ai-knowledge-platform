"use client";

import Link from "next/link";

import { Icon } from "@/components/icons";
import { cn } from "@/lib/cn";
import type { useNotebookCollect } from "@/components/notebook/useNotebookCollect";

type Props = {
  workspaceId: string;
  collect: ReturnType<typeof useNotebookCollect>;
  title?: string;
  hint?: string;
};

export function NotebookDock({
  workspaceId,
  collect,
  title = "智能笔记本",
  hint = "拖拽正文、公式、图表或导图节点到这里，自动识别类型并套用排版配方。",
}: Props) {
  const {
    notebooks,
    notebookId,
    setNotebookId,
    busy,
    creating,
    dragActive,
    notice,
    error,
    createNotebook,
    dropHandlers,
  } = collect;

  return (
    <section
      {...dropHandlers}
      className={cn(
        "rounded-md border bg-surface px-3 py-2.5 transition-all duration-120",
        dragActive
          ? "scale-[1.01] border-2 border-signal bg-signal/[0.14] shadow-[0_0_0_4px_rgb(var(--signal-rgb)/0.16)]"
          : "border-line",
      )}
    >
      <div className="flex items-start gap-2">
        <span
          className={cn(
            "flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border",
            dragActive
              ? "border-signal bg-signal text-white"
              : "border-line bg-paper text-muted",
          )}
        >
          <Icon name="notebook" size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5 whitespace-nowrap text-[12px] font-semibold text-ink">
            {title}
            {dragActive ? (
              <span className="rounded-full bg-signal px-1.5 py-0.5 text-[9px] font-medium text-white">
                松开收藏
              </span>
            ) : null}
          </p>
          <p className="mt-0.5 line-clamp-2 text-[10px] leading-4 text-faint">
            {dragActive ? "投放区已高亮：松开后写入当前笔记本末尾。" : hint}
          </p>
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        {notebooks.length > 0 ? (
          <select
            value={notebookId ?? ""}
            onChange={(event) => setNotebookId(event.target.value)}
            className="focus-ring h-7 min-w-0 flex-1 rounded-sm border border-line bg-surface px-1.5 text-[11px] text-ink"
            aria-label="选择笔记本"
          >
            {notebooks.map((notebook) => (
              <option key={notebook.id} value={notebook.id}>
                {notebook.title} · {notebook.entry_count}
              </option>
            ))}
          </select>
        ) : (
          <span className="flex-1 text-[10px] text-faint">
            {creating ? "正在创建笔记本…" : "尚未创建笔记本"}
          </span>
        )}
        <button
          type="button"
          disabled={busy || creating}
          onClick={() => void createNotebook()}
          className="focus-ring inline-flex h-7 items-center gap-1 rounded-sm border border-dashed border-line px-2 text-[10px] text-muted hover:border-signal/40 hover:text-signal disabled:opacity-50"
        >
          <Icon name="plus" size={11} />
          新建
        </button>
        {notebookId ? (
          <Link
            href={`/w/${workspaceId}/notes?notebook=${notebookId}`}
            className="focus-ring inline-flex h-7 items-center gap-1 rounded-sm bg-ink px-2 text-[10px] font-medium text-paper"
          >
            <Icon name="arrow-right" size={11} />
            打开
          </Link>
        ) : null}
      </div>
      {dragActive ? (
        <p className="mt-1.5 rounded-sm bg-signal px-2 py-1 text-center text-[10px] font-semibold text-white">
          松手即可收藏到当前笔记本，自动识别卡片类型
        </p>
      ) : null}
      {error ? <p className="mt-1.5 text-[10px] text-cinnabar">{error}</p> : null}
      {notice ? <p className="mt-1.5 text-[10px] text-signal">{notice}</p> : null}
    </section>
  );
}
