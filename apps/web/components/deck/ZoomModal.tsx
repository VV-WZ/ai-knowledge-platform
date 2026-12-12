"use client";

import { Icon } from "@/components/icons";
import type { PageBlock } from "@/lib/contracts";

const TITLE: Record<string, string> = {
  image: "图上放大",
  table: "表格放大",
  chart: "图表放大",
  equation: "公式放大",
};

export function ZoomModal({
  block,
  onClose,
  onEvidence,
}: {
  block: PageBlock;
  onClose: () => void;
  onEvidence: () => void;
}) {
  const span = block.source_span;
  const caption =
    (typeof block.content?.caption === "string" && block.content.caption) ||
    (typeof block.content?.text === "string" && block.content.text) ||
    "";
  const label =
    typeof block.content?.label === "string" && block.content.label
      ? block.content.label
      : "";

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/70 p-3 backdrop-blur-sm md:p-8">
      <button type="button" aria-label="关闭放大" className="absolute inset-0" onClick={onClose} />
      <div className="relative flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-white/15 bg-surface shadow-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="rounded-full bg-ink px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-paper">
              {TITLE[block.type] ?? "放大"}
            </span>
            <span className="truncate text-[12px] text-muted">{label || caption}</span>
          </div>
          <div className="flex items-center gap-1.5">
            {span ? (
              <button
                type="button"
                onClick={onEvidence}
                className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-line px-2.5 text-[11px] text-muted hover:bg-surface-hover"
              >
                <Icon name="shield" size={12} />
                原文证据
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-sm border border-line text-muted hover:bg-surface-hover"
              aria-label="关闭"
            >
              <Icon name="x" size={16} />
            </button>
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-auto bg-paper p-3 md:p-6">
          {block.type === "equation" ? (
            <p className="mono mx-auto max-w-4xl whitespace-pre-wrap text-center text-[clamp(18px,2.4vw,30px)] leading-relaxed text-ink">
              {caption}
            </p>
          ) : null}
          {block.type !== "equation" ? (
            <p className="mx-auto max-w-3xl whitespace-pre-wrap text-center text-[clamp(14px,1.6vw,20px)] leading-relaxed text-ink">
              {caption || label || "该内容块没有可放大的文本内容。"}
            </p>
          ) : null}
          <p className="mt-4 text-center text-[11px] leading-5 text-faint">
            {span
              ? "页图裁剪预览当前未提供；需要核对版式时可点「原文证据」打开原始 PDF 对应页。"
              : "该内容块没有关联原文位置。"}
          </p>
        </div>
      </div>
    </div>
  );
}
