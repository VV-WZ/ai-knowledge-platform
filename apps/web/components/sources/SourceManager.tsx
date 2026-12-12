"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { DragEvent, useEffect, useMemo, useRef, useState } from "react";

import { Icon } from "@/components/icons";
import { StatusBadge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import {
  extractPdfText,
  extractPlainText,
  sha256Hex,
  sourceKindFor,
} from "@/lib/browser-extract";
import { cn } from "@/lib/cn";
import { clientApi } from "@/lib/client-api";
import type { SourceSummary } from "@/lib/contracts";

export type SourceProgress = {
  deckId: string;
  deckTitle: string;
  percent: number;
  pageIndex: number;
  pageTotal: number;
};

type UploadItem = {
  id: string;
  name: string;
  size: number;
  progress: number;
  stage: "queued" | "uploading" | "parsing" | "done" | "error";
  message: string;
};

const STATUS_GROUPS = [
  { key: "all", label: "全部" },
  { key: "ready", label: "已解析" },
  { key: "processing", label: "解析中" },
  { key: "failed", label: "失败" },
  { key: "pending", label: "待解析" },
] as const;

const SORTS = [
  { key: "newest", label: "最近上传" },
  { key: "oldest", label: "最早上传" },
  { key: "name", label: "标题 A-Z" },
  { key: "size", label: "大小从大到小" },
] as const;

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

function statGroup(status: string): (typeof STATUS_GROUPS)[number]["key"] {
  if (status === "ready" || status === "parsed_browser") return "ready";
  if (["parsing", "queued", "indexing"].includes(status)) return "processing";
  if (["failed", "error"].includes(status)) return "failed";
  return "pending";
}

function readMeta(source: SourceSummary): {
  size: number | null;
  filename: string | null;
  mime: string | null;
} {
  const meta = source.meta as Record<string, unknown> | undefined;
  const imported = meta?.import as Record<string, unknown> | undefined;
  const size = imported?.size_bytes;
  const filename = imported?.filename;
  const mime = imported?.mime;
  return {
    size: typeof size === "number" && Number.isFinite(size) ? size : null,
    filename: typeof filename === "string" ? filename : null,
    mime: typeof mime === "string" ? mime : null,
  };
}

function extensionOf(source: SourceSummary): string {
  const meta = readMeta(source);
  const name = meta.filename ?? source.title;
  const match = name.match(/\.([a-z0-9]+)$/i);
  if (match) return match[1].toUpperCase();
  if (meta.mime === "application/pdf") return "PDF";
  return source.type === "file" ? "文件" : source.type.toUpperCase();
}

const INDEX_LABELS: Record<string, string> = {
  none: "未建立索引",
  ready: "已索引",
  partial: "部分索引",
  indexing: "索引中",
  failed: "索引失败",
};

const STATUS_LABELS: Record<string, string> = {
  ready: "已就绪",
  parsed_browser: "浏览器已解析",
  partial: "部分解析",
  pending_manual: "待解析",
  queued: "排队中",
  parsing: "解析中",
  failed: "解析失败",
  error: "解析失败",
};

function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

function formatBytes(value: number | null): string {
  if (value == null) return "—";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function coverTone(kind: string): string {
  if (kind === "PDF") return "from-cinnabar/15 to-cinnabar/5 text-cinnabar border-cinnabar/25";
  if (kind === "MD") return "from-iris/15 to-iris/5 text-iris border-iris/25";
  if (kind === "TXT") return "from-signal/15 to-signal/5 text-signal border-signal/25";
  return "from-line to-surface text-muted border-line";
}

async function uploadOne(
  workspaceId: string,
  file: File,
  onStage: (stage: UploadItem["stage"], progress: number, message: string) => void,
): Promise<void> {
  onStage("uploading", 2, "准备直传…");
  const init = await clientApi<{
    file: { id: string };
    upload: { url: string; method: string; headers: Record<string, string> };
  }>(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/uploads`, {
    method: "POST",
    body: JSON.stringify({
      filename: file.name,
      mime: file.type || "application/octet-stream",
      size_bytes: file.size,
      purpose: "source",
    }),
  });
  if (!init.ok) throw new Error(init.error);

  const isAbsolute = init.data.upload.url.startsWith("http");
  const uploadUrl = isAbsolute ? init.data.upload.url : `/api/backend${init.data.upload.url}`;
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(init.data.upload.method, uploadUrl);
    xhr.withCredentials = !isAbsolute;
    for (const [key, value] of Object.entries(init.data.upload.headers ?? {})) {
      xhr.setRequestHeader(key, value);
    }
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      const percent = Math.max(2, Math.min(90, Math.round((event.loaded / event.total) * 90)));
      onStage("uploading", percent, `上传中 ${percent}%`);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onStage("uploading", 90, "文件已写入私有存储");
        resolve();
      } else {
        reject(new Error(`文件写入失败：HTTP ${xhr.status}`));
      }
    };
    xhr.onerror = () => reject(new Error("文件写入失败：网络中断"));
    xhr.onabort = () => reject(new Error("上传已取消"));
    xhr.send(file);
  });

  onStage("parsing", 92, "校验文件指纹…");
  const sha256 = await sha256Hex(file);
  const complete = await clientApi(`/api/v1/uploads/${init.data.file.id}/complete`, {
    method: "POST",
    body: JSON.stringify({ sha256 }),
  });
  if (!complete.ok) throw new Error(complete.error);

  const created = await clientApi<{ source: { id: string } }>(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/sources`,
    {
      method: "POST",
      body: JSON.stringify({
        file_id: init.data.file.id,
        type: "file",
        title: file.name.replace(/\.[^.]+$/, ""),
      }),
    },
  );
  if (!created.ok) throw new Error(created.error);

  const kind = sourceKindFor(file);
  if (!kind) throw new Error("已上传，但该格式没有浏览器端解析能力（仅 PDF / TXT / MD）");

  onStage("parsing", 95, kind === "pdf" ? "浏览器提取 PDF 文本…" : "读取文本并分页…");
  const extraction = kind === "pdf" ? await extractPdfText(file) : await extractPlainText(file);
  if (extraction.characters === 0) {
    throw new Error(
      kind === "pdf"
        ? "已上传，但 PDF 未提取到文本（可能是扫描件），未写入解析结果"
        : "已上传，但没有读取到文本，未写入解析结果",
    );
  }
  const written = await clientApi(`/api/v1/sources/${created.data.source.id}/text`, {
    method: "POST",
    body: JSON.stringify({
      pages: extraction.pages,
      page_total: extraction.pageTotal,
      truncated: extraction.truncated,
      extractor_version: extraction.extractorVersion,
    }),
  });
  if (!written.ok) throw new Error(written.error);
  onStage("done", 100, `已解析 ${extraction.pages.length} 页 | ${extraction.characters} 字符`);
}

export function SourceManager({
  workspaceId,
  workspaceName,
  initialSources,
  progressBySource,
}: {
  workspaceId: string;
  workspaceName: string;
  initialSources: SourceSummary[];
  progressBySource: Record<string, SourceProgress | null>;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const sortRef = useRef<HTMLDetailsElement | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<(typeof STATUS_GROUPS)[number]["key"]>("all");
  const [sort, setSort] = useState<(typeof SORTS)[number]["key"]>("newest");
  const [view, setView] = useState<"card" | "table">("card");
  const [dragActive, setDragActive] = useState(false);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [pageError, setPageError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<SourceSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [sources, setSources] = useState<SourceSummary[]>(initialSources);
  useEffect(() => {
    setSources(initialSources);
  }, [initialSources]);
  const stats = useMemo(() => {
    let ready = 0;
    let failed = 0;
    let bytes = 0;
    let reading = 0;
    for (const source of sources) {
      if (statGroup(source.status) === "ready") ready += 1;
      if (statGroup(source.status) === "failed") failed += 1;
      const size = readMeta(source).size;
      if (size) bytes += size;
      const progress = progressBySource[source.id];
      if (progress && progress.percent > 0 && progress.percent < 100) reading += 1;
    }
    return { ready, failed, bytes, reading };
  }, [progressBySource, sources]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = sources.filter((source) => {
      if (status !== "all" && statGroup(source.status) !== status) return false;
      if (!needle) return true;
      const meta = readMeta(source);
      return (
        source.title.toLowerCase().includes(needle) ||
        (meta.filename ?? "").toLowerCase().includes(needle) ||
        source.type.toLowerCase().includes(needle)
      );
    });
    return filtered.sort((a, b) => {
      if (sort === "name") return a.title.localeCompare(b.title, "zh-CN");
      if (sort === "size") {
        return (readMeta(b).size ?? 0) - (readMeta(a).size ?? 0);
      }
      const left = new Date(a.created_at).getTime();
      const right = new Date(b.created_at).getTime();
      return sort === "oldest" ? left - right : right - left;
    });
  }, [query, sort, sources, status]);

  const effectiveView = view === "card" && visible.length >= 3 ? "card" : "table";

  function patchUpload(id: string, patch: Partial<UploadItem>) {
    setUploads((items) => items.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  async function handleFiles(files: File[]) {
    if (files.length === 0) return;
    setPageError("");
    const next: UploadItem[] = files.map((file) => ({
      id: crypto.randomUUID(),
      name: file.name,
      size: file.size,
      progress: 0,
      stage: "queued",
      message: "等待上传",
    }));
    setUploads((items) => [...next, ...items]);

    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      const item = next[i];
      if (file.size > MAX_UPLOAD_BYTES) {
        patchUpload(item.id, { stage: "error", message: "超过 25 MB 上限，未上传" });
        continue;
      }
      if (!sourceKindFor(file)) {
        patchUpload(item.id, {
          stage: "error",
          message: "不支持的格式：仅 PDF / TXT / MD",
        });
        continue;
      }
      try {
        await uploadOne(workspaceId, file, (stage, progress, message) =>
          patchUpload(item.id, { stage, progress, message }),
        );
      } catch (error) {
        patchUpload(item.id, {
          stage: "error",
          message: error instanceof Error ? error.message : "上传失败",
        });
      }
      router.refresh();
    }
    window.setTimeout(() => {
      setUploads((items) => items.filter((item) => item.stage !== "done"));
    }, 6000);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragActive(false);
    void handleFiles(Array.from(event.dataTransfer.files ?? []));
  }

  async function removeSource() {
    if (!deleteTarget) return;
    setDeleting(true);
    const response = await clientApi(`/api/v1/sources/${encodeURIComponent(deleteTarget.id)}`, {
      method: "DELETE",
    });
    setDeleting(false);
    if (!response.ok) {
      setPageError(`删除失败：${response.error}`);
      return;
    }
    const removedId = deleteTarget.id;
    setDeleteTarget(null);
    // Drop the row locally so the card, the "资料总数" counter and the empty
    // state react immediately; DELETE already returned 204. The refresh below
    // only reconciles server state and no longer gates the visible removal.
    setSources((items) => items.filter((item) => item.id !== removedId));
    router.refresh();
  }

  function sourceHref(source: SourceSummary): string {
    const progress = progressBySource[source.id];
    return progress
      ? `/w/${workspaceId}/explain?deck=${progress.deckId}`
      : `/w/${workspaceId}/explain?source=${source.id}`;
  }

  function renderMenu(source: SourceSummary) {
    if (menuId !== source.id) return null;
    return (
      <>
        <button
          type="button"
          aria-label="关闭菜单"
          className="fixed inset-0 z-30 cursor-default"
          onClick={() => setMenuId(null)}
        />
        <div className="absolute right-1 top-8 z-40 w-44 overflow-hidden rounded-md border border-line bg-surface py-1 shadow-lg">
          <Link
            href={sourceHref(source)}
            className="flex items-center gap-2 px-3 py-1.5 text-micro text-ink hover:bg-surface-hover"
            onClick={() => setMenuId(null)}
          >
            <Icon name="presentation" size={13} />
            {progressBySource[source.id] ? "继续阅读" : "生成解读"}
          </Link>
          <a
            href={`/api/backend/api/v1/sources/${source.id}/download`}
            className="flex items-center gap-2 px-3 py-1.5 text-micro text-ink hover:bg-surface-hover"
            onClick={() => setMenuId(null)}
          >
            <Icon name="download" size={13} />
            下载原文
          </a>
          <Link
            href={`/w/${workspaceId}/ask`}
            className="flex items-center gap-2 px-3 py-1.5 text-micro text-ink hover:bg-surface-hover"
            onClick={() => setMenuId(null)}
          >
            <Icon name="sparkles" size={13} />
            去问答
          </Link>
          <button
            type="button"
            onClick={() => {
              setMenuId(null);
              setDeleteTarget(source);
            }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-micro text-cinnabar hover:bg-cinnabar/5"
          >
            <Icon name="trash" size={13} />
            删除资料
          </button>
        </div>
      </>
    );
  }

  return (
    <div
      className="relative mx-auto max-w-[1400px] px-4 py-5 md:px-6"
      onDragOver={(event) => {
        event.preventDefault();
        if (event.dataTransfer.types.includes("Files")) setDragActive(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node)) return;
        setDragActive(false);
      }}
      onDrop={onDrop}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-h2 font-semibold text-ink">资料管理</h1>
            <span className="rounded-full border border-line bg-surface px-2 py-0.5 text-micro text-muted">
              {workspaceName}
            </span>
          </div>
          <p className="mt-1 text-caption leading-5 text-muted">
            上传、解析与阅读进度都来自真实接口；解析失败会保留原因，不会静默重试。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-sm border border-line bg-surface p-0.5">
            {(["card", "table"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setView(mode)}
                aria-pressed={effectiveView === mode}
                className={cn(
                  "inline-flex h-8 items-center gap-1 rounded-xs px-2 text-micro font-medium transition-colors",
                  effectiveView === mode ? "bg-ink text-paper" : "text-muted hover:text-ink",
                )}
              >
                <Icon name={mode === "card" ? "columns" : "list"} size={12} />
                {mode === "card" ? "卡片" : "表格"}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className={buttonClass("primary", "md")}
          >
            <Icon name="upload" size={15} />
            上传资料
          </button>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
            className="hidden"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              void handleFiles(files);
            }}
          />
        </div>
      </div>

      <dl className="mt-4 flex flex-wrap items-center gap-x-8 gap-y-3 border-y border-line py-3">
        {[
          { label: "资料总数", value: String(sources.length), icon: "file-text" as const },
          { label: "已解析", value: String(stats.ready), icon: "check-circle" as const },
          { label: "阅读中", value: String(stats.reading), icon: "book-open" as const },
          {
            label: "占用空间",
            value: formatBytes(stats.bytes),
            icon: "database" as const,
          },
        ].map((item) => (
          <div key={item.label} className="flex items-center gap-2">
            <Icon name={item.icon} size={14} className="text-faint" />
            <div>
              <dt className="text-caption text-faint">{item.label}</dt>
              <dd className="mono text-small font-medium text-ink">{item.value}</dd>
            </div>
          </div>
        ))}
      </dl>

      <div className="mt-4 flex flex-col gap-2 rounded-lg border border-line bg-surface px-3 py-2.5 lg:flex-row lg:items-center">
        <label className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-sm border border-line bg-paper/60 px-2">
          <Icon name="search" size={13} className="shrink-0 text-faint" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索标题、文件名或类型"
            className="min-w-0 flex-1 bg-transparent text-caption text-ink outline-none placeholder:text-faint"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="text-micro text-faint hover:text-ink"
            >
              清空
            </button>
          ) : null}
        </label>
        <div className="scroll-thin flex items-center gap-1 overflow-x-auto">
          {STATUS_GROUPS.map((group) => (
            <button
              key={group.key}
              type="button"
              onClick={() => setStatus(group.key)}
              aria-pressed={status === group.key}
              className={cn(
                "inline-flex h-8 shrink-0 items-center gap-1 rounded-sm border px-2.5 text-micro font-medium transition-colors focus-ring",
                status === group.key
                  ? "border-ink bg-ink text-paper"
                  : "border-line bg-surface text-muted hover:text-ink",
              )}
            >
              {group.label}
              <span className="mono opacity-70">
                {group.key === "all"
                  ? sources.length
                  : sources.filter((source) => statGroup(source.status) === group.key).length}
              </span>
            </button>
          ))}
        </div>
        <details ref={sortRef} className="relative shrink-0">
          <summary className="focus-ring flex h-8 cursor-pointer list-none items-center gap-1.5 rounded-sm border border-line bg-surface px-2 text-micro text-ink [&::-webkit-details-marker]:hidden">
            <Icon name="sort" size={12} className="text-faint" />
            <span>{SORTS.find((option) => option.key === sort)?.label}</span>
            <Icon name="chevron-down" size={12} className="text-faint" />
          </summary>
          <div className="absolute right-0 z-20 mt-1 w-36 rounded-md border border-line bg-surface p-1 shadow-pop">
            {SORTS.map((option) => (
              <button
                key={option.key}
                type="button"
                aria-pressed={sort === option.key}
                onClick={() => {
                  setSort(option.key);
                  sortRef.current?.removeAttribute("open");
                }}
                className={cn(
                  "flex w-full items-center justify-between rounded-xs px-2 py-1.5 text-left text-micro transition-colors",
                  sort === option.key
                    ? "bg-primary-soft font-medium text-primary"
                    : "text-muted hover:bg-surface-hover hover:text-ink",
                )}
              >
                {option.label}
                {sort === option.key ? <Icon name="check" size={12} /> : null}
              </button>
            ))}
          </div>
        </details>
      </div>

      {pageError ? (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-md border border-cinnabar/30 bg-cinnabar/5 px-3 py-2 text-micro text-cinnabar">
          <span>{pageError}</span>
          <button type="button" onClick={() => setPageError("")} className="text-cinnabar/70">
            关闭
          </button>
        </div>
      ) : null}

      {visible.length === 0 ? (
        <div className="mt-4 rounded-lg border border-dashed border-line bg-surface/60 px-6 py-14 text-center">
          <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-surface-hover text-faint">
            <Icon name="file-text" size={18} />
          </span>
          <p className="mt-3 text-small font-medium text-ink">
            {sources.length === 0 ? "还没有资料" : "没有符合筛选条件的资料"}
          </p>
          <p className="mt-1 text-micro text-muted">
            {sources.length === 0
              ? "把 PDF / TXT / MD 拖进页面，或点右上角上传。"
              : "试试清空搜索或切换状态筛选。"}
          </p>
          {sources.length === 0 ? (
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className={cn(buttonClass("secondary", "sm"), "mt-3")}
            >
              <Icon name="upload" size={13} />
              选择文件
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setStatus("all");
              }}
              className={cn(buttonClass("primary", "sm"), "mt-3")}
            >
              清空筛选
            </button>
          )}
        </div>
      ) : effectiveView === "card" ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((source) => {
            const meta = readMeta(source);
            const progress = progressBySource[source.id];
            const kind = extensionOf(source);
            return (
              <article
                key={source.id}
                className="relative flex min-w-0 flex-col overflow-hidden rounded-lg border border-line bg-surface transition-shadow hover:shadow-sm"
              >
                <div className="flex min-w-0 gap-3 p-3">
                  <div
                    className={cn(
                      "flex h-[76px] w-[56px] shrink-0 flex-col items-center justify-center gap-1 rounded-sm border bg-gradient-to-b",
                      coverTone(kind),
                    )}
                  >
                    <Icon name="file-text" size={16} />
                    <span className="mono text-micro font-semibold ">{kind}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-1">
                      <h3 className="line-clamp-2 flex-1 text-small font-semibold leading-5 text-ink">
                        {source.title}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setMenuId(menuId === source.id ? null : source.id)}
                        className="focus-ring flex h-10 w-10 shrink-0 items-center justify-center rounded-sm text-faint hover:bg-surface-hover hover:text-ink md:h-8 md:w-8"
                        aria-label="资料操作"
                      >
                        <Icon name="dots" size={14} />
                      </button>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      <StatusBadge status={source.status} />
                      <span className="mono rounded-full border border-line px-1.5 py-0.5 text-micro text-muted">
                        {formatBytes(meta.size)}
                      </span>
                      {source.index_status !== "ready" ? (
                        <span className="text-micro text-faint">
                          {INDEX_LABELS[source.index_status] ?? source.index_status}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1.5 truncate text-micro text-faint">
                      {formatDate(source.created_at)} | {workspaceName}
                    </p>
                  </div>
                </div>
                <div className="mt-auto border-t border-line px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-micro text-faint">
                      {progress
                        ? `阅读进度 | 第 ${progress.pageIndex + 1}/${progress.pageTotal} 页`
                        : "阅读进度"}
                    </span>
                    <span className="mono text-micro text-muted">
                      {progress ? `${progress.percent}%` : "未开始"}
                    </span>
                  </div>
                  <div className="mt-1">
                    <ProgressBar value={progress?.percent ?? 0} showValue={false} />
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <Link
                      href={sourceHref(source)}
                      className={cn(buttonClass("secondary", "sm"), "flex-1")}
                    >
                      <Icon name="book-open" size={13} />
                      {progress ? "继续阅读" : "生成解读"}
                    </Link>
                    <a
                      href={`/api/backend/api/v1/sources/${source.id}/download`}
                      className="focus-ring inline-flex h-8 w-8 items-center justify-center rounded-sm text-muted hover:bg-surface-hover hover:text-ink"
                      title="下载原文"
                      aria-label="下载原文"
                    >
                      <Icon name="download" size={13} />
                    </a>
                  </div>
                </div>
                {renderMenu(source)}
              </article>
            );
          })}
        </div>
      ) : (
        <div className="mt-4">
          <Table>
            <THead>
              <TR>
                <TH>资料</TH>
                <TH className="hidden sm:table-cell">类型</TH>
                <TH className="hidden md:table-cell">大小</TH>
                <TH>状态</TH>
                <TH className="hidden lg:table-cell">上传时间</TH>
                <TH className="hidden xl:table-cell">工作区</TH>
                <TH>阅读进度</TH>
                <TH className="text-right">操作</TH>
              </TR>
            </THead>
            <TBody>
              {visible.map((source) => {
                const meta = readMeta(source);
                const progress = progressBySource[source.id];
                const kind = extensionOf(source);
                return (
                  <TR key={source.id}>
                    <TD>
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={cn(
                            "mono flex h-9 w-7 shrink-0 items-center justify-center rounded-xs border bg-gradient-to-b text-micro font-semibold",
                            coverTone(kind),
                          )}
                        >
                          {kind}
                        </span>
                        <div className="min-w-0">
                          <p className="line-clamp-1 text-caption font-medium text-ink">
                            {source.title}
                          </p>
                          <p className="mono text-micro text-faint">
                            {meta.filename ?? "file"}
                          </p>
                        </div>
                      </div>
                    </TD>
                    <TD className="hidden sm:table-cell">
                      <span className="text-micro text-muted">{kind}</span>
                    </TD>
                    <TD className="mono hidden md:table-cell text-micro text-muted">
                      {formatBytes(meta.size)}
                    </TD>
                    <TD>
                      <span title={statusLabel(source.status)}>
                        <StatusBadge status={source.status} />
                      </span>
                    </TD>
                    <TD className="hidden whitespace-nowrap text-micro text-muted lg:table-cell">
                      {formatDate(source.created_at)}
                    </TD>
                    <TD className="hidden xl:table-cell text-micro text-muted">
                      {workspaceName}
                    </TD>
                    <TD>
                      <div className="w-24">
                        <div className="flex items-center justify-between text-micro text-faint">
                          <span>{progress ? `${progress.pageIndex + 1}/${progress.pageTotal}` : "未开始"}</span>
                          <span className="mono">{progress ? `${progress.percent}%` : "—"}</span>
                        </div>
                        <ProgressBar value={progress?.percent ?? 0} showValue={false} className="mt-1" />
                      </div>
                    </TD>
                    <TD>
                      <div className="flex items-center justify-end gap-1">
                        <Link
                          href={sourceHref(source)}
                          className={buttonClass("secondary", "sm")}
                        >
                          <Icon name="book-open" size={13} />
                          阅读
                        </Link>
                        <a
                          href={`/api/backend/api/v1/sources/${source.id}/download`}
                          className="focus-ring flex h-8 w-8 items-center justify-center rounded-sm text-muted hover:bg-surface-hover hover:text-ink"
                          title="下载"
                          aria-label="下载原文"
                        >
                          <Icon name="download" size={13} />
                        </a>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(source)}
                          className="focus-ring flex h-8 w-8 items-center justify-center rounded-sm text-muted hover:bg-cinnabar/10 hover:text-cinnabar"
                          title="删除"
                          aria-label="删除资料"
                        >
                          <Icon name="trash" size={13} />
                        </button>
                      </div>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-line bg-surface/50 px-3 py-2.5 text-micro text-faint">
        <span className="inline-flex items-center gap-1.5">
          <Icon name="upload" size={12} />
          拖拽 PDF / TXT / MD 到页面任意位置即可上传，进度实时显示。
        </span>
        <span>当前视图 {visible.length} / {sources.length} 份</span>
      </div>

      {dragActive ? (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-6">
          <div className="flex w-full max-w-lg flex-col items-center rounded-xl border-2 border-dashed border-signal bg-surface px-8 py-12 text-center">
            <Icon name="upload" size={26} className="text-signal" />
            <p className="mt-3 text-body font-semibold text-ink">松开以上传资料</p>
          </div>
        </div>
      ) : null}

      {uploads.length > 0 ? (
        <div className="fixed bottom-4 right-4 z-50 w-[min(360px,calc(100vw-2rem))] overflow-hidden rounded-lg bg-surface shadow-modal">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <span className="text-micro font-semibold text-ink">
              上传队列 | {uploads.filter((item) => item.stage !== "done").length} 个进行中
            </span>
            <button
              type="button"
              onClick={() => setUploads((items) => items.filter((item) => item.stage !== "done"))}
              className="text-micro text-faint hover:text-ink"
            >
              收起已完成
            </button>
          </div>
          <div className="scroll-thin max-h-56 space-y-2 overflow-y-auto px-3 py-2">
            {uploads.map((item) => (
              <div key={item.id} className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-micro text-ink">{item.name}</span>
                  <span
                    className={cn(
                      "shrink-0 text-micro",
                      item.stage === "error" ? "text-cinnabar" : item.stage === "done" ? "text-sage" : "text-faint",
                    )}
                  >
                    {item.message}
                  </span>
                </div>
                <ProgressBar
                  value={item.progress}
                  showValue={false}
                  tone={item.stage === "error" ? "cinnabar" : item.stage === "done" ? "sage" : "signal"}
                />
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {deleteTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="取消删除"
            className="absolute inset-0 bg-ink/35"
            onClick={() => setDeleteTarget(null)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-source-title"
            className="relative w-full max-w-sm rounded-lg bg-surface p-4 shadow-modal"
          >
            <h2 id="delete-source-title" className="text-small font-semibold text-ink">
              删除这份资料？
            </h2>
            <p className="mt-1.5 text-micro leading-5 text-muted">
              “{deleteTarget.title}”及其解析分页、解读与引用会一并删除。此操作不可撤销。
            </p>
            <div className="mt-3 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className={buttonClass("secondary", "sm")}
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void removeSource()}
                disabled={deleting}
                className={buttonClass("danger", "sm")}
              >
                <Icon name="trash" size={13} />
                {deleting ? "删除中" : "确认删除"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
