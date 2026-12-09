"use client";

import { useEffect, useState } from "react";

import { Icon } from "@/components/icons";
import type { SourceSpan } from "@/lib/contracts";

const KIND_LABEL: Record<string, string> = {
  text: "正文",
  figure: "图",
  table: "表",
  equation: "公式",
  page: "页面",
};

export function EvidencePanel({
  span,
  onClose,
}: {
  span: SourceSpan | null;
  onClose: () => void;
}) {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [span?.id]);

  if (!span) return null;
  const page = span.locator?.page;
  const quote = span.quote ?? "";
  const bbox = Array.isArray(span.locator?.bbox) ? span.locator.bbox : null;
  const sourceHref = `/api/backend/api/v1/sources/${span.source_id}/download${page ? `#page=${page}` : ""}`;
  const imageSrc = `/api/backend/api/v1/source-spans/${span.id}/image?dpi=150&crop=true`;

  return (
    <div className="fixed inset-0 z-[70] flex justify-end">
      <button
        type="button"
        aria-label="关闭原文证据"
        className="absolute inset-0 bg-ink/30 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <aside className="relative flex h-full w-full max-w-md flex-col border-l border-line bg-surface shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-signal/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-signal">
                原文证据
              </span>
              <span className="rounded-full border border-line px-2 py-0.5 text-[10px] text-muted">
                {KIND_LABEL[span.kind] ?? span.kind}
              </span>
              {page ? (
                <span className="mono rounded-full border border-line px-2 py-0.5 text-[10px] text-muted">
                  p.{String(page)}
                </span>
              ) : null}
            </div>
            <h2 className="mt-2 font-display text-lg font-semibold text-ink">
              跳回原始资料
            </h2>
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

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          <blockquote className="rounded-sm border-l-2 border-signal bg-signal/[0.05] px-3 py-2.5 text-[13px] leading-6 text-ink/85">
            {quote || "该锚点没有可展示的文本引用。"}
          </blockquote>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-faint">
            <span className="inline-flex items-center gap-1">
              <Icon name="shield" size={12} />
              置信度{" "}
              <span className="mono text-muted">
                {span.confidence != null ? span.confidence.toFixed(2) : "—"}
              </span>
            </span>
            {bbox ? (
              <span className="mono">
                bbox [{bbox.map((value) => Number(value).toFixed(0)).join(", ")}]
              </span>
            ) : null}
          </div>

          <div className="overflow-hidden rounded-md border border-line bg-paper">
            {imageFailed ? (
              <div className="px-4 py-8 text-center text-[12px] text-muted">
                当前环境无法渲染 PDF 页面图像，可打开原始 PDF 查看第 {String(page ?? "—")} 页。
              </div>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={imageSrc}
                alt={`原文第 ${String(page ?? "—")} 页证据`}
                className="max-h-[52vh] w-full object-contain"
                onError={() => setImageFailed(true)}
              />
            )}
          </div>

          <p className="text-[11px] leading-5 text-faint">
            这里展示的是已解析 source_span 对应的真实原文裁剪图，不经过模型改写。
          </p>
        </div>

        <footer className="border-t border-line px-4 py-3">
          <a
            href={sourceHref}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-sm bg-ink px-4 text-[13px] font-medium text-paper transition hover:bg-ink/90"
          >
            <Icon name="external" size={14} />
            打开原始 PDF{page ? `（第 ${String(page)} 页）` : ""}
          </a>
        </footer>
      </aside>
    </div>
  );
}
