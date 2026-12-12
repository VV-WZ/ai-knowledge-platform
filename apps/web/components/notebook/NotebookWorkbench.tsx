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
      <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-cinnabar/30 bg-cinnabar/5 px-2 py-0.5 text-micro font-medium text-cinnabar">
        <Icon name="shield" size={10} />
        来源已删除：{source.label}
      </span>
    );
  }
  const href = sourceHref(source);
  if (!source) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-line px-2 py-0.5 text-micro text-faint">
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
    "inline-flex max-w-full items-center gap-1 truncate rounded-full border border-line bg-paper/80 px-2 py-0.5 text-micro font-medium text-muted transition hover:border-signal/40 hover:text-signal";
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
    "focus-ring w-full rounded-sm border border-line bg-surface px-2.5 py-1.5 text-caption leading-5 text-ink";
  return (
    <label className="block space-y-1">
      <span className="text-micro text-faint">{label}</span>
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
          className="overflow-x-auto text-center text-body text-ink"
          dangerouslySetInnerHTML={{ __html: rendered }}
        />
      ) : (
        <p className="mono break-words text-center text-small leading-7 text-ink">
          {latex || "（公式内容为空）"}
        </p>
      )}
      {!rendered && latex ? (
        <p className="mt-2 text-center text-micro text-amber">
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
          fetchPriority="high"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <div className="space-y-1 px-4 py-8 text-center">
          <Icon name="layout" size={20} className="mx-auto text-faint" />
          <p className="text-caption text-muted">
            {imageSrc ? "原图渲染当前不可用，已保留图像锚点与说明。" : "该条目没有原文图像锚点。"}
          </p>
          {block.source_span_id ? (
            <p className="mono text-micro text-faint">
              锚点 {block.source_span_id} | p.{asString(block.content?.page_number) || "—"}
            </p>
          ) : null}
        </div>
      )}
      <figcaption className="space-y-1 border-t border-line px-3 py-2">
        <p className="text-caption font-medium text-ink">{caption}</p>
        {asString(block.content?.data_note) ? (
          <p className="text-micro leading-5 text-muted">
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
        <p className="text-micro text-iris">Q</p>
        <p className="mt-0.5 whitespace-pre-wrap text-small leading-6 text-iris">
          {asString(block.content?.question) || "（问题为空）"}
        </p>
      </div>
      <div className="rounded-sm border border-line bg-surface px-3 py-2">
        <p className="text-micro text-faint">A</p>
        <p className="mt-0.5 whitespace-pre-wrap text-small leading-6 text-ink">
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
      <p className="text-small font-semibold leading-6 text-ink">
        {asString(block.content?.title) || block.title}
      </p>
      <p className="text-micro text-muted">
        {[asString(block.content?.authors) || asString(block.content?.author), asString(block.content?.source)]
          .filter(Boolean)
          .join(" | ") || "作者/出处未填写"}
      </p>
      {asString(block.content?.excerpt) ? (
        <blockquote className="border-l-2 border-line pl-2 text-micro leading-5 text-ink/80">
          {asString(block.content?.excerpt)}
        </blockquote>
      ) : null}
      {url ? (
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-micro text-signal hover:underline"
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
      <p className="text-body font-semibold leading-6 text-ink">
        {asString(block.content?.title) || block.title}
      </p>
      {asString(block.content?.markdown) ? (
        <p className="whitespace-pre-wrap text-caption leading-6 text-ink/85">
          {asString(block.content?.markdown)}
        </p>
      ) : null}
      {relations.length > 0 ? (
        <ul className="space-y-1 border-t border-line pt-2">
          {relations.map((relation, index) => (
            <li key={index} className="flex items-center gap-1.5 text-micro text-muted">
              <span className="mono rounded-xs bg-surface-hover px-1 text-micro">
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
    <div className="space-y-2 text-caption leading-6 text-ink/85">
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
        <pre className="max-h-40 overflow-auto rounded-sm bg-ink/90 p-2 text-micro leading-5 text-paper">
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
  onCollectToNote,
}: {
  block: NoteBlock;
  dropTarget: "before" | "after" | null;
  onPatch: (patch: Record<string, unknown>) => Promise<void>;
  onDelete: () => void;
  onExternalDrop: (payload: NotebookDragPayload, targetId: string) => void;
  onCollectToNote: () => void;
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
          className="mt-0.5 cursor-grab select-none rounded-xs px-1 text-small leading-5 text-faint hover:bg-surface-hover hover:text-ink active:cursor-grabbing"
        >
          ⠿
        </span>
        <div className="min-w-0 flex-1">
          {block.block_type !== "divider" ? (
            <>
              <p className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-xs bg-signal/10 px-1.5 py-0.5 text-micro font-semibold text-signal">
                  {blockLabel(block)}
                </span>
                {block.recipe ? (
                  <span className="mono text-micro text-faint">{block.recipe}</span>
                ) : null}
              </p>
              <input
                defaultValue={block.title}
                key={`${block.id}-${block.title}`}
                onBlur={(event) => {
                  const next = event.target.value.trim();
                  if (next && next !== block.title) void onPatch({ title: next });
                }}
                className="mt-1 w-full border-0 bg-transparent p-0 text-small font-semibold text-ink outline-none focus:ring-0"
                aria-label="条目标题"
              />
            </>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          {block.block_type !== "divider" ? (
            <>
              <button
                type="button"
                onClick={onCollectToNote}
                className="focus-ring inline-flex h-7 items-center gap-1 rounded-sm border border-line px-1.5 text-micro text-muted hover:border-signal/40 hover:text-signal"
                aria-label="收藏到笔记"
                title="键盘等价路径：把这张卡片对应的原文证据收藏到本节末尾"
              >
                <Icon name="star" size={11} />
                <span className="hidden sm:inline">收藏到笔记</span>
              </button>
              <select
                value={block.recipe ?? ""}
                onChange={(event) => void onPatch({ recipe: event.target.value })}
                className="h-7 rounded-sm border border-line bg-surface px-1 text-micro text-muted"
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
            </>
          ) : null}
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
          <div className="flex items-center py-1">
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
            <p className="whitespace-pre-wrap text-small leading-7 text-ink/90">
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
          <span className="text-micro text-faint">拖入外部内容可插入到这张卡片下方</span>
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
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [leftOpen, setLeftOpen] = useState(false);
  const [relatedOpen, setRelatedOpen] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("kb.notebook.favorites");
      if (raw) setFavorites(JSON.parse(raw) as string[]);
    } catch {
      setFavorites([]);
    }
  }, []);

  const toggleFavorite = (notebookId: string) => {
    setFavorites((items) => {
      const next = items.includes(notebookId)
        ? items.filter((item) => item !== notebookId)
        : [...items, notebookId];
      window.localStorage.setItem("kb.notebook.favorites", JSON.stringify(next));
      return next;
    });
  };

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
    setSaveState("saving");
    const response = await clientApi<Notebook>(
      `/api/v1/notebooks/${activeNotebook.id}`,
      {
        method: "PATCH",
        headers: { "If-Match": String(activeNotebook.version) },
        body: JSON.stringify(patch),
      },
    );
    if (!response.ok) {
      setSaveState("error");
      setError(response.error);
      return;
    }
    setSaveState("saved");
    setSavedAt(new Date().toISOString());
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
    setSaveState("saving");
    const response = await clientApi<NoteBlock>(`/api/v1/note-blocks/${blockId}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    if (!response.ok) {
      setSaveState("error");
      setError(response.error);
      return;
    }
    setSaveState("saved");
    setSavedAt(new Date().toISOString());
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

  const tagCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const block of detail?.blocks ?? []) {
      for (const tag of block.tags ?? []) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [detail?.blocks]);

  const relatedSources = useMemo(() => {
    const map = new Map<
      string,
      { label: string; kind: string; href: string | null; count: number; pages: Set<string> }
    >();
    for (const block of detail?.blocks ?? []) {
      const source = block.source;
      if (!source) continue;
      const key = source.workspace_href ?? source.href ?? `${source.kind}:${source.label}`;
      const entry =
        map.get(key) ??
        {
          label: source.label,
          kind: source.kind,
          href: sourceHref(source),
          count: 0,
          pages: new Set<string>(),
        };
      entry.count += 1;
      const page = asString(block.content?.page_number);
      if (page) entry.pages.add(page);
      map.set(key, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [detail?.blocks]);

  const visibleNotebooks = favoriteOnly
    ? notebooks.filter((notebook) => favorites.includes(notebook.id))
    : notebooks;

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
    <div className="flex h-[calc(100dvh-9rem)] min-h-[600px] overflow-hidden bg-paper">
      {leftOpen ? (
        <button
          type="button"
          aria-label="关闭笔记本列表"
          className="fixed inset-0 top-14 z-30 bg-ink/30 xl:hidden"
          onClick={() => setLeftOpen(false)}
        />
      ) : null}
      <aside
        className={cn(
          "w-60 shrink-0 flex-col overflow-hidden border-r border-line bg-surface",
          leftOpen
            ? "fixed inset-y-0 left-0 top-14 z-40 flex w-[86vw] max-w-xs shadow-modal xl:static xl:z-auto xl:w-60 xl:max-w-none"
            : "hidden xl:flex",
        )}
      >
        <div className="flex h-11 shrink-0 items-center justify-between gap-1 border-b border-line px-3">
          <div className="flex items-center gap-1.5">
            <Icon name="notebook" size={14} className="text-faint" />
            <h2 className="text-micro font-semibold text-ink">笔记本</h2>
            <span className="mono text-micro text-faint">{notebooks.length}</span>
          </div>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => setNewNotebookOpen((value) => !value)}
              className="flex h-10 w-10 items-center justify-center rounded-sm text-muted hover:bg-surface-hover hover:text-ink md:h-8 md:w-8"
              aria-label="新建笔记本"
            >
              <Icon name="plus" size={13} />
            </button>
            <button
              type="button"
              onClick={() => setLeftOpen(false)}
              className="flex h-10 w-10 items-center justify-center rounded-sm text-muted hover:bg-surface-hover md:h-8 md:w-8 xl:hidden"
              aria-label="收起"
            >
              <Icon name="x" size={13} />
            </button>
          </div>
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
              className="focus-ring h-8 w-full rounded-sm border border-line bg-surface px-2 text-micro text-ink"
            />
            <Button type="submit" size="sm" variant="primary" className="w-full">
              创建
            </Button>
          </form>
        ) : null}
        <div className="shrink-0 space-y-1.5 border-b border-line px-2 py-2">
          <label className="flex h-7 items-center gap-1.5 rounded-sm border border-line bg-paper/60 px-2">
            <Icon name="search" size={12} className="shrink-0 text-faint" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void runSearch();
              }}
              placeholder="搜索笔记…"
              className="min-w-0 flex-1 bg-transparent text-micro text-ink outline-none placeholder:text-faint"
              disabled={searching}
            />
            {query ? (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setSearchResult(null);
                }}
                className="text-micro text-faint hover:text-ink"
              >
                清空
              </button>
            ) : null}
          </label>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setFavoriteOnly(false)}
              className={cn(
                "inline-flex h-6 items-center rounded-full border px-2 text-micro",
                favoriteOnly
                  ? "border-line text-muted hover:text-ink"
                  : "border-ink bg-ink text-paper",
              )}
            >
              全部
            </button>
            <button
              type="button"
              onClick={() => setFavoriteOnly(true)}
              className={cn(
                "inline-flex h-6 items-center gap-1 rounded-full border px-2 text-micro",
                favoriteOnly
                  ? "border-amber/50 bg-amber/10 text-amber"
                  : "border-line text-muted hover:text-ink",
              )}
            >
              <Icon name="star" size={10} fill={favoriteOnly ? "currentColor" : "none"} />
              本机收藏
              <span className="mono opacity-70">{favorites.length}</span>
            </button>
          </div>
        </div>
        <nav className="scroll-thin min-h-0 flex-1 overflow-y-auto p-1.5">
          {visibleNotebooks.length === 0 ? (
            <p className="px-2 py-3 text-micro leading-5 text-faint">
              {favoriteOnly
                ? "还没有本机收藏。点笔记本右侧的星标即可收藏（仅保存在本机）。"
                : "还没有笔记本。"}
            </p>
          ) : (
            visibleNotebooks.map((notebook) => {
              const active = notebook.id === activeId;
              const starred = favorites.includes(notebook.id);
              return (
                <div
                  key={notebook.id}
                  className={cn(
                    "group mb-0.5 flex items-center gap-0.5 rounded-sm transition-colors",
                    active ? "bg-signal/10" : "hover:bg-surface-hover",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => {
                      void switchNotebook(notebook.id);
                      setLeftOpen(false);
                    }}
                    className="min-w-0 flex-1 px-2 py-1.5 text-left"
                  >
                    <span
                      className={cn(
                        "block truncate text-caption",
                        active ? "font-medium text-ink" : "text-muted group-hover:text-ink",
                      )}
                    >
                      {notebook.title}
                    </span>
                    <span className="mono block text-micro text-faint">
                      {notebook.entry_count} 条 | v{notebook.version}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleFavorite(notebook.id)}
                    className={cn(
                      "mr-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-sm md:h-8 md:w-8",
                      starred ? "text-amber" : "text-faint opacity-0 group-hover:opacity-100",
                    )}
                    aria-label={starred ? "取消本机收藏" : "本机收藏"}
                    title="收藏仅保存在本机"
                  >
                    <Icon name="star" size={11} fill={starred ? "currentColor" : "none"} />
                  </button>
                </div>
              );
            })
          )}
        </nav>
        <div className="shrink-0 border-t border-line px-2 py-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-micro font-medium text-ink">标签</span>
            {activeTag ? (
              <button
                type="button"
                onClick={() => setActiveTag(null)}
                className="text-micro text-faint hover:text-ink"
              >
                清除
              </button>
            ) : null}
          </div>
          <div className="scroll-thin mt-1 flex max-h-[88px] flex-wrap gap-1 overflow-y-auto px-1">
            {tagCounts.length === 0 ? (
              <span className="text-micro text-faint">卡片还没有标签</span>
            ) : (
              tagCounts.slice(0, 16).map(([tag, count]) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setActiveTag(activeTag === tag ? null : tag)}
                  className={cn(
                    "inline-flex h-5 items-center gap-0.5 rounded-full border px-1.5 text-micro",
                    activeTag === tag
                      ? "border-signal/50 bg-signal/10 text-signal"
                      : "border-line text-muted hover:text-ink",
                  )}
                >
                  #{tag}
                  <span className="mono opacity-60">{count}</span>
                </button>
              ))
            )}
          </div>
        </div>
        <div className="shrink-0 border-t border-line px-2 py-2">
          <p className="px-1 text-micro font-medium text-ink">自动目录</p>
          <div className="scroll-thin mt-1 max-h-32 overflow-y-auto">
            {(detail?.toc ?? []).length === 0 ? (
              <p className="px-1 py-1.5 text-micro text-faint">暂无条目。</p>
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
                  className="flex w-full items-center justify-between rounded-sm px-1.5 py-1 text-left text-micro text-muted hover:bg-surface-hover hover:text-ink"
                >
                  <span className="truncate">{item.label}</span>
                  <span className="mono text-micro text-faint">{item.block_ids.length}</span>
                </button>
              ))
            )}
          </div>
        </div>
      </aside>

      <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <header className="shrink-0 border-b border-line bg-surface px-4 py-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex w-full min-w-0 flex-1 items-start gap-2 sm:w-auto">
              <div className="flex shrink-0 items-center gap-1 xl:hidden">
                <button
                  type="button"
                  onClick={() => setLeftOpen(true)}
                  className="flex h-8 w-8 items-center justify-center rounded-sm border border-line text-muted"
                  aria-label="打开笔记本列表"
                >
                  <Icon name="menu" size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => setRelatedOpen(true)}
                  className="flex h-8 w-8 items-center justify-center rounded-sm border border-line text-muted"
                  aria-label="打开关联文献"
                >
                  <Icon name="quote" size={15} />
                </button>
              </div>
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
                  className="w-full border-0 bg-transparent p-0 font-display text-h3 font-semibold text-ink outline-none sm:text-h2"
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
                  className="mt-1 w-full border-0 bg-transparent p-0 text-micro text-muted outline-none placeholder:text-faint"
                  aria-label="笔记本说明"
                />
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Badge tone="muted">{detail?.entry_count ?? 0} 条</Badge>
                  <Badge tone="muted">v{activeNotebook.version}</Badge>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 text-micro",
                      saveState === "error"
                        ? "text-cinnabar"
                        : saveState === "saving"
                          ? "text-amber"
                          : saveState === "saved"
                            ? "text-sage"
                            : "text-faint",
                    )}
                    role="status"
                  >
                    <Icon
                      name={
                        saveState === "error"
                          ? "alert"
                          : saveState === "saving"
                            ? "clock"
                            : "check-circle"
                      }
                      size={11}
                    />
                    {saveState === "error"
                      ? "保存失败"
                      : saveState === "saving"
                        ? "保存中…"
                        : saveState === "saved" && savedAt
                          ? `已保存 ${new Date(savedAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })}`
                          : "所有更改会自动保存"}
                  </span>
                  {activeTag ? (
                    <button
                      type="button"
                      onClick={() => setActiveTag(null)}
                      className="rounded-full border border-signal/40 bg-signal/10 px-2 py-0.5 text-micro text-signal"
                    >
                      #{activeTag} ×
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
            <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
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
                className="focus-ring h-8 w-full rounded-sm border border-line bg-surface pl-8 pr-2 text-micro text-ink"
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
              <span role="status" className="text-micro text-muted">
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

        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 py-4">

        {error ? (
          <div className="rounded-md border border-cinnabar/30 bg-cinnabar/5 px-3 py-2 text-micro text-cinnabar">
            {error}
          </div>
        ) : null}
        {notice ? (
          <div className="rounded-md border border-signal/30 bg-signal/5 px-3 py-2 text-micro text-signal">
            {notice}
          </div>
        ) : null}

        {searchResult ? (
          <section className="sticky top-0 z-10 rounded-md border border-signal/35 bg-surface-subtle px-3 py-2 shadow-pop">
            <div className="flex items-center justify-between">
              <p className="text-caption font-semibold text-signal">
                搜索命中 {searchResult.total} 条
              </p>
              <span className="text-micro text-faint">“{searchResult.query}”</span>
            </div>
            <div className="mt-1.5 divide-y divide-line">
              {searchResult.items.length === 0 ? (
                <p className="py-2 text-micro text-muted">没有匹配条目。</p>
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
                    className="flex w-full items-baseline gap-2 px-1 py-1.5 text-left hover:bg-surface-hover"
                  >
                    <span className="min-w-0 flex-1 truncate text-micro font-medium text-ink">
                      {hit.title}
                    </span>
                    <span className="shrink-0 text-micro text-faint">
                      {BLOCK_LABELS[hit.block_type] ?? hit.block_type}
                    </span>
                    <span className="max-w-[45%] shrink-0 truncate text-micro text-muted">
                      {hit.snippet}
                    </span>
                  </button>
                ))
              )}
            </div>
          </section>
        ) : null}

        {loading && !detail ? (
          <div className="rounded-md border border-line bg-surface px-4 py-10 text-center text-caption text-muted">
            正在读取笔记本…
          </div>
        ) : null}

        {detail ? (
          <div className="space-y-4">
            {pages.map((page) => {
              const pageBlocks = blocksByPage.get(page.id) ?? [];
              const visibleBlocks = activeTag
                ? pageBlocks.filter((block) => (block.tags ?? []).includes(activeTag))
                : pageBlocks;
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
                    "border-t border-line pt-4 transition-colors",
                    pageDropActive === page.id && "bg-signal/[0.05]",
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
                      className="min-w-0 flex-1 border-0 bg-transparent p-0 font-display text-h3 font-semibold text-ink outline-none"
                      aria-label="章节标题"
                    />
                    <span className="mono text-micro text-faint">{visibleBlocks.length} 条</span>
                  </div>

                  <div className="space-y-2">
                    {visibleBlocks.length === 0 ? (
                      <div className="rounded-sm border border-dashed border-line px-3 py-6 text-center text-micro text-faint">
                        {activeTag
                          ? `本节没有 #${activeTag} 标签的卡片。`
                          : "把解读页内容或导图节点拖到这里，自动生成卡片。"}
                      </div>
                    ) : (
                      visibleBlocks.map((block) => (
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
                            onCollectToNote={() => {
                              const payload: NotebookDragPayload = block.source_span_id
                                ? { type: "source_span", id: block.source_span_id }
                                : {
                                    type: "note",
                                    id: block.id,
                                    content: { ...block.content, title: block.title },
                                  };
                              void collectExternal(payload, page.id, "end");
                            }}
                          />
                        </div>
                      ))
                    )}
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line pt-2">
                    <span className="text-micro text-faint">
                      投放区
                    </span>
                    <span className="rounded-full border border-dashed border-line px-2 py-0.5 text-micro text-muted">
                      拖到上方任意位置：插入到该卡片下方
                    </span>
                    <button
                      type="button"
                      onClick={() => void addPage()}
                      className="rounded-full border border-dashed border-line px-2 py-0.5 text-micro text-muted hover:border-signal/40 hover:text-signal"
                    >
                      新建章节
                    </button>
                    <span className="ml-auto text-micro text-faint">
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
                className="focus-ring h-8 min-w-[180px] flex-1 rounded-sm border border-line bg-surface px-2 text-micro text-ink"
              />
              <Button size="sm" variant="secondary" onClick={() => void addPage()}>
                <Icon name="plus" size={13} />
                新建章节
              </Button>
              <span className="text-micro text-faint">
                新章节会追加到笔记本末尾
              </span>
            </div>
          </div>
        ) : null}
        </div>
      </main>

      {relatedOpen ? (
        <button
          type="button"
          aria-label="关闭关联文献"
          className="fixed inset-0 top-14 z-30 bg-ink/30 xl:hidden"
          onClick={() => setRelatedOpen(false)}
        />
      ) : null}
      <aside
        className={cn(
          "w-[280px] shrink-0 flex-col overflow-hidden border-l border-line bg-surface",
          relatedOpen
            ? "fixed inset-y-0 right-0 top-14 z-40 flex w-[86vw] max-w-xs shadow-modal xl:static xl:z-auto xl:w-[280px] xl:max-w-none"
            : "hidden xl:flex",
        )}
      >
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-line px-3">
          <div className="flex items-center gap-1.5">
            <Icon name="quote" size={13} className="text-faint" />
            <h2 className="text-micro font-semibold text-ink">关联文献与引用</h2>
          </div>
          <button
            type="button"
            onClick={() => setRelatedOpen(false)}
            className="flex h-10 w-10 items-center justify-center rounded-sm text-muted hover:bg-surface-hover md:h-8 md:w-8 xl:hidden"
            aria-label="收起"
          >
            <Icon name="x" size={13} />
          </button>
        </div>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
          <section className="border-b border-line px-3 py-3">
            <div className="flex items-center justify-between">
              <h3 className="text-micro font-medium text-faint">
                文献来源
              </h3>
              <span className="mono text-micro text-faint">{relatedSources.length}</span>
            </div>
            <div className="mt-2 space-y-1.5">
              {relatedSources.length === 0 ? (
                <p className="text-micro leading-5 text-faint">
                  卡片还没有来源锚点。从阅读器或导图收藏后，这里会自动聚合文献与页码。
                </p>
              ) : (
                relatedSources.map((source) => {
                  const content = (
                    <>
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm bg-surface-hover text-muted">
                        <Icon name="file-text" size={12} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-1 block text-micro font-medium text-ink">
                          {source.label}
                        </span>
                        <span className="mono block text-micro text-faint">
                          {source.kind}
                          {source.pages.size > 0
                            ? ` | p.${Array.from(source.pages).slice(0, 4).join(",")}`
                            : ""}
                          {` | ${source.count} 张卡片`}
                        </span>
                      </span>
                      {source.href ? (
                        <Icon name="arrow-up-right" size={11} className="shrink-0 text-faint" />
                      ) : null}
                    </>
                  );
                  return source.href ? (
                    <a
                      key={`${source.kind}-${source.label}`}
                      href={source.href}
                      className="flex items-center gap-2 rounded-sm border border-line bg-paper/40 px-2 py-1.5 hover:border-signal/40"
                      title="回到原工作区对应位置"
                    >
                      {content}
                    </a>
                  ) : (
                    <div
                      key={`${source.kind}-${source.label}`}
                      className="flex items-center gap-2 rounded-sm border border-line bg-paper/40 px-2 py-1.5"
                    >
                      {content}
                    </div>
                  );
                })
              )}
            </div>
          </section>

          <section className="border-b border-line px-3 py-3">
            <div className="flex items-center justify-between">
              <h3 className="text-micro font-medium text-faint">
                引用证据
              </h3>
              <span className="mono text-micro text-faint">
                {(detail?.blocks ?? []).filter((block) => block.source_span_id).length}
              </span>
            </div>
            <div className="mt-2 space-y-1.5">
              {(detail?.blocks ?? []).filter((block) => block.source_span_id).length === 0 ? (
                <p className="text-micro leading-5 text-faint">
                  当前还没有带 source_span 的引用卡片。
                </p>
              ) : (
                (detail?.blocks ?? [])
                  .filter((block) => block.source_span_id)
                  .slice(0, 10)
                  .map((block) => (
                    <div
                      key={block.id}
                      className="rounded-sm border border-line bg-paper/40 px-2 py-1.5"
                    >
                      <p className="line-clamp-1 text-micro font-medium text-ink">
                        {block.title}
                      </p>
                      <p className="mono text-micro text-faint">
                        {blockLabel(block)}
                        {asString(block.content?.page_number)
                          ? ` | p.${asString(block.content?.page_number)}`
                          : ""}
                      </p>
                      <div className="mt-1 flex items-center gap-1.5">
                        {block.source_span_id ? (
                          <a
                            href={evidenceImageSrc(block) ?? "#"}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-5 items-center gap-1 rounded-sm border border-line bg-surface px-1.5 text-micro text-muted hover:border-signal/40 hover:text-signal"
                          >
                            <Icon name="layout" size={9} />
                            查看裁剪图
                          </a>
                        ) : null}
                        {sourceHref(block.source) ? (
                          <a
                            href={sourceHref(block.source) ?? "#"}
                            className="inline-flex h-5 items-center gap-1 rounded-sm border border-line bg-surface px-1.5 text-micro text-muted hover:border-signal/40 hover:text-signal"
                          >
                            <Icon name="arrow-up-right" size={9} />
                            定位来源
                          </a>
                        ) : null}
                      </div>
                    </div>
                  ))
              )}
            </div>
          </section>

          <section className="border-b border-line px-3 py-3">
            <h3 className="text-micro font-medium text-faint">
              卡片构成
            </h3>
            <div className="mt-2 space-y-1">
              {Object.entries(
                (detail?.blocks ?? []).reduce<Record<string, number>>((acc, block) => {
                  acc[block.block_type] = (acc[block.block_type] ?? 0) + 1;
                  return acc;
                }, {}),
              )
                .sort((a, b) => b[1] - a[1])
                .slice(0, 7)
                .map(([type, count]) => (
                  <div key={type} className="flex items-center justify-between text-micro">
                    <span className="text-muted">{BLOCK_LABELS[type] ?? type}</span>
                    <span className="mono text-faint">{count}</span>
                  </div>
                ))}
              {(detail?.blocks ?? []).length === 0 ? (
                <p className="text-micro leading-5 text-faint">
                  这本笔记本还没有卡片。在解读页点「收藏」，或在导图节点上收藏，内容会自动汇总到这里。
                </p>
              ) : null}
            </div>
          </section>

          <section className="px-3 py-3">
            <button
              type="button"
              onClick={() => void exportMarkdown()}
              className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-sm border border-line bg-surface text-micro text-ink hover:border-signal/40 hover:text-signal"
            >
              <Icon name="file" size={12} />
              导出 Markdown
            </button>
            <p className="mt-1.5 text-micro leading-4 text-faint">
              导出内容与卡片来源锚点一致；Word / PDF 导出尚未接入。
            </p>
          </section>
        </div>
      </aside>
    </div>
  );
}
