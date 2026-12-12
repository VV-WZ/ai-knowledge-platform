"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TouchEvent as ReactTouchEvent } from "react";

import { Icon } from "@/components/icons";
import { NotebookDock } from "@/components/notebook/NotebookDock";
import { useNotebookCollect } from "@/components/notebook/useNotebookCollect";
import { cn } from "@/lib/cn";
import { clientApi } from "@/lib/client-api";
import type {
  Deck,
  DeckPages,
  Notebook,
  PageBlock,
  PageDetail,
  ReadingProgress,
  SourceList,
  SourceSpan,
} from "@/lib/contracts";
import { NOTE_DRAG_MIME } from "@/lib/notebook";

import { CommentsPanel } from "./CommentsPanel";
import { DeckBlock } from "./DeckBlock";
import { DeckCreatePanel } from "./DeckCreatePanel";
import { EvidencePanel } from "./EvidencePanel";
import { ReaderAskPanel } from "./ReaderAskPanel";
import { RevisionsPanel } from "./RevisionsPanel";
import { useResizablePanel } from "./useResizablePanel";
import { ZoomModal } from "./ZoomModal";

const PAGE_TYPE_LABELS: Record<string, string> = {
  cover: "封面",
  problem: "问题",
  concept: "概念",
  equation: "公式",
  structure: "结构",
  process: "流程",
  experiment: "实验",
  comparison: "对比",
  application: "应用",
  limitation: "局限",
  summary: "总结",
  custom: "自定义",
};

function sourcePagesOf(page: PageDetail | null): number[] {
  const raw = page?.meta?.source_pages;
  return Array.isArray(raw)
    ? raw.filter((value): value is number => typeof value === "number" && value > 0)
    : [];
}

type Props = {
  workspaceId: string;
  decks: Deck[];
  sources: SourceList["items"];
  initialDeckPages: DeckPages | null;
  initialPageId: string | null;
  initialSourceId?: string | null;
  initialSourcePage?: number | null;
  currentUserId: string | null;
  loadError: string | null;
  initialNotebooks: Notebook[];
};

export function DeckReader({
  workspaceId,
  decks,
  sources,
  initialDeckPages,
  initialPageId,
  initialSourceId = null,
  initialSourcePage = null,
  currentUserId,
  loadError,
  initialNotebooks,
}: Props) {
  const notebookCollect = useNotebookCollect(workspaceId, initialNotebooks);
  const initialIndex = useMemo(() => {
    if (!initialDeckPages) return 0;
    const targetId = initialPageId ?? initialDeckPages.progress?.page_id ?? null;
    const found = initialDeckPages.pages.findIndex((item) => item.id === targetId);
    return found >= 0 ? found : 0;
  }, [initialDeckPages, initialPageId]);

  const [deck, setDeck] = useState<Deck | null>(initialDeckPages?.deck ?? null);
  const [pages, setPages] = useState<PageDetail[]>(initialDeckPages?.pages ?? []);
  const [index, setIndex] = useState(initialIndex);
  const [dirOpen, setDirOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [evidence, setEvidence] = useState<SourceSpan | null>(null);
  const [zoomBlock, setZoomBlock] = useState<PageBlock | null>(null);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [regenerating, setRegenerating] = useState(false);
  const [progress, setProgress] = useState<ReadingProgress | null>(
    initialDeckPages?.progress ?? null,
  );
  const [docView, setDocView] = useState<"ai" | "source">(
    initialSourcePage ? "source" : "ai",
  );
  const [askOpen, setAskOpen] = useState(false);
  const [askInline, setAskInline] = useState(true);
  const [outlineOpen, setOutlineOpen] = useState(true);
  const [excerptOpen, setExcerptOpen] = useState(true);
  const [highlightPage, setHighlightPage] = useState<number | null>(initialSourcePage);
  const outlinePanel = useResizablePanel("kb.reader.outline", 272, 224, 360, "left");
  const askPanel = useResizablePanel("kb.reader.ask", 356, 300, 480, "right");
  const touchStart = useRef<number | null>(null);

  const page = pages[index] ?? null;
  const total = pages.length;
  const percent = total > 0 ? Math.round(((index + 1) / total) * 100) : 0;
  const sourcePages = sourcePagesOf(page);
  const sourcePage = sourcePages[0] ?? null;

  const excerpts = useMemo(() => {
    const seen = new Set<string>();
    const items: { id: string; page: number | null; section: string | null; quote: string; span: SourceSpan }[] = [];
    for (const block of page?.blocks ?? []) {
      const span = block.source_span;
      if (!span || seen.has(span.id)) continue;
      seen.add(span.id);
      const rawPage = span.locator?.page;
      const pageNo = typeof rawPage === "number" ? rawPage : Number(rawPage);
      const rawSection = span.locator?.section;
      items.push({
        id: span.id,
        page: Number.isFinite(pageNo) && pageNo > 0 ? pageNo : null,
        section: typeof rawSection === "string" ? rawSection : null,
        quote: span.quote ?? "",
        span,
      });
    }
    return items;
  }, [page]);

  const excerptGroups = useMemo(() => {
    const map = new Map<number | null, typeof excerpts>();
    for (const item of excerpts) {
      const key = item.page;
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => (a ?? 9999) - (b ?? 9999))
      .map(([pageNo, items]) => ({ page: pageNo, items }));
  }, [excerpts]);

  const goTo = useCallback(
    (next: number) => {
      if (!total) return;
      const clamped = Math.max(0, Math.min(total - 1, next));
      setIndex(clamped);
      setDirOpen(false);
    },
    [total],
  );

  const jumpToSourcePage = useCallback(
    (target: number) => {
      const targetIndex = pages.findIndex((item) => sourcePagesOf(item).includes(target));
      if (targetIndex < 0) {
        setNotice(`当前解读没有对应原文第 ${target} 页`);
        return;
      }
      setIndex(targetIndex);
      setDocView("source");
      setHighlightPage(target);
      window.setTimeout(() => {
        document
          .getElementById(`source-page-${target}`)
          ?.scrollIntoView({ block: "start", behavior: "smooth" });
      }, 160);
    },
    [pages],
  );

  const openWorkspaceUrl = useCallback(
    (deckId: string) => {
      window.location.assign(
        `/w/${encodeURIComponent(workspaceId)}/explain?deck=${encodeURIComponent(deckId)}`,
      );
    },
    [workspaceId],
  );

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 2600);
    return () => clearTimeout(timer);
  }, [notice]);

  // Citations deep-link with ?sourcePage=<pdf page>; land directly on the
  // matching excerpt anchor instead of the AI interpretation tab.
  useEffect(() => {
    if (!initialSourcePage) return;
    const timer = window.setTimeout(() => {
      document
        .getElementById(`source-page-${initialSourcePage}`)
        ?.scrollIntoView({ block: "start" });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [initialSourcePage]);

  useEffect(() => {
    if (!deck || !page) return;
    const url = new URL(window.location.href);
    url.searchParams.set("deck", deck.id);
    url.searchParams.set("page", page.id);
    window.history.replaceState(null, "", url.toString());
  }, [deck, page]);

  useEffect(() => {
    if (!deck || !page) return;
    const timer = setTimeout(() => {
      clientApi<ReadingProgress>(`/api/v1/decks/${deck.id}/progress`, {
        method: "POST",
        body: JSON.stringify({ page_id: page.id }),
      }).then((result) => {
        if (result.ok) setProgress(result.data);
      });
    }, 550);
    return () => clearTimeout(timer);
  }, [deck, page]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    if (fullscreen) document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [fullscreen]);

  useEffect(() => {
    if (!page) return;
    const element = document.getElementById(`toc-${page.id}`);
    element?.scrollIntoView({ block: "nearest" });
  }, [page]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === "Escape") {
        if (zoomBlock) setZoomBlock(null);
        else if (evidence) setEvidence(null);
        else if (revisionsOpen) setRevisionsOpen(false);
        else if (commentsOpen) setCommentsOpen(false);
        else if (createOpen) setCreateOpen(false);
        else if (askOpen) setAskOpen(false);
        else if (dirOpen) setDirOpen(false);
        else if (fullscreen) setFullscreen(false);
        return;
      }
      if (zoomBlock || evidence || commentsOpen || revisionsOpen || createOpen) return;
      if (event.key === "ArrowRight" || event.key === "ArrowDown" || event.key === "PageDown") {
        event.preventDefault();
        goTo(index + 1);
      } else if (event.key === "ArrowLeft" || event.key === "ArrowUp" || event.key === "PageUp") {
        event.preventDefault();
        goTo(index - 1);
      } else if (event.key === "Home") {
        event.preventDefault();
        goTo(0);
      } else if (event.key === "End") {
        event.preventDefault();
        goTo(total - 1);
      } else if (event.key.toLowerCase() === "f") {
        event.preventDefault();
        setFullscreen((value) => !value);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    commentsOpen,
    createOpen,
    dirOpen,
    evidence,
    fullscreen,
    goTo,
    index,
    revisionsOpen,
    total,
    zoomBlock,
    askOpen,
  ]);

  async function toggleFavorite() {
    if (!page) return;
    const path = `/api/v1/pages/${page.id}/favorite`;
    const result = page.favorite
      ? await clientApi<{ favorite: boolean }>(path, { method: "DELETE" })
      : await clientApi<{ favorite: boolean }>(path, { method: "POST" });
    if (!result.ok) {
      setNotice(result.error);
      return;
    }
    const nextFavorite = result.data.favorite;
    setPages((items) =>
      items.map((item) => (item.id === page.id ? { ...item, favorite: nextFavorite } : item)),
    );
    setDeck((current) =>
      current
        ? {
            ...current,
            favorite_count: Math.max(
              0,
              current.favorite_count + (nextFavorite ? 1 : -1),
            ),
          }
        : current,
    );
    setNotice(nextFavorite ? "已收藏本页" : "已取消收藏");
  }

  async function regeneratePage() {
    if (!page || regenerating) return;
    setRegenerating(true);
    const result = await clientApi<{ page: PageDetail; revision_no: number }>(
      `/api/v1/pages/${page.id}/regenerate`,
      { method: "POST" },
    );
    if (result.ok) {
      const updated = result.data.page;
      setPages((items) => items.map((item) => (item.id === updated.id ? updated : item)));
      setNotice(`已从原始解析结果重新生成，版本 v${updated.version}`);
    } else {
      setNotice(result.error);
    }
    setRegenerating(false);
  }

  async function regenerateDeck() {
    if (!deck) return;
    setRegenerating(true);
    const result = await clientApi(`/api/v1/decks/${deck.id}/generate`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    if (result.ok) {
      window.location.reload();
    } else {
      setNotice(result.error);
      setRegenerating(false);
    }
  }

  function onTouchStart(event: ReactTouchEvent<HTMLDivElement>) {
    touchStart.current = event.touches[0]?.clientX ?? null;
  }

  function onTouchEnd(event: ReactTouchEvent<HTMLDivElement>) {
    if (touchStart.current == null) return;
    const delta = (event.changedTouches[0]?.clientX ?? touchStart.current) - touchStart.current;
    touchStart.current = null;
    if (Math.abs(delta) < 56) return;
    goTo(index + (delta < 0 ? 1 : -1));
  }

  const sourceTitle = useMemo(() => {
    if (!deck?.source_id) return null;
    return sources.find((item) => item.id === deck.source_id)?.title ?? null;
  }, [deck?.source_id, sources]);

  function renderOutline() {
    if (!deck) return null;
    const readingPercent = progress?.percent ?? percent;
    let lastSourcePage: number | null = null;
    return (
      <div className="flex h-full min-h-0 flex-col bg-surface">
        <div className="border-b border-line px-3 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Icon name="panel-left" size={13} className="text-faint" />
              <p className="text-micro font-semibold text-ink">目录</p>
            </div>
            <span className="mono rounded-full border border-line px-2 py-0.5 text-micro text-muted">
              {total} 页
            </span>
          </div>
          {sourceTitle ? (
            <p className="mt-1 line-clamp-2 text-micro leading-4 text-faint">
              源文 | {sourceTitle}
            </p>
          ) : null}
          <div className="mt-2.5 rounded-sm border border-line bg-paper/60 px-2.5 py-2">
            <div className="flex items-center justify-between text-micro text-faint">
              <span>阅读进度</span>
              <span className="mono text-muted">{readingPercent}%</span>
            </div>
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-line">
              <div
                className="h-full origin-left rounded-full bg-signal transition-transform duration-260 ease-signal"
                style={{ transform: `scaleX(${readingPercent / 100})` }}
              />
            </div>
            <p className="mt-1.5 text-micro text-faint">
              已读 {index + 1} / {total} 页 | 进度已同步
            </p>
          </div>
        </div>
        <nav className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {pages.map((item, itemIndex) => {
            const active = itemIndex === index;
            const itemSourcePage = sourcePagesOf(item)[0] ?? null;
            const showChapter =
              itemSourcePage !== null && itemSourcePage !== lastSourcePage;
            if (itemSourcePage !== null) lastSourcePage = itemSourcePage;
            return (
              <div key={item.id}>
                {showChapter ? (
                  <p className="mb-1 mt-2 px-1 text-micro text-faint first:mt-0">
                    原文 p.{itemSourcePage}
                  </p>
                ) : null}
                <button
                  type="button"
                  id={`toc-${item.id}`}
                  onClick={() => goTo(itemIndex)}
                  className={cn(
                    "mb-0.5 flex w-full items-center gap-2 rounded-sm px-1.5 py-1.5 text-left transition-colors",
                    active ? "bg-signal/10" : "hover:bg-surface-hover",
                  )}
                >
                  <span
                    className={cn(
                      "mono shrink-0 text-micro leading-none",
                      active ? "text-signal" : "text-faint",
                    )}
                  >
                    {String(itemIndex + 1).padStart(2, "0")}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="mono block truncate text-micro text-faint">
                      {PAGE_TYPE_LABELS[item.page_type] ?? item.page_type}
                      {itemSourcePage ? ` | p.${itemSourcePage}` : ""}
                    </span>
                    <span
                      className={cn(
                        "mt-0.5 line-clamp-2 block text-micro leading-4",
                        active ? "font-medium text-ink" : "text-muted",
                      )}
                    >
                      {item.title}
                    </span>
                  </span>
                  {item.favorite ? (
                    <Icon
                      name="star"
                      size={10}
                      className="mt-1 shrink-0 text-amber"
                      fill="currentColor"
                    />
                  ) : null}
                </button>
              </div>
            );
          })}
        </nav>
        <div className="border-t border-line px-3 py-2 text-micro text-faint">
          ← → 翻页 | F 全屏 | 目录随阅读自动定位
        </div>
      </div>
    );
  }

  if (!deck || !initialDeckPages) {
    if (decks.length === 0) {
      return (
        <div className="mx-auto max-w-2xl">
          <div className="mb-4">
            <h1 className="font-display text-h2 font-semibold text-ink">生成 PPT 式解读</h1>
            <p className="mt-1 text-small text-muted">
              第一版由真实解析结果结构化生成，不调用模型。
            </p>
          </div>
          <DeckCreatePanel
            workspaceId={workspaceId}
            sources={sources}
            initialSourceId={initialSourceId}
            onCreated={(created) => openWorkspaceUrl(created.id)}
          />
          {loadError ? <p className="mt-3 text-caption text-cinnabar">{loadError}</p> : null}
        </div>
      );
    }
    return (
      <div className="rounded-lg border border-line bg-surface px-6 py-8 text-center">
        <p className="text-small text-muted">
          这份解读还没有可展示的页面，可能是生成中断或来源已被删除。
        </p>
        <p className="mt-1 text-caption text-faint">
          重新生成会从原始解析结果重建全部页面，已有批注与版本记录保留。
        </p>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="mt-3 inline-flex h-9 items-center gap-2 rounded-sm bg-signal px-4 text-small font-medium text-white"
        >
          <Icon name="plus" size={14} />
          新建解读
        </button>
      </div>
    );
  }

  return (
    <div
      className={
        fullscreen
          ? "fixed inset-0 z-50 flex h-dvh flex-col bg-paper"
          : "mx-auto flex h-[calc(100dvh-9rem)] min-h-[560px] max-w-[1720px] flex-col bg-paper"
      }
    >
      <header className="flex h-12 shrink-0 items-center gap-1.5 border-b border-line bg-surface px-2 md:px-3">
        <button
          type="button"
          onClick={() => setDirOpen(true)}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-line text-muted hover:bg-surface-hover xl:hidden"
          aria-label="打开目录"
        >
          <Icon name="list" size={16} />
        </button>
        <button
          type="button"
          onClick={() => setOutlineOpen((value) => !value)}
          aria-pressed={outlineOpen}
          className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-line text-muted hover:bg-surface-hover xl:flex"
          aria-label={outlineOpen ? "收起目录" : "展开目录"}
          title={outlineOpen ? "收起目录" : "展开目录"}
        >
          <Icon name="panel-left" size={15} />
        </button>

        <select
          value={deck.id}
          onChange={(event) => openWorkspaceUrl(event.target.value)}
          aria-label="切换解读"
          className="h-8 min-w-0 max-w-[160px] rounded-sm border border-line bg-surface px-2 text-caption font-medium text-ink outline-none focus:border-signal/50 sm:max-w-[280px]"
        >
          {decks.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="hidden h-8 shrink-0 items-center gap-1 rounded-sm border border-dashed border-line px-2 text-micro text-muted hover:border-signal/40 hover:text-signal md:inline-flex"
        >
          <Icon name="plus" size={12} />
          新建
        </button>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <span className="mono hidden text-micro text-muted md:inline">
            {index + 1} / {total}
          </span>
          <button
            type="button"
            onClick={toggleFavorite}
            className={`flex h-8 w-8 items-center justify-center rounded-sm border transition ${
              page.favorite
                ? "border-amber/50 bg-amber/10 text-amber"
                : "border-line text-muted hover:bg-surface-hover"
            }`}
            aria-label={page.favorite ? "取消收藏" : "收藏本页"}
            title={page.favorite ? "取消收藏" : "收藏本页"}
          >
            <Icon name="star" size={15} fill={page.favorite ? "currentColor" : "none"} />
          </button>
          <button
            type="button"
            onClick={() => setCommentsOpen(true)}
            className="relative hidden h-8 w-8 items-center justify-center rounded-sm border border-line text-muted hover:bg-surface-hover sm:flex"
            aria-label="页面批注"
            title="页面批注"
          >
            <Icon name="message" size={15} />
            {page.comment_count > 0 ? (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-signal px-1 text-micro font-semibold text-white">
                {page.comment_count}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            onClick={() => setRevisionsOpen(true)}
            className="hidden h-8 w-8 items-center justify-center rounded-sm border border-line text-muted hover:bg-surface-hover sm:flex"
            aria-label="版本记录"
            title={`版本记录（当前 v${page.version}）`}
          >
            <Icon name="history" size={15} />
          </button>
          <button
            type="button"
            onClick={() => setFullscreen((value) => !value)}
            className="flex h-8 w-8 items-center justify-center rounded-sm border border-line text-muted hover:bg-surface-hover"
            aria-label={fullscreen ? "退出全屏" : "全屏"}
            title={fullscreen ? "退出全屏（Esc）" : "全屏（F）"}
          >
            <Icon name={fullscreen ? "minimize" : "maximize"} size={15} />
          </button>
          <button
            type="button"
            onClick={() => {
              if (window.matchMedia("(min-width: 1536px)").matches) {
                setAskInline((value) => !value);
              } else {
                setAskOpen(true);
              }
            }}
            aria-pressed={askInline}
            className="inline-flex h-8 items-center gap-1 rounded-sm border border-line px-2 text-micro font-medium text-muted hover:bg-surface-hover"
            aria-label={askInline ? "收起阅读器问答" : "打开 AI 问答"}
            title={askInline ? "收起阅读器问答" : "打开 AI 问答"}
          >
            <Icon name="sparkles" size={13} />
            <span className="hidden 2xl:inline">{askInline ? "收起问答" : "展开问答"}</span>
            <span className="2xl:hidden">AI</span>
          </button>
        </div>
      </header>

      <div className="h-0.5 shrink-0 overflow-hidden bg-line">
        <div
          className="h-full origin-left bg-signal transition-transform duration-260 ease-signal"
          style={{ transform: `scaleX(${(progress?.percent ?? percent) / 100})` }}
        />
      </div>

      <div className="hidden shrink-0 px-3 pt-2 lg:block">
        <NotebookDock
          workspaceId={workspaceId}
          collect={notebookCollect}
          hint="把本页的文字、公式、图表拖到此处；也可以点内容块右上角的收藏。"
        />
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside
          className={cn(
            "hidden shrink-0 flex-col border-r border-line bg-surface xl:flex",
            !outlineOpen && "xl:hidden",
          )}
          style={{ width: outlinePanel.width }}
        >
          {renderOutline()}
        </aside>
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="调整目录宽度"
          onPointerDown={outlinePanel.onHandlePointerDown}
          className={cn(
            "hidden w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-signal/25 xl:block",
            (!outlineOpen || outlinePanel.dragging) && "bg-signal/30",
          )}
        />

        {dirOpen ? (
          <div className="fixed inset-0 z-40 xl:hidden">
            <button
              type="button"
              aria-label="关闭目录"
              className="absolute inset-0 bg-ink/30"
              onClick={() => setDirOpen(false)}
            />
            <aside className="absolute inset-y-0 left-0 flex w-[86vw] max-w-xs flex-col border-r border-line bg-surface shadow-modal">
              <div className="flex items-center justify-end border-b border-line px-2 py-1.5">
                <button
                  type="button"
                  onClick={() => setDirOpen(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-sm text-muted hover:bg-surface-hover"
                  aria-label="关闭"
                >
                  <Icon name="x" size={16} />
                </button>
              </div>
              {renderOutline()}
            </aside>
          </div>
        ) : null}

        <main
          className="flex min-h-0 min-w-0 flex-1 flex-col bg-paper"
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
        >
          <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line bg-surface px-2 md:px-3">
            <div className="inline-flex shrink-0 rounded-sm border border-line bg-paper p-0.5">
              <button
                type="button"
                onClick={() => setDocView("ai")}
                aria-pressed={docView === "ai"}
                className={cn(
                  "inline-flex h-6 items-center gap-1 rounded-xs px-2 text-micro font-medium transition-colors",
                  docView === "ai"
                    ? "bg-surface text-ink shadow-sm"
                    : "text-muted hover:text-ink",
                )}
              >
                <Icon name="sparkles" size={11} />
                AI 解读
              </button>
              <button
                type="button"
                onClick={() => setDocView("source")}
                aria-pressed={docView === "source"}
                className={cn(
                  "inline-flex h-6 items-center gap-1 rounded-xs px-2 text-micro font-medium transition-colors",
                  docView === "source"
                    ? "bg-surface text-ink shadow-sm"
                    : "text-muted hover:text-ink",
                )}
              >
                <Icon name="quote" size={11} />
                原文
              </button>
            </div>
            {sourcePages.length > 0 ? (
              <button
                type="button"
                onClick={() => setDocView("source")}
                className="mono hidden h-6 items-center gap-1 rounded-full border border-line px-2 text-micro text-muted transition-colors hover:border-signal/40 hover:text-signal sm:inline-flex"
                title="跳到本页原文摘录"
              >
                <Icon name="quote" size={10} />
                源文 p.{sourcePages.join(",")}
              </button>
            ) : null}
            <span className="hidden min-w-0 truncate text-micro text-faint lg:inline">
              {deck.title}
            </span>
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              <span className="mono text-micro text-faint 2xl:hidden">
                {index + 1} / {total}
              </span>
              <button
                type="button"
                onClick={() => setAskOpen(true)}
                className="inline-flex h-7 items-center gap-1 rounded-sm border border-line px-2 text-micro font-medium text-muted hover:border-signal/40 hover:text-signal 2xl:hidden"
              >
                <Icon name="sparkles" size={11} />
                AI 问答
              </button>
            </div>
          </div>

          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
            <article className="mx-auto flex w-full max-w-[820px] flex-col px-4 py-5 md:px-7">
              <div className="border-b border-line pb-3.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full bg-iris/10 px-2 py-0.5 text-micro font-semibold text-iris">
                    {PAGE_TYPE_LABELS[page.page_type] ?? page.page_type}
                  </span>
                  <span className="mono rounded-full border border-line px-2 py-0.5 text-micro text-muted">
                    v{page.version}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-micro text-muted">
                    <Icon name="shield" size={10} />
                    证据 {page.evidence_count}
                  </span>
                  {sourcePages.length > 0 ? (
                    <span className="mono inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-micro text-muted">
                      原文 p.{sourcePages.join(",")}
                    </span>
                  ) : null}
                  <span className="hidden items-center gap-1 rounded-full bg-sage/10 px-2 py-0.5 text-micro text-sage sm:inline-flex">
                    结构化解析 | 未调用模型
                  </span>
                  <span className="mono ml-auto text-micro text-faint">
                    {index + 1} / {total}
                  </span>
                </div>
                <h1 className="mt-2 text-balance font-display text-h2 font-semibold text-ink">
                  {page.title}
                </h1>
                {page.summary ? (
                  <p className="mt-1.5 line-clamp-2 max-w-4xl text-pretty text-caption leading-6 text-muted">
                    {page.summary}
                  </p>
                ) : null}
                {page.meta?.generator ? (
                  <button
                    type="button"
                    onClick={regeneratePage}
                    disabled={regenerating}
                    className="mt-2 inline-flex items-center gap-1 rounded-xs px-1 py-0.5 text-micro text-faint hover:bg-surface-hover hover:text-signal disabled:opacity-40"
                  >
                    <Icon name="refresh" size={11} />
                    从原始解析结果重新生成本页
                  </button>
                ) : null}
              </div>

              {docView === "ai" ? (
                <div className="space-y-4 pt-4">
                  {excerpts.length > 0 ? (
                    <section className="overflow-hidden rounded-md border border-line bg-surface-subtle">
                      <button
                        type="button"
                        onClick={() => setExcerptOpen((value) => !value)}
                        aria-expanded={excerptOpen}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left"
                      >
                        <Icon name="quote" size={12} className="text-signal" />
                        <span className="text-micro font-semibold text-ink">原文摘录</span>
                        <span className="mono text-micro text-faint">
                          {excerpts.length} 段
                          {sourcePages.length > 0
                            ? ` | p.${sourcePages.join(",")}`
                            : ""}
                        </span>
                        <Icon
                          name={excerptOpen ? "chevron-up" : "chevron-down"}
                          size={13}
                          className="ml-auto text-faint"
                        />
                      </button>
                      {excerptOpen ? (
                        <div className="scroll-thin max-h-40 space-y-2 overflow-y-auto border-t border-line px-3 py-2.5">
                          {excerpts.map((item) => (
                            <div key={item.id} className="flex items-start gap-2">
                              <span className="mono mt-0.5 shrink-0 rounded-xs border border-line bg-paper px-1 py-0.5 text-micro text-muted">
                                {item.page ? `p.${item.page}` : "—"}
                              </span>
                              <p className="min-w-0 flex-1 text-micro leading-5 text-muted">
                                {item.quote || "该锚点没有可展示的文本引用。"}
                              </p>
                              <button
                                type="button"
                                onClick={() => setEvidence(item.span)}
                                className="focus-ring shrink-0 rounded-xs px-1 py-0.5 text-micro text-signal hover:bg-signal/10"
                              >
                                查看
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </section>
                  ) : null}

                  {page.blocks?.length === 0 || !page.blocks ? (
                    <div className="rounded-md border border-dashed border-line px-5 py-10 text-center">
                      <p className="text-small text-muted">本页没有内容块。</p>
                      {deck.source_id ? (
                        <button
                          type="button"
                          onClick={regenerateDeck}
                          disabled={regenerating}
                          className="mt-3 inline-flex h-9 items-center gap-2 rounded-sm bg-signal px-4 text-caption font-medium text-white disabled:opacity-50"
                        >
                          <Icon name="refresh" size={13} />
                          从原始资料重新生成整份解读
                        </button>
                      ) : null}
                    </div>
                  ) : (
                    (page.blocks ?? []).map((block) => (
                      <div key={block.id} className="group/collect relative">
                        <DeckBlock
                          block={block}
                          onSource={(span) => setEvidence(span)}
                          onZoom={(item) => setZoomBlock(item)}
                        />
                        <div className="absolute right-1.5 top-1.5 z-10 flex items-center gap-1 opacity-0 transition-opacity duration-120 focus-within:opacity-100 group-hover/collect:opacity-100">
                          <button
                            type="button"
                            draggable
                            onDragStart={(event) => {
                              event.dataTransfer.setData(
                                NOTE_DRAG_MIME,
                                JSON.stringify({ type: "page_block", id: block.id }),
                              );
                              event.dataTransfer.effectAllowed = "copy";
                            }}
                            className="inline-flex h-6 cursor-grab items-center rounded-full border border-line bg-surface px-1.5 text-micro text-muted shadow-sm hover:border-signal/50 hover:text-signal active:cursor-grabbing"
                            title="拖到智能笔记本投放区收藏"
                          >
                            ⠿
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void notebookCollect.collect({
                                type: "page_block",
                                id: block.id,
                              })
                            }
                            disabled={notebookCollect.busy}
                            className="inline-flex h-6 items-center gap-1 rounded-full border border-line bg-surface px-1.5 text-micro font-medium text-muted shadow-sm hover:border-signal/50 hover:text-signal disabled:opacity-50"
                            title="收藏到当前笔记本"
                          >
                            <Icon name="star" size={10} />
                            收藏
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              ) : (
                <div className="space-y-4 pt-4">
                  <p className="rounded-md border border-line bg-surface px-3 py-2 text-micro leading-5 text-muted">
                    原文摘录按解析页码分组，与引用页码一一对应；点「查看证据」可打开裁剪图。
                  </p>
                  {excerptGroups.length === 0 ? (
                    <div className="rounded-md border border-dashed border-line px-5 py-10 text-center">
                      <p className="text-small text-muted">本页没有可展示的原文摘录。</p>
                      <p className="mt-1 text-micro text-faint">
                        内容块未关联 source_span，或解析结果没有返回文本。
                      </p>
                    </div>
                  ) : (
                    excerptGroups.map((group) => (
                      <section
                        key={String(group.page)}
                        id={group.page ? `source-page-${group.page}` : undefined}
                        className={cn(
                          "scroll-mt-16 rounded-lg border px-3 py-3 transition-colors",
                          highlightPage === group.page
                            ? "border-amber/50 bg-amber/[0.04] ring-1 ring-amber/25"
                            : "border-line bg-surface",
                        )}
                      >
                        <div className="mb-2 flex items-center gap-2">
                          <span className="rounded-full bg-ink px-2 py-0.5 text-micro font-medium text-paper">
                            {group.page ? `原文 p.${group.page}` : "原文片段"}
                          </span>
                          <span className="mono text-micro text-faint">
                            {group.items.length} 段锚点
                          </span>
                        </div>
                        <div className="space-y-2">
                          {group.items.map((item) => (
                            <blockquote
                              key={item.id}
                              className="rounded-sm border-l-2 border-signal/40 bg-paper/60 px-3 py-2"
                            >
                              <p className="whitespace-pre-wrap text-caption leading-6 text-ink/90">
                                {item.quote || "该锚点没有可展示的文本引用。"}
                              </p>
                              <div className="mt-1.5 flex items-center gap-2">
                                {item.section ? (
                                  <span className="min-w-0 truncate text-micro text-faint">
                                    {item.section}
                                  </span>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => setEvidence(item.span)}
                                  className="ml-auto shrink-0 rounded-xs px-1 py-0.5 text-micro text-signal hover:bg-signal/10"
                                >
                                  查看证据
                                </button>
                              </div>
                            </blockquote>
                          ))}
                        </div>
                      </section>
                    ))
                  )}
                </div>
              )}
            </article>
          </div>

            <footer className="flex h-11 shrink-0 items-center justify-between gap-2 border-t border-line bg-surface px-2 md:px-3">
              <button
                type="button"
                onClick={() => goTo(index - 1)}
                disabled={index <= 0}
                className="inline-flex h-7 items-center gap-1 rounded-sm border border-line bg-surface px-2 text-micro text-ink transition hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Icon name="chevron-left" size={13} />
                <span className="hidden sm:inline">上一页</span>
              </button>
              <div className="flex min-w-0 items-center gap-2">
                <span className="hidden min-w-0 truncate text-micro text-faint md:inline">
                  {deck.title}
                </span>
                <span className="mono shrink-0 text-micro text-muted">
                  {index + 1} / {total}
                  {sourcePages.length > 0
                    ? ` | 源文 p.${sourcePages.join(",")}`
                    : ""}
                </span>
              </div>
              <button
                type="button"
                onClick={() => goTo(index + 1)}
                disabled={index >= total - 1}
                className="inline-flex h-7 items-center gap-1 rounded-sm bg-ink px-2 text-micro font-medium text-paper transition hover:bg-ink/90 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span className="hidden sm:inline">下一页</span>
                <Icon name="chevron-right" size={13} />
              </button>
            </footer>
        </main>

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="调整问答栏宽度"
          onPointerDown={askPanel.onHandlePointerDown}
          className={cn(
            "hidden w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-signal/25 2xl:block",
            (!askInline || askPanel.dragging) && "bg-signal/30",
          )}
        />
        <aside
          className={cn(
            "hidden shrink-0 border-l border-line bg-surface 2xl:flex",
            !askInline && "2xl:hidden",
          )}
          style={{ width: askPanel.width }}
        >
          <ReaderAskPanel
            workspaceId={workspaceId}
            sourceId={deck.source_id}
            sourceTitle={sourceTitle}
            currentPage={sourcePage}
            onJumpToPage={jumpToSourcePage}
          />
        </aside>
      </div>

      {askOpen ? (
        <div className="fixed inset-0 z-40 2xl:hidden">
          <button
            type="button"
            aria-label="关闭 AI 问答"
            className="absolute inset-0 bg-ink/30"
            onClick={() => setAskOpen(false)}
          />
          <aside className="absolute inset-y-0 right-0 flex w-[94vw] max-w-md flex-col border-l border-line bg-surface shadow-modal">
            <div className="flex h-10 shrink-0 items-center justify-between border-b border-line px-3">
              <span className="text-micro font-semibold text-ink">阅读器问答</span>
              <button
                type="button"
                onClick={() => setAskOpen(false)}
                className="flex h-7 w-7 items-center justify-center rounded-sm text-muted hover:bg-surface-hover"
                aria-label="关闭"
              >
                <Icon name="x" size={15} />
              </button>
            </div>
            <div className="min-h-0 flex-1">
              <ReaderAskPanel
                workspaceId={workspaceId}
                sourceId={deck.source_id}
                sourceTitle={sourceTitle}
                currentPage={sourcePage}
                onJumpToPage={(target) => {
                  jumpToSourcePage(target);
                  setAskOpen(false);
                }}
              />
            </div>
          </aside>
        </div>
      ) : null}

      {createOpen ? (
        <div className="fixed inset-0 z-[65] flex items-center justify-center bg-ink/40 p-3 md:p-8">
          <button
            type="button"
            aria-label="关闭新建解读"
            className="absolute inset-0"
            onClick={() => setCreateOpen(false)}
          />
          <div className="relative w-full max-w-lg">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="absolute -right-2 -top-2 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-line bg-surface text-muted shadow"
              aria-label="关闭"
            >
              <Icon name="x" size={15} />
            </button>
            <DeckCreatePanel
              workspaceId={workspaceId}
              sources={sources}
              initialSourceId={initialSourceId}
              compact
              onCreated={(created) => openWorkspaceUrl(created.id)}
            />
          </div>
        </div>
      ) : null}

      <EvidencePanel span={evidence} onClose={() => setEvidence(null)} />
      {commentsOpen && page ? (
        <CommentsPanel
          page={page}
          currentUserId={currentUserId}
          onClose={() => setCommentsOpen(false)}
          onCountChange={(count) =>
            setPages((items) =>
              items.map((item) =>
                item.id === page.id ? { ...item, comment_count: count } : item,
              ),
            )
          }
        />
      ) : null}
      {revisionsOpen && page ? (
        <RevisionsPanel
          page={page}
          onClose={() => setRevisionsOpen(false)}
          onRestored={(updated) => {
            setPages((items) =>
              items.map((item) => (item.id === updated.id ? updated : item)),
            );
            setNotice(`已恢复到 v${updated.version}`);
          }}
        />
      ) : null}
      {zoomBlock ? (
        <ZoomModal
          block={zoomBlock}
          onClose={() => setZoomBlock(null)}
          onEvidence={() => {
            setEvidence(zoomBlock.source_span ?? null);
            setZoomBlock(null);
          }}
        />
      ) : null}

      {notice ? (
        <div className="fixed bottom-5 left-1/2 z-[90] -translate-x-1/2 rounded-full border border-line bg-ink px-4 py-2 text-caption text-paper shadow-lg">
          {notice}
        </div>
      ) : null}
    </div>
  );
}
