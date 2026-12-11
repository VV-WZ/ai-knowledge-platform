"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { DragEvent } from "react";
import katex from "katex";

import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { clientApi } from "@/lib/client-api";
import type {
  NoteBlock,
  Notebook,
  NotebookDetail,
  NotebookExport,
  NotebookSearch,
} from "@/lib/contracts";
import {
  BLOCK_LABELS,
  NOTE_BLOCK_MIME,
  NOTE_DRAG_MIME,
  RECIPE_OPTIONS,
  blockLabel,
  evidenceImageSrc,
  fileDownload,
  sourceHref,
  type NotebookDragPayload,
} from "@/lib/notebook";

type Props = {
  workspaceId: string;
  initialNotebooks: Notebook[];
  initialNotebookId: string | null;
  initialDetail: NotebookDetail | null;
};

const EMPTY_DETAIL: NotebookDetail | null = null;

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function splitTags(value: string): string[] {
  return value
    .split(/[,，]/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 20);
}

function SourceChip({ block }: { block: NoteBlock }) {
  const source = block.source;
  if (source?.kind === "来源已删除") {
    return (
      <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-cinnabar/30 bg-cinnabar/5 px-2 py-0.5 text-[10px] font-medium text-cinnabar">
        <Icon name="shield" size={10} />
        来源已删除：{source.label}
      </span>
    );
  }
  const href = sourceHref(source);
  if (!source) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-line px-2 py-0.5 text-[10px] text-faint">
        <Icon name="shield" size={10} />
        无来源锚点
      </span>
    );
  }
  const chip = (
    <>
      <Icon name="shield" size={10} />
      {source.kind}：{source.label}
    </>
  );
  const className =
    "inline-flex max-w-full items-center gap-1 truncate rounded-full border border-line bg-paper/80 px-2 py-0.5 text-[10px] font-medium text-muted transition hover:border-signal/40 hover:text-signal";
  if (!href) {
    return <span className={className}>{chip}</span>;
  }
  return (
    <a href={href} className={className} title="回到原工作区对应位置">
      {chip}
      <Icon name="arrow-up-right" size={9} />
    </a>
  );
}

function InlineField({
  label,
  value,
  placeholder,
  multiline = false,
  rows = 3,
  onSave,
}: {
  label: string;
  value: string;
  placeholder?: string;
  multiline?: boolean;
  rows?: number;
  onSave: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft !== value) onSave(draft);
  };
  const className =
    "focus-ring w-full rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[12px] leading-5 text-ink";
  return (
    <label className="block space-y-1">
      <span className="text-[9px] uppercase tracking-[0.14em] text-faint">{label}</span>
      {multiline ? (
        <textarea
          value={draft}
          rows={rows}
          placeholder={placeholder}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          className={className}
        />
      ) : (
        <input
          value={draft}
          placeholder={placeholder}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          className={className}
        />
      )}
    </label>
  );
}

function FormulaCard({ block }: { block: NoteBlock }) {
  const latex = asString(block.content?.latex) || asString(block.content?.text);
  const rendered = useMemo(() => {
    if (!latex) return "";
    try {
      return katex.renderToString(latex, {
        throwOnError: false,
        displayMode: true,
        strict: false,
      });
    } catch {
      return "";
    }
  }, [latex]);
  return (
    <div className="rounded-md border border-iris/30 bg-iris/[0.045] px-4 py-3">
      {rendered ? (
        <div
          className="overflow-x-auto text-center text-[15px] text-ink"
          dangerouslySetInnerHTML={{ __html: rendered }}
        />
      ) : (
        <p className="mono break-words text-center text-[14px] leading-7 text-ink">
          {latex || "（公式内容为空）"}
        </p>
      )}
      {!rendered && latex ? (
        <p className="mt-2 text-center text-[10px] text-amber">
          LaTeX 解析失败，已按原文文本展示。
        </p>
      ) : null}
    </div>
  );
}

function ChartCard({ block }: { block: NoteBlock }) {
  const [imageFailed, setImageFailed] = useState(false);
  const imageSrc = evidenceImageSrc(block);
  const caption =
    asString(block.content?.caption) || asString(block.content?.label) || block.title;
  return (
    <figure className="overflow-hidden rounded-md border border-line bg-paper/40">
      {imageSrc && !imageFailed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imageSrc}
          alt={caption}
          className="max-h-[320px] w-full object-contain"
          loading="lazy"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <div className="space-y-1 px-4 py-8 text-center">
          <Icon name="layout" size={20} className="mx-auto text-faint" />
          <p className="text-[12px] text-muted">
            {imageSrc ? "原图渲染当前不可用，已保留图像锚点与说明。" : "该条目没有原文图像锚点。"}
          </p>
          {block.source_span_id ? (
            <p className="mono text-[9px] text-faint">
              锚点 {block.source_span_id} · p.{asString(block.content?.page_number) || "—"}
            </p>
          ) : null}
        </div>
      )}
      <figcaption className="space-y-1 border-t border-line px-3 py-2">
        <p className="text-[12px] font-medium text-ink">{caption}</p>
        {asString(block.content?.data_note) ? (
          <p className="text-[11px] leading-5 text-muted">
            数据说明：{asString(block.content?.data_note)}
          </p>
        ) : null}
      </figcaption>
    </figure>
  );
}

function QaCard({ block }: { block: NoteBlock }) {
  return (
    <div className="space-y-2">
      <div className="rounded-sm border border-iris/25 bg-iris/[0.05] px-3 py-2">
        <p className="text-[9px] uppercase tracking-[0.14em] text-iris">Q</p>
        <p className="mt-0.5 whitespace-pre-wrap text-[13px] leading-6 text-iris">
          {asString(block.content?.question) || "（问题为空）"}
        </p>
      </div>
      <div className="rounded-sm border border-line bg-surface px-3 py-2">
        <p className="text-[9px] uppercase tracking-[0.14em] text-faint">A</p>
        <p className="mt-0.5 whitespace-pre-wrap text-[13px] leading-6 text-ink">
          {asString(block.content?.answer) || asString(block.content?.markdown) || "（回答为空）"}
        </p>
      </div>
    </div>
  );
}

function CitationCard({ block }: { block: NoteBlock }) {
  const url = asString(block.content?.url) || asString(block.content?.link);
  return (
    <div className="space-y-1.5">
      <p className="text-[13px] font-semibold leading-6 text-ink">
        {asString(block.content?.title) || block.title}
      </p>
      <p className="text-[11px] text-muted">
        {[asString(block.content?.authors) || asString(block.content?.author), asString(block.content?.source)]
          .filter(Boolean)
          .join(" · ") || "作者/出处未填写"}
      </p>
      {asString(block.content?.excerpt) ? (
        <blockquote className="border-l-2 border-line pl-2 text-[11px] leading-5 text-ink/80">
          {asString(block.content?.excerpt)}
        </blockquote>
      ) : null}
      {url ? (
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-[11px] text-signal hover:underline"
        >
          <Icon name="external" size={11} />
          打开链接
        </a>
      ) : null}
      {asString(block.content?.stance) ? (
        <Badge tone="amber">立场：{asString(block.content?.stance)}</Badge>
      ) : null}
    </div>
  );
}

function NodeCard({ block }: { block: NoteBlock }) {
  const relations = Array.isArray(block.content?.relations)
    ? (block.content.relations as Record<string, unknown>[])
    : [];
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone="iris">{asString(block.content?.node_type_label) || "节点"}</Badge>
        {asString(block.content?.map_title) ? (
          <Badge tone="muted">{asString(block.content?.map_title)}</Badge>
        ) : null}
      </div>
      <p className="text-[15px] font-semibold leading-6 text-ink">
        {asString(block.content?.title) || block.title}
      </p>
      {asString(block.content?.markdown) ? (
        <p className="whitespace-pre-wrap text-[12px] leading-6 text-ink/85">
          {asString(block.content?.markdown)}
        </p>
      ) : null}
      {relations.length > 0 ? (
        <ul className="space-y-1 border-t border-line pt-2">
          {relations.map((relation, index) => (
            <li key={index} className="flex items-center gap-1.5 text-[11px] text-muted">
              <span className="mono rounded-xs bg-surface-hover px-1 text-[9px]">
                {asString(relation.relation_type)}
              </span>
              <span>{relation.direction === "out" ? "→" : "←"}</span>
              <span className="truncate">{asString(relation.title)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function SimulationCard({ block }: { block: NoteBlock }) {
  return (
    <div className="space-y-2 text-[12px] leading-6 text-ink/85">
      {asString(block.content?.config) ? (
        <p>
          <span className="text-faint">配置：</span>
          {asString(block.content?.config)}
        </p>
      ) : null}
      {asString(block.content?.metrics) ? (
        <p>
          <span className="text-faint">关键指标：</span>
          {asString(block.content?.metrics)}
        </p>
      ) : null}
      {asString(block.content?.log_tail) ? (
        <pre className="max-h-40 overflow-auto rounded-sm bg-ink/90 p-2 text-[10px] leading-5 text-paper">
          {asString(block.content?.log_tail)}
        </pre>
      ) : null}
      {!asString(block.content?.config) &&
      !asString(block.content?.metrics) &&
      !asString(block.content?.log_tail) ? (
        <p className="text-faint">该实验条目没有配置或指标内容。</p>
      ) : null}
    </div>
  );
}

function BlockCard({
  block,
  dropTarget,
  onPatch,
  onDelete,
  onExternalDrop,
}: {
  block: NoteBlock;
  dropTarget: "before" | "after" | null;
  onPatch: (patch: Record<string, unknown>) => Promise<void>;
  onDelete: () => void;
  onExternalDrop: (payload: NotebookDragPayload, targetId: string) => void;
}) {
  const [tags, setTags] = useState((block.tags ?? []).join(", "));
  const [annotation, setAnnotation] = useState(asString(block.content?.annotation));
  useEffect(() => {
    setTags((block.tags ?? []).join(", "));
    setAnnotation(asString(block.content?.annotation));
  }, [block.id, block.updated_at, block.tags, block.content?.annotation]);

  const body =
    asString(block.content?.markdown) ||
    asString(block.content?.text) ||
    asString(block.content?.answer) ||
    asString(block.content?.excerpt) ||
    asString(block.content?.caption);
  const text = body;
  const displayText = body || asString(block.content?.title) || block.title;
  const commitContent = (patch: Record<string, unknown>) =>
    onPatch({ content: { ...block.content, ...patch } });

  return (
    <article
      id={`note-block-${block.id}`}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes(NOTE_BLOCK_MIME)) {
          event.preventDefault();
        } else if (event.dataTransfer.types.includes(NOTE_DRAG_MIME)) {
          event.preventDefault();
        }
      }}
      onDrop={(event) => {
        const external = event.dataTransfer.getData(NOTE_DRAG_MIME);
        if (external) {
          event.preventDefault();
          try {
            onExternalDrop(JSON.parse(external) as NotebookDragPayload, block.id);
          } catch {
            /* ignore malformed payload */
          }
        }
      }}
      className={cn(
        "group relative rounded-md border bg-surface transition-shadow",
        dropTarget === "before"
          ? "border-t-2 border-t-signal border-line"
          : dropTarget === "after"
            ? "border-b-2 border-b-signal border-line"
            : "border-line",
      )}
    >
      <div className="flex items-start gap-2 border-b border-line/70 px-3 py-2">
        <span
          draggable
          onDragStart={(event) => {
            event.dataTransfer.setData(NOTE_BLOCK_MIME, block.id);
            event.dataTransfer.effectAllowed = "move";
          }}
          title="拖拽重排"
          className="mt-0.5 cursor-grab select-none rounded-xs px-1 text-[14px] leading-5 text-faint hover:bg-surface-hover hover:text-ink active:cursor-grabbing"
        >
          ⠿
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-xs bg-signal/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-signal">
              {blockLabel(block)}
            </span>
            {block.recipe ? (
              <span className="mono text-[9px] text-faint">{block.recipe}</span>
            ) : null}
          </p>
          <input
            defaultValue={block.title}
            key={`${block.id}-${block.title}`}
            onBlur={(event) => {
              const next = event.target.value.trim();
              if (next && next !== block.title) void onPatch({ title: next });
            }}
            className="mt-1 w-full border-0 bg-transparent p-0 text-[14px] font-semibold text-ink outline-none focus:ring-0"
            aria-label="条目标题"
          />
        </div>
        <div className="flex items-center gap-1">
          <select
            value={block.recipe ?? ""}
            onChange={(event) => void onPatch({ recipe: event.target.value })}
            className="h-7 rounded-sm border border-line bg-surface px-1 text-[10px] text-muted"
            aria-label="切换配方"
            title="切换排版配方"
          >
            <option value="">自动</option>
            {RECIPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={onDelete}
            className="flex h-7 w-7 items-center justify-center rounded-sm text-faint hover:bg-cinnabar/10 hover:text-cinnabar"
            aria-label="删除条目"
            title="删除条目"
          >
            <Icon name="trash" size={13} />
          </button>
        </div>
      </div>

      <div className="space-y-2 px-3 py-2.5">
        {block.block_type === "divider" ? (
          <div className="flex items-center gap-2 py-1">
            <span className="h-px flex-1 bg-line" />
            <span className="text-[9px] uppercase tracking-[0.16em] text-faint">分隔线</span>
            <span className="h-px flex-1 bg-line" />
          </div>
        ) : block.block_type === "equation" ? (
          <>
            <FormulaCard block={block} />
            <InlineField
              label="LaTeX / 原文"
              value={asString(block.content?.latex) || text}
              placeholder="输入 LaTeX，例如 D = \{U_1, ..., U_N\}"
              onSave={(value) => void commitContent({ latex: value })}
            />
          </>
        ) : block.block_type === "qa" ? (
          <>
            <QaCard block={block} />
            <InlineField
              label="问题"
              value={asString(block.content?.question)}
              multiline
              rows={2}
              onSave={(value) => void commitContent({ question: value })}
            />
            <InlineField
              label="回答"
              value={asString(block.content?.answer)}
              multiline
              rows={3}
              onSave={(value) => void commitContent({ answer: value, markdown: value })}
            />
          </>
        ) : block.block_type === "citation" ? (
          <>
            <CitationCard block={block} />
            <div className="grid gap-2 sm:grid-cols-2">
              <InlineField
                label="作者"
                value={asString(block.content?.authors) || asString(block.content?.author)}
                onSave={(value) => void commitContent({ authors: value })}
              />
              <InlineField
                label="出处"
                value={asString(block.content?.source)}
                onSave={(value) => void commitContent({ source: value })}
              />
            </div>
            <InlineField
              label="链接"
              value={asString(block.content?.url) || asString(block.content?.link)}
              onSave={(value) => void commitContent({ url: value })}
            />
            <InlineField
              label="摘录"
              value={asString(block.content?.excerpt)}
              multiline
              rows={2}
              onSave={(value) => void commitContent({ excerpt: value })}
            />
          </>
        ) : block.block_type === "chart" || block.block_type === "image" ? (
          <>
            <ChartCard block={block} />
            <InlineField
              label="图注 / 数据说明"
              value={asString(block.content?.data_note) || asString(block.content?.caption)}
              multiline
              rows={2}
              onSave={(value) => void commitContent({ data_note: value })}
            />
          </>
        ) : block.block_type === "node" ? (
          <NodeCard block={block} />
        ) : block.block_type === "simulation" ? (
          <SimulationCard block={block} />
        ) : (
          <>
            <p className="whitespace-pre-wrap text-[13px] leading-7 text-ink/90">
              {displayText || "（暂无正文）"}
            </p>
            <InlineField
              label="正文（Markdown）"
              value={text}
              multiline
              rows={4}
              onSave={(value) =>
                void commitContent({ markdown: value, text: value })
              }
            />
          </>
        )}

        <div className="grid gap-2 border-t border-line/70 pt-2 sm:grid-cols-2">
          <InlineField
            label="标签（逗号分隔）"
            value={tags}
            placeholder="例如：SLAM, 初始对齐"
            onSave={(value) => void onPatch({ tags: splitTags(value) })}
          />
          <InlineField
            label="批注"
            value={annotation}
            placeholder="写下自己的理解或疑问"
            onSave={(value) => void commitContent({ annotation: value })}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <SourceChip block={block} />
          <span className="text-[9px] text-faint">拖入外部内容可插入到这张卡片下方</span>
        </div>
      </div>
    </article>
  );
}

export function NotebookWorkbench({
  workspaceId,
  initialNotebooks,
  initialNotebookId,
  initialDetail,
}: Props) {
  const [notebooks, setNotebooks] = useState(initialNotebooks);
  const [activeId, setActiveId] = useState<string | null>(
    initialNotebookId ?? initialNotebooks[0]?.id ?? null,
  );
  const [detail, setDetail] = useState<NotebookDetail | null>(
    initialDetail ?? EMPTY_DETAIL,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResult, setSearchResult] = useState<NotebookSearch | null>(null);
  const [dragBlockId, setDragBlockId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; position: "before" | "after" } | null>(
    null,
  );
  const [newNotebookOpen, setNewNotebookOpen] = useState(false);
  const [newNotebookTitle, setNewNotebookTitle] = useState("");
  const [newPageTitle, setNewPageTitle] = useState("");
  const [pageDropActive, setPageDropActive] = useState<string | null>(null);

  const activeNotebook = notebooks.find((item) => item.id === activeId) ?? null;

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const loadDetail = useCallback(async (notebookId: string) => {
    setLoading(true);
    const response = await clientApi<NotebookDetail>(
      `/api/v1/notebooks/${notebookId}`,
    );
    setLoading(false);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setDetail(response.data);
    setError("");
    const url = new URL(window.location.href);
    url.searchParams.set("notebook", notebookId);
    window.history.replaceState(null, "", url.toString());
  }, []);

  const switchNotebook = useCallback(
    async (notebookId: string) => {
      setActiveId(notebookId);
      setSearchResult(null);
      setQuery("");
      await loadDetail(notebookId);
    },
    [loadDetail],
  );

  async function createNotebook() {
    const title = newNotebookTitle.trim() || "新笔记本";
    const response = await clientApi<Notebook>(
      `/api/v1/workspaces/${workspaceId}/notebooks`,
      {
        method: "POST",
        body: JSON.stringify({ title, first_page_title: "第 1 页" }),
      },
    );
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setNotebooks((items) => [response.data, ...items]);
    setNewNotebookOpen(false);
    setNewNotebookTitle("");
    await switchNotebook(response.data.id);
  }

  async function patchNotebook(patch: Record<string, unknown>) {
    if (!activeNotebook) return;
    const response = await clientApi<Notebook>(
      `/api/v1/notebooks/${activeNotebook.id}`,
      {
        method: "PATCH",
        headers: { "If-Match": String(activeNotebook.version) },
        body: JSON.stringify(patch),
      },
    );
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setNotebooks((items) =>
      items.map((item) => (item.id === response.data.id ? response.data : item)),
    );
    setDetail((current) =>
      current ? { ...current, ...response.data } : current,
    );
  }

  async function addPage() {
    if (!activeId) return;
    const response = await clientApi(
      `/api/v1/notebooks/${activeId}/pages`,
      {
        method: "POST",
        body: JSON.stringify({ title: newPageTitle.trim() || "新章节" }),
      },
    );
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setNewPageTitle("");
    await loadDetail(activeId);
  }

  async function addBlock(blockType: "note" | "divider", pageId: string) {
    const response = await clientApi<NoteBlock>(
      `/api/v1/notebook-pages/${pageId}/blocks`,
      {
        method: "POST",
        body: JSON.stringify({
          block_type: blockType,
          title: blockType === "divider" ? "分隔线" : "手动笔记",
          content:
            blockType === "divider"
              ? {}
              : { title: "手动笔记", markdown: "", text: "" },
          tags: [],
        }),
      },
    );
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setDetail((current) =>
      current
        ? {
            ...current,
            blocks: [...(current.blocks ?? []), response.data],
            entry_count: (current.entry_count ?? 0) + 1,
          }
        : current,
    );
    setNotice(blockType === "divider" ? "已添加分隔线" : "已添加空白笔记卡");
    if (activeId) await loadDetail(activeId);
  }

  async function patchBlock(blockId: string, patch: Record<string, unknown>) {
    const response = await clientApi<NoteBlock>(`/api/v1/note-blocks/${blockId}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setDetail((current) =>
      current
        ? {
            ...current,
            blocks: (current.blocks ?? []).map((item) =>
              item.id === blockId ? response.data : item,
            ),
          }
        : current,
    );
    setNotice("已保存");
  }

  async function deleteBlock(block: NoteBlock) {
    if (!window.confirm(`删除「${block.title}」？`)) return;
    const response = await clientApi(`/api/v1/note-blocks/${block.id}`, {
      method: "DELETE",
    });
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setDetail((current) =>
      current
        ? {
            ...current,
            blocks: (current.blocks ?? []).filter((item) => item.id !== block.id),
            entry_count: Math.max(0, (current.entry_count ?? 0) - 1),
          }
        : current,
    );
  }

  async function reorder(pageId: string, blockIds: string[]) {
    const response = await clientApi<NoteBlock[]>(
      `/api/v1/notebook-pages/${pageId}/blocks/reorder`,
      {
        method: "POST",
        body: JSON.stringify({ block_ids: blockIds }),
      },
    );
    if (!response.ok) {
      setError(response.error);
      return;
    }
    await loadDetail(activeId as string);
  }

  async function handleInternalMove(
    pageId: string,
    list: NoteBlock[],
    targetId: string,
    position: "before" | "after",
  ) {
    if (!dragBlockId || dragBlockId === targetId) return;
    const dragged = list.find((item) => item.id === dragBlockId);
    if (!dragged) return;
    const remaining = list.filter((item) => item.id !== dragBlockId);
    let index = remaining.findIndex((item) => item.id === targetId);
    if (index < 0) index = remaining.length;
    if (position === "after") index += 1;
    remaining.splice(index, 0, dragged);
    setDropTarget(null);
    setDragBlockId(null);
    await reorder(
      pageId,
      remaining.map((item) => item.id),
    );
  }

  async function collectExternal(
    payload: NotebookDragPayload,
    pageId: string,
    position: "end" | "after_block",
    anchorBlockId?: string,
    newSection = false,
  ) {
    if (!activeId) return;
    const response = await clientApi(
      `/api/v1/notebooks/${activeId}/collect`,
      {
        method: "POST",
        body: JSON.stringify({
          target: {
            page_id: newSection ? null : pageId,
            position: newSection ? "new_section" : position,
            anchor_block_id: anchorBlockId ?? null,
            new_page_title: newSection ? "新章节" : null,
          },
          items: [payload],
          auto_layout: true,
        }),
      },
    );
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setNotice("已收藏并自动排版");
    await loadDetail(activeId);
  }

  async function runSearch() {
    if (!activeId || !query.trim()) {
      setSearchResult(null);
      return;
    }
    setSearching(true);
    setError("");
    try {
      const response = await clientApi<NotebookSearch>(
        `/api/v1/notebooks/${activeId}/search?q=${encodeURIComponent(query.trim())}`,
      );
      if (!response.ok) {
        setError(response.error);
        return;
      }
      setSearchResult(response.data);
    } finally {
      setSearching(false);
    }
  }

  async function exportMarkdown() {
    if (!activeId) return;
    const response = await clientApi<NotebookExport>(
      `/api/v1/notebooks/${activeId}/export`,
      { method: "POST", body: JSON.stringify({ format: "markdown" }) },
    );
    if (!response.ok) {
      setError(response.error);
      return;
    }
    fileDownload(response.data.content, response.data.filename);
    setNotice(`已导出 ${response.data.filename}`);
  }

  function readExternal(event: DragEvent<HTMLElement>): NotebookDragPayload | null {
    const raw = event.dataTransfer.getData(NOTE_DRAG_MIME);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as NotebookDragPayload;
    } catch {
      return null;
    }
  }

  const pages = detail?.pages ?? [];
  const blocksByPage = useMemo(() => {
    const map = new Map<string, NoteBlock[]>();
    for (const page of pages) map.set(page.id, []);
    for (const block of detail?.blocks ?? []) {
      const list = map.get(block.notebook_page_id) ?? [];
      list.push(block);
      map.set(block.notebook_page_id, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.order_index - b.order_index);
    }
    return map;
  }, [detail?.blocks, pages]);

  if (!activeNotebook) {
    return (
      <div className="rounded-md border border-line bg-surface px-6 py-10 text-center">
        <Icon name="notebook" size={28} className="mx-auto text-faint" />
        <h2 className="mt-3 text-h3 font-semibold text-ink">还没有笔记本</h2>
        <p className="mx-auto mt-1 max-w-md text-small text-muted">
          创建第一本笔记本，然后在解读页或导图节点上点击收藏/拖拽收集。
        </p>
        <form
          className="mx-auto mt-4 flex max-w-sm items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void createNotebook();
          }}
        >
          <input
            value={newNotebookTitle}
            onChange={(event) => setNewNotebookTitle(event.target.value)}
            placeholder="笔记本标题"
            className="focus-ring h-9 flex-1 rounded-sm border border-line bg-surface px-3 text-small text-ink"
          />
          <Button type="submit" size="sm" variant="primary">
            创建
          </Button>
        </form>
      </div>
    );
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[260px_minmax(0,1fr)_240px]">
      <aside className="space-y-3">
        <section className="rounded-md border border-line bg-surface">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <h2 className="flex items-center gap-1.5 text-[12px] font-semibold text-ink">
              <Icon name="notebook" size={14} />
              笔记本
            </h2>
            <button
              type="button"
              onClick={() => setNewNotebookOpen((value) => !value)}
              className="flex h-6 w-6 items-center justify-center rounded-sm text-muted hover:bg-surface-hover hover:text-ink"
              aria-label="新建笔记本"
            >
              <Icon name="plus" size={13} />
            </button>
          </div>
          {newNotebookOpen ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void createNotebook();
              }}
              className="space-y-1.5 border-b border-line px-3 py-2"
            >
              <input
                value={newNotebookTitle}
                onChange={(event) => setNewNotebookTitle(event.target.value)}
                placeholder="笔记本标题"
                className="focus-ring h-8 w-full rounded-sm border border-line bg-surface px-2 text-[11px] text-ink"
              />
              <Button type="submit" size="sm" variant="primary" className="w-full">
                创建
              </Button>
            </form>
          ) : null}
          <nav className="max-h-[42vh] overflow-y-auto p-1.5">
            {notebooks.map((notebook) => (
              <button
                key={notebook.id}
                type="button"
                onClick={() => void switchNotebook(notebook.id)}
                className={cn(
                  "mb-0.5 flex w-full items-start justify-between gap-1 rounded-sm px-2 py-1.5 text-left transition",
                  notebook.id === activeId
                    ? "bg-signal/10 text-ink"
                    : "text-muted hover:bg-surface-hover hover:text-ink",
                )}
              >
                <span className="min-w-0">
                  <span className="block truncate text-[12px] font-medium">
                    {notebook.title}
                  </span>
                  <span className="mono block text-[9px] text-faint">
                    {notebook.entry_count} 条 · v{notebook.version}
                  </span>
                </span>
                {notebook.id === activeId ? (
                  <span className="mt-1 h-1.5 w-1.5 rounded-full bg-signal" />
                ) : null}
              </button>
            ))}
          </nav>
        </section>

        <section className="rounded-md border border-line bg-surface">
          <div className="border-b border-line px-3 py-2">
            <h2 className="text-[12px] font-semibold text-ink">自动目录</h2>
            <p className="mt-0.5 text-[9px] text-faint">按卡片类型自动生成</p>
          </div>
          <div className="max-h-[30vh] overflow-y-auto p-1.5">
            {(detail?.toc ?? []).length === 0 ? (
              <p className="px-2 py-3 text-[10px] text-faint">暂无条目。</p>
            ) : (
              (detail?.toc ?? []).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() =>
                    document
                      .getElementById(`note-block-${item.block_ids[0]}`)
                      ?.scrollIntoView({ behavior: "smooth", block: "center" })
                  }
                  className="flex w-full items-center justify-between rounded-sm px-2 py-1.5 text-left text-[11px] text-muted hover:bg-surface-hover hover:text-ink"
                >
                  <span>{item.label}</span>
                  <span className="mono text-[9px] text-faint">
                    {item.block_ids.length}
                  </span>
                </button>
              ))
            )}
          </div>
        </section>
      </aside>

      <main className="min-w-0 space-y-3">
        <header className="rounded-md border border-line bg-surface px-4 py-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <input
                defaultValue={activeNotebook.title}
                key={`${activeNotebook.id}-${activeNotebook.version}-title`}
                onBlur={(event) => {
                  const value = event.target.value.trim();
                  if (value && value !== activeNotebook.title) {
                    void patchNotebook({ title: value });
                  }
                }}
                className="w-full border-0 bg-transparent p-0 font-display text-[22px] font-semibold text-ink outline-none"
                aria-label="笔记本标题"
              />
              <input
                defaultValue={activeNotebook.description ?? ""}
                key={`${activeNotebook.id}-${activeNotebook.version}-desc`}
                onBlur={(event) => {
                  if (event.target.value !== (activeNotebook.description ?? "")) {
                    void patchNotebook({ description: event.target.value });
                  }
                }}
                placeholder="给这本笔记本写一句说明"
                className="mt-1 w-full border-0 bg-transparent p-0 text-[11px] text-muted outline-none"
                aria-label="笔记本说明"
              />
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <Badge tone="muted">{detail?.entry_count ?? 0} 条</Badge>
                <Badge tone="muted">v{activeNotebook.version}</Badge>
                {(detail?.tags ?? []).slice(0, 8).map((tag) => (
                  <Badge key={tag} tone="signal">
                    #{tag}
                  </Badge>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button size="sm" variant="secondary" onClick={() => void exportMarkdown()}>
                <Icon name="file" size={13} />
                导出 Markdown
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  if (!activeId) return;
                  void loadDetail(activeId);
                }}
              >
                <Icon name="refresh" size={13} />
                刷新
              </Button>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Icon
                name="search"
                size={13}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint"
              />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void runSearch();
                }}
                placeholder="笔记本全文搜索（标题 / 正文 / 标签）"
                className="focus-ring h-8 w-full rounded-sm border border-line bg-surface pl-8 pr-2 text-[11px] text-ink"
                disabled={searching}
              />
            </div>
            <Button
              size="sm"
              variant="primary"
              onClick={() => void runSearch()}
              disabled={searching || !query.trim()}
            >
              {searching ? "搜索中…" : "搜索"}
            </Button>
            {searching ? (
              <span role="status" className="text-[11px] text-muted">
                <Icon name="clock" size={12} className="mr-1 inline align-[-2px] text-amber" />
                正在检索笔记本，首次搜索可能需要数秒…
              </span>
            ) : null}
            {query ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setQuery("");
                  setSearchResult(null);
                }}
              >
                清空
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                const firstPage = pages[0];
                if (firstPage) void addBlock("note", firstPage.id);
              }}
              disabled={pages.length === 0}
            >
              <Icon name="plus" size={13} />
              空白笔记卡
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                const firstPage = pages[0];
                if (firstPage) void addBlock("divider", firstPage.id);
              }}
              disabled={pages.length === 0}
            >
              <Icon name="grid" size={13} />
              分隔线
            </Button>
          </div>
        </header>

        {error ? (
          <div className="rounded-md border border-cinnabar/30 bg-cinnabar/5 px-3 py-2 text-[11px] text-cinnabar">
            {error}
          </div>
        ) : null}
        {notice ? (
          <div className="rounded-md border border-signal/30 bg-signal/5 px-3 py-2 text-[11px] text-signal">
            {notice}
          </div>
        ) : null}

        {searchResult ? (
          <section className="rounded-md border border-line bg-surface px-3 py-2">
            <div className="flex items-center justify-between">
              <p className="text-[12px] font-semibold text-ink">
                搜索结果 · {searchResult.total}
              </p>
              <span className="text-[10px] text-faint">“{searchResult.query}”</span>
            </div>
            <div className="mt-1.5 space-y-1">
              {searchResult.items.length === 0 ? (
                <p className="py-2 text-[11px] text-muted">没有匹配条目。</p>
              ) : (
                searchResult.items.map((hit) => (
                  <button
                    key={hit.block_id}
                    type="button"
                    onClick={() =>
                      document
                        .getElementById(`note-block-${hit.block_id}`)
                        ?.scrollIntoView({ behavior: "smooth", block: "center" })
                    }
                    className="block w-full rounded-sm border border-line px-2.5 py-1.5 text-left hover:border-signal/40 hover:bg-surface-hover"
                  >
                    <span className="flex items-center gap-1.5 text-[11px] font-medium text-ink">
                      {hit.title}
                      <span className="text-[9px] text-faint">
                        {BLOCK_LABELS[hit.block_type] ?? hit.block_type}
                      </span>
                    </span>
                    <span className="mt-0.5 block truncate text-[10px] text-muted">
                      {hit.snippet}
                    </span>
                  </button>
                ))
              )}
            </div>
          </section>
        ) : null}

        {loading && !detail ? (
          <div className="rounded-md border border-line bg-surface px-4 py-10 text-center text-[12px] text-muted">
            正在读取笔记本…
          </div>
        ) : null}

        {detail ? (
          <div className="space-y-4">
            {pages.map((page) => {
              const pageBlocks = blocksByPage.get(page.id) ?? [];
              return (
                <section
                  key={page.id}
                  onDragOver={(event) => {
                    if (event.dataTransfer.types.includes(NOTE_DRAG_MIME)) {
                      event.preventDefault();
                      setPageDropActive(page.id);
                    }
                  }}
                  onDragLeave={(event) => {
                    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                    if (pageDropActive === page.id) setPageDropActive(null);
                  }}
                  onDrop={(event) => {
                    const payload = readExternal(event);
                    setPageDropActive(null);
                    if (!payload) return;
                    event.preventDefault();
                    void collectExternal(payload, page.id, "end");
                  }}
                  className={cn(
                    "rounded-md border bg-paper/30 p-3 transition-colors",
                    pageDropActive === page.id
                      ? "border-signal bg-signal/[0.06]"
                      : "border-line",
                  )}
                >
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <input
                      defaultValue={page.title}
                      key={`${page.id}-${page.title}`}
                      onBlur={(event) => {
                        const value = event.target.value.trim();
                        if (value && value !== page.title) {
                          void clientApi(`/api/v1/notebook-pages/${page.id}`, {
                            method: "PATCH",
                            body: JSON.stringify({ title: value }),
                          }).then((response) => {
                            if (response.ok && activeId) void loadDetail(activeId);
                          });
                        }
                      }}
                      className="min-w-0 flex-1 border-0 bg-transparent p-0 font-display text-[15px] font-semibold text-ink outline-none"
                      aria-label="章节标题"
                    />
                    <span className="mono text-[9px] text-faint">{pageBlocks.length} 条</span>
                  </div>

                  <div className="space-y-2">
                    {pageBlocks.length === 0 ? (
                      <div className="rounded-sm border border-dashed border-line px-3 py-6 text-center text-[11px] text-faint">
                        把解读页内容或导图节点拖到这里，自动生成卡片。
                      </div>
                    ) : (
                      pageBlocks.map((block) => (
                        <div
                          key={block.id}
                          onDragOver={(event) => {
                            if (event.dataTransfer.types.includes(NOTE_BLOCK_MIME)) {
                              event.preventDefault();
                              const rect = event.currentTarget.getBoundingClientRect();
                              setDropTarget({
                                id: block.id,
                                position:
                                  event.clientY < rect.top + rect.height / 2
                                    ? "before"
                                    : "after",
                              });
                            }
                          }}
                          onDrop={(event) => {
                            const draggedId = event.dataTransfer.getData(NOTE_BLOCK_MIME);
                            if (draggedId) {
                              event.preventDefault();
                              void handleInternalMove(
                                page.id,
                                pageBlocks,
                                block.id,
                                dropTarget?.position ?? "before",
                              );
                              setDropTarget(null);
                            }
                          }}
                          onDragStart={() => setDragBlockId(block.id)}
                          onDragEnd={() => {
                            setDragBlockId(null);
                            setDropTarget(null);
                          }}
                          className={cn(
                            "cursor-grab active:cursor-grabbing",
                            dragBlockId === block.id && "opacity-60",
                            dropTarget?.id === block.id &&
                              (dropTarget.position === "before"
                                ? "border-t-2 border-t-signal"
                                : "border-b-2 border-b-signal"),
                          )}
                        >
                          <BlockCard
                            block={block}
                            dropTarget={
                              dropTarget?.id === block.id ? dropTarget.position : null
                            }
                            onPatch={(patch) => patchBlock(block.id, patch)}
                            onDelete={() => void deleteBlock(block)}
                            onExternalDrop={(payload, anchorId) =>
                              void collectExternal(payload, page.id, "after_block", anchorId)
                            }
                          />
                        </div>
                      ))
                    )}
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line pt-2">
                    <span className="text-[9px] uppercase tracking-[0.14em] text-faint">
                      投放区
                    </span>
                    <span className="rounded-full border border-dashed border-line px-2 py-0.5 text-[9px] text-muted">
                      拖到上方任意位置：插入到该卡片下方
                    </span>
                    <button
                      type="button"
                      onClick={() => void addPage()}
                      className="rounded-full border border-dashed border-line px-2 py-0.5 text-[9px] text-muted hover:border-signal/40 hover:text-signal"
                    >
                      新建章节
                    </button>
                    <span className="ml-auto text-[9px] text-faint">
                      末尾追加：拖到本节空白处
                    </span>
                  </div>
                </section>
              );
            })}

            <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed border-line bg-surface px-3 py-2">
              <input
                value={newPageTitle}
                onChange={(event) => setNewPageTitle(event.target.value)}
                placeholder="新章节标题"
                className="focus-ring h-8 min-w-[180px] flex-1 rounded-sm border border-line bg-surface px-2 text-[11px] text-ink"
              />
              <Button size="sm" variant="secondary" onClick={() => void addPage()}>
                <Icon name="plus" size={13} />
                新建章节
              </Button>
              <span className="text-[9px] text-faint">
                替换当前块投放尚未接入（后端已支持 replace_block）
              </span>
            </div>
          </div>
        ) : null}
      </main>

      <aside className="space-y-3">
        <section className="rounded-md border border-line bg-surface px-3 py-3">
          <h2 className="text-[12px] font-semibold text-ink">来源与回链</h2>
          <p className="mt-1 text-[10px] leading-5 text-muted">
            每张卡片右下角固定显示来源 chip。点击 chip 会回到原工作区的解读页、导图节点或原文页码。
          </p>
          <ul className="mt-2 space-y-1 text-[10px] leading-5 text-faint">
            <li>· 解读页文字 / 公式 / 图 → 解读页对应页</li>
            <li>· 导图节点 → 导图工作台</li>
            <li>· source_span → 原始 PDF 页码与裁剪图</li>
          </ul>
        </section>
        <section className="rounded-md border border-line bg-surface px-3 py-3">
          <h2 className="text-[12px] font-semibold text-ink">未接入能力</h2>
          <ul className="mt-1 space-y-1 text-[10px] leading-5 text-faint">
            <li>· 反向链接：接口返回 501，等待问答/研究写入引用关系</li>
            <li>· AI 提议修改：未接入 notebook diff</li>
            <li>· PDF / Word 导出：当前只提供 Markdown</li>
            <li>· 替换当前块投放：后端支持，前端暂未放置独立投放区</li>
          </ul>
        </section>
      </aside>
    </div>
  );
}
