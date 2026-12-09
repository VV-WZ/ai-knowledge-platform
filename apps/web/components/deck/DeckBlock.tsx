"use client";

import { Icon } from "@/components/icons";
import type { PageBlock, SourceSpan } from "@/lib/contracts";

type Props = {
  block: PageBlock;
  onSource: (span: SourceSpan) => void;
  onZoom: (block: PageBlock) => void;
};

const TYPE_LABEL: Record<string, string> = {
  text: "正文",
  heading: "标题",
  equation: "公式",
  image: "图",
  chart: "图表",
  table: "表",
  diagram: "结构图",
  video: "视频",
  quote: "引用",
  callout: "提示",
};

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function SourceChip({
  span,
  onSource,
}: {
  span: SourceSpan | null | undefined;
  onSource: (span: SourceSpan) => void;
}) {
  if (!span) return null;
  const page = span.locator?.page;
  return (
    <button
      type="button"
      onClick={() => onSource(span)}
      className="inline-flex h-7 items-center gap-1 rounded-full border border-line bg-paper/80 px-2.5 text-[11px] font-medium text-muted transition hover:border-signal/40 hover:text-signal"
      title="跳回原始资料对应位置"
    >
      <Icon name="shield" size={12} />
      原文{page ? ` p.${page}` : ""}
    </button>
  );
}

export function DeckBlock({ block, onSource, onZoom }: Props) {
  const content = block.content ?? {};
  const caption = asText(content.caption);
  const label = asText(content.label);
  const page = content.page;

  if (block.type === "heading") {
    return (
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-balance font-display text-[clamp(22px,3vw,38px)] font-semibold leading-tight text-ink">
          {asText(content.markdown)}
        </h2>
        <SourceChip span={block.source_span} onSource={onSource} />
      </div>
    );
  }

  if (block.type === "text") {
    return (
      <div className="group relative rounded-md px-1 py-0.5">
        <p className="whitespace-pre-wrap text-pretty text-[clamp(14px,1.35vw,16px)] leading-7 text-ink/90">
          {asText(content.markdown)}
        </p>
        <div className="mt-1.5 flex items-center gap-2 opacity-80 transition group-hover:opacity-100">
          <span className="text-[10px] uppercase tracking-[0.14em] text-faint">
            {TYPE_LABEL.text}
          </span>
          <SourceChip span={block.source_span} onSource={onSource} />
        </div>
      </div>
    );
  }

  if (block.type === "quote") {
    return (
      <div className="flex items-start gap-3 rounded-md border border-line/80 bg-paper/60 px-3 py-2.5">
        <span className="mono mt-0.5 flex h-6 min-w-6 items-center justify-center rounded-sm bg-ink px-1 text-[11px] text-paper">
          {asText(content.index) || "·"}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-pretty text-[13px] leading-6 text-ink/85">
            {asText(content.text) || asText(content.markdown)}
          </p>
          <div className="mt-1 flex items-center gap-2">
            <span className="text-[10px] uppercase tracking-[0.14em] text-faint">引用</span>
            <SourceChip span={block.source_span} onSource={onSource} />
          </div>
        </div>
      </div>
    );
  }

  if (block.type === "equation") {
    return (
      <div className="rounded-md border border-iris/25 bg-iris/[0.04] p-3">
        <button
          type="button"
          onClick={() => onZoom(block)}
          className="group flex w-full items-center gap-3 rounded-sm px-2 py-3 text-left transition hover:bg-iris/[0.06]"
          title="放大公式"
        >
          <span className="mono flex-1 break-words text-center text-[clamp(15px,2vw,22px)] leading-relaxed text-ink">
            {asText(content.text)}
          </span>
          <Icon
            name="zoom-in"
            size={18}
            className="shrink-0 text-iris opacity-60 group-hover:opacity-100"
          />
        </button>
        <div className="flex flex-wrap items-center gap-2 border-t border-iris/15 px-2 pt-2">
          <span className="text-[10px] uppercase tracking-[0.14em] text-faint">公式</span>
          <SourceChip span={block.source_span} onSource={onSource} />
        </div>
      </div>
    );
  }

  if (block.type === "image" || block.type === "table" || block.type === "chart") {
    const isTable = block.type === "table";
    return (
      <figure className="overflow-hidden rounded-md border border-line bg-paper/50">
        <button
          type="button"
          onClick={() => onZoom(block)}
          className="group relative flex w-full flex-col items-center justify-center gap-2 bg-surface-hover/60 px-4 py-8 text-center transition hover:bg-surface-hover"
          title="点击放大查看原文图像"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-full border border-line bg-surface text-muted group-hover:text-signal">
            <Icon name={isTable ? "grid" : "zoom-in"} size={18} />
          </span>
          <span className="text-[13px] font-medium text-ink">
            {label || (isTable ? "表格" : "插图")}
          </span>
          <span className="max-w-xl text-pretty text-[12px] leading-5 text-muted">
            {caption || "点击放大并查看原文图像"}
          </span>
          {page ? (
            <span className="mono text-[10px] uppercase tracking-[0.12em] text-faint">
              source p.{String(page)}
            </span>
          ) : null}
        </button>
        <figcaption className="flex items-center justify-between gap-2 border-t border-line px-3 py-2">
          <span className="text-[10px] uppercase tracking-[0.14em] text-faint">
            {TYPE_LABEL[block.type] ?? block.type}
          </span>
          <SourceChip span={block.source_span} onSource={onSource} />
        </figcaption>
      </figure>
    );
  }

  return (
    <div className="rounded-md border border-line bg-surface-hover/50 px-3 py-2.5">
      <p className="text-[13px] leading-6 text-ink/85">
        {asText(content.markdown) || caption || "该内容块暂无可展示文本"}
      </p>
      <div className="mt-1 flex items-center gap-2">
        <span className="text-[10px] uppercase tracking-[0.14em] text-faint">
          {TYPE_LABEL[block.type] ?? block.type}
        </span>
        <SourceChip span={block.source_span} onSource={onSource} />
      </div>
    </div>
  );
}
