"use client";

import { useEffect, useMemo, useState } from "react";

import { Icon } from "@/components/icons";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState } from "@/components/ui/States";
import { clientApi } from "@/lib/client-api";
import {
  MAX_PDF_PAGES,
  extractPdfText,
  extractPlainText,
  sha256Hex,
  sourceKindFor,
} from "@/lib/browser-extract";

type Workspace = { id: string; name: string };

type SourceDetail = {
  id: string;
  title: string;
  status: string;
  span_count: number;
  error: { code?: string; message?: string } | null;
  artifact: {
    parser: string;
    parser_version: string;
    status: string;
    page_count: number | null;
    stats: Record<string, number>;
    warnings: { code: string; message: string }[];
    error: { code?: string; message?: string } | null;
  } | null;
  outline: { level: number; title: string; page?: number }[];
};

/** Browser computes SHA-256; the server records it as a client-reported value. */
async function uploadFile(workspaceId: string, file: File, title: string): Promise<string> {
  const init = await clientApi<{
    file: { id: string };
    upload: { url: string; method: string; headers: Record<string, string> };
  }>(`/api/v1/workspaces/${workspaceId}/uploads`, {
    method: "POST",
    body: JSON.stringify({
      filename: file.name,
      mime: file.type || "application/octet-stream",
      size_bytes: file.size,
      purpose: "source",
    }),
  });
  if (!init.ok) throw new Error(init.error);

  // S3/Supabase presigned URLs are absolute; API-mode uploads must stay
  // same-origin so the browser never needs a hard-coded backend address.
  const isAbsoluteUpload = init.data.upload.url.startsWith("http");
  const uploadUrl = isAbsoluteUpload
    ? init.data.upload.url
    : `/api/backend${init.data.upload.url}`;
  const put = await fetch(uploadUrl, {
    method: init.data.upload.method,
    // Object storage authorizes the presigned URL itself. Sending cookies to a
    // cross-origin bucket turns the PUT into a credentialed CORS request, which
    // browsers reject when the bucket answers `Access-Control-Allow-Origin: *`.
    credentials: isAbsoluteUpload ? "omit" : "include",
    headers: init.data.upload.headers,
    body: file,
  });
  if (!put.ok) {
    let detail = `HTTP ${put.status}`;
    try {
      const payload = await put.json();
      detail = payload?.error?.message ?? detail;
    } catch {
      // keep the status text
    }
    throw new Error(`文件写入失败：${detail}`);
  }

  const sha256 = await sha256Hex(file);
  const complete = await clientApi(`/api/v1/uploads/${init.data.file.id}/complete`, {
    method: "POST",
    body: JSON.stringify({ sha256 }),
  });
  if (!complete.ok) throw new Error(complete.error);

  const created = await clientApi<{ source: { id: string }; job: null }>(
    `/api/v1/workspaces/${workspaceId}/sources`,
    {
      method: "POST",
      body: JSON.stringify({ file_id: init.data.file.id, type: "file", title }),
    },
  );
  if (!created.ok) throw new Error(created.error);
  return created.data.source.id;
}

export default function ImportPage() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("尚未开始");
  const [error, setError] = useState("");
  const [result, setResult] = useState<SourceDetail | null>(null);

  useEffect(() => {
    clientApi<Workspace[]>("/api/v1/workspaces").then((response) => {
      if (response.ok) setWorkspaces(response.data);
    });
  }, []);

  const fileHint = useMemo(
    () =>
      file
        ? `${file.name} · ${(file.size / 1024).toFixed(1)} KB`
        : "单文件上限 25 MB；支持 PDF / TXT / MD",
    [file],
  );

  async function ensureWorkspace(name: string): Promise<string> {
    if (workspaceId) return workspaceId;
    const response = await clientApi<Workspace>("/api/v1/workspaces", {
      method: "POST",
      body: JSON.stringify({ name: (name || "导入资料").slice(0, 120), template: "free" }),
    });
    if (!response.ok) throw new Error(response.error);
    return response.data.id;
  }

  async function loadDetail(sourceId: string): Promise<SourceDetail> {
    const detail = await clientApi<SourceDetail>(`/api/v1/sources/${sourceId}`);
    if (!detail.ok) throw new Error(detail.error);
    return detail.data;
  }

  async function submitFile() {
    if (!file) throw new Error("请选择文件");
    const name = title || file.name.replace(/\.[^.]+$/, "");
    const target = await ensureWorkspace(name);
    setWorkspaceId(target);
    setMessage("直传对象存储…");
    const sourceId = await uploadFile(target, file, name);
    const detail = await loadDetail(sourceId);
    setResult(detail);
    setMessage(`${detail.status} · 等待浏览器提取`);
  }

  async function extractInBrowser() {
    if (!file || !result) throw new Error("请先上传文件");
    const kind = sourceKindFor(file);
    if (!kind) {
      throw new Error("比赛版暂不支持该格式解析（仅 PDF / TXT / MD）");
    }
    setMessage(kind === "pdf" ? "浏览器提取 PDF 文本…" : "浏览器读取文本并分页…");
    const extraction =
      kind === "pdf" ? await extractPdfText(file) : await extractPlainText(file);
    if (extraction.characters === 0) {
      throw new Error(
        kind === "pdf"
          ? "PDF 未提取到文本（可能是扫描件），未写入数据库"
          : "文件未读取到文本，未写入数据库",
      );
    }
    setMessage(`提取到 ${extraction.pages.length} 页，写入数据库…`);
    const response = await clientApi<SourceDetail>(`/api/v1/sources/${result.id}/text`, {
      method: "POST",
      body: JSON.stringify({
        pages: extraction.pages,
        page_total: extraction.pageTotal,
        truncated: extraction.truncated,
        extractor_version: extraction.extractorVersion,
      }),
    });
    if (!response.ok) throw new Error(response.error);
    setResult(response.data);
    setMessage(`${response.data.status} · ${extraction.pages.length} 页 / ${extraction.characters} 字符`);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setResult(null);
    setMessage("提交中…");
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败");
      setMessage("已停止");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-6 md:px-6 md:py-8">
      <PageHeader
        eyebrow={
          <>
            <span className="mono text-[10px] uppercase tracking-[0.18em] text-faint">
              资料导入
            </span>
            <span className="text-line">/</span>
            <span>上传与解析</span>
          </>
        }
        title="导入一份真实资料"
        description="浏览器直传私有对象存储（不再经过服务端中转）；比赛版没有 Python 解析器，PDF 由浏览器 pdf.js 提取文本、TXT / MD 由浏览器读取后分页，写回数据库，状态如实记录为 pending_manual / parsed_browser。DOCX / PPTX / XLSX 当前没有浏览器端提取能力，未列入支持范围。"
        meta={
          <>
            <Badge tone="signal" dot>
              私有存储
            </Badge>
            <Badge tone="iris" dot>
              source_span 可追溯
            </Badge>
          </>
        }
      />

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(300px,1fr)]">
        <div className="min-w-0 space-y-4">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>上传文件</CardTitle>
                <CardDescription>留空工作区时会自动创建，并归入该工作区。</CardDescription>
              </div>
              <StatusBadge status={busy ? "parsing" : "ready"} />
            </CardHeader>
            <CardContent className="space-y-4">
              <label className="block space-y-1.5 text-sm">
                <span className="text-muted">工作区</span>
                <select
                  className="focus-ring h-9 w-full rounded-sm border border-line bg-surface px-3 text-sm text-ink"
                  value={workspaceId}
                  onChange={(event) => setWorkspaceId(event.target.value)}
                >
                  <option value="">自动创建新工作区</option>
                  {workspaces.map((workspace) => (
                    <option key={workspace.id} value={workspace.id}>
                      {workspace.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1.5 text-sm">
                <span className="text-muted">标题（可选）</span>
                <input
                  className="focus-ring h-9 w-full rounded-sm border border-line bg-surface px-3 text-sm text-ink"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="默认使用文件名或网页标题"
                />
              </label>

              <div className="rounded-sm border border-dashed border-line bg-paper px-4 py-4">
                <label className="flex cursor-pointer flex-col items-start gap-2 text-sm">
                  <span className="flex items-center gap-2 font-medium text-ink">
                    <Icon name="file" size={16} />
                    选择资料文件
                  </span>
                  <input
                    className="w-full text-small text-muted file:mr-3 file:rounded-sm file:border file:border-line file:bg-surface file:px-3 file:py-1.5 file:text-sm file:text-ink"
                    type="file"
                    accept=".pdf,.txt,.md"
                    onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                  />
                  <span className="text-caption text-faint">{fileHint}</span>
                  <span className="text-caption text-amber">
                    DOCX / PPTX / XLSX 比赛版暂不支持：既没有浏览器端提取能力，也不会出现在可选格式里。
                  </span>
                </label>
              </div>

              <Button
                variant="primary"
                disabled={busy || !file}
                onClick={() => run(submitFile)}
              >
                <Icon name="file" size={16} />
                直传 Storage 并登记
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>链接导入</CardTitle>
                <CardDescription>比赛版暂不支持网页抓取解析，页面不会伪造抓取结果。</CardDescription>
              </div>
              <Badge tone="amber">暂不支持</Badge>
            </CardHeader>
            <CardContent>
              <p className="text-small text-muted">
                当前只支持文件直传。PDF / TXT / MD 上传登记后可在浏览器完成提取；DOCX / PPTX / XLSX
                没有浏览器端提取能力，上传接口会直接返回「比赛版暂不支持该格式解析」，页面不再提供入口。
              </p>
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle>任务状态</CardTitle>
              <Badge tone={error ? "cinnabar" : "muted"}>{message}</Badge>
            </CardHeader>
            <CardContent>
              {error ? (
                <ErrorState title="本次导入未完成" message={error} />
              ) : result ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-[15px] font-semibold text-ink">{result.title}</h2>
                    <StatusBadge status={result.status} />
                  </div>
                  {result.status === "pending_manual" ? (
                    <div className="rounded-sm border border-amber/30 bg-amber/10 px-3 py-3 text-small text-amber">
                      <p>
                        文件已登记，服务端未解析（比赛版没有 Python 解析器），状态保持
                        pending_manual。
                      </p>
                      {file && sourceKindFor(file) ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          className="mt-2"
                          disabled={busy}
                          onClick={() => run(extractInBrowser)}
                        >
                          <Icon name="file" size={15} />
                          {sourceKindFor(file) === "pdf"
                            ? `浏览器提取 PDF 文本（前 ${MAX_PDF_PAGES} 页）`
                            : "浏览器读取文本并分页"}
                        </Button>
                      ) : (
                        <p className="mt-2 text-cinnabar">比赛版暂不支持该格式解析。</p>
                      )}
                    </div>
                  ) : null}
                  <dl className="grid grid-cols-2 gap-2 text-small">
                    <div className="min-w-0 rounded-sm border border-line bg-paper px-3 py-2">
                      <dt className="text-caption text-faint">解析器</dt>
                      <dd className="mono break-words text-ink">{result.artifact?.parser ?? "—"}</dd>
                    </div>
                    <div className="min-w-0 rounded-sm border border-line bg-paper px-3 py-2">
                      <dt className="text-caption text-faint">页数</dt>
                      <dd className="mono break-words text-ink">{result.artifact?.page_count ?? "—"}</dd>
                    </div>
                    <div className="min-w-0 rounded-sm border border-line bg-paper px-3 py-2">
                      <dt className="text-caption text-faint">证据锚点</dt>
                      <dd className="mono break-words text-ink">{result.span_count}</dd>
                    </div>
                    <div className="min-w-0 rounded-sm border border-line bg-paper px-3 py-2">
                      <dt className="text-caption text-faint">解析状态</dt>
                      <dd className="mono break-words text-ink">{result.artifact?.status ?? "—"}</dd>
                    </div>
                  </dl>
                  <div className="flex min-w-0 flex-wrap gap-1.5">
                    {Object.entries(result.artifact?.stats ?? {}).map(([key, value]) => (
                      <Badge
                        key={key}
                        tone="muted"
                        className="max-w-full whitespace-normal break-words"
                      >
                        {key}: {value}
                      </Badge>
                    ))}
                  </div>
                  {result.artifact?.warnings?.length ? (
                    <ul className="space-y-1.5 border-t border-line pt-3 text-caption text-amber">
                      {result.artifact.warnings.map((warning, index) => (
                        <li key={`${warning.code}-${index}`}>
                          {warning.code} · {warning.message}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {result.outline.length ? (
                    <ol className="max-h-64 space-y-1 overflow-y-auto scroll-thin border-t border-line pt-3 text-small">
                      {result.outline.slice(0, 20).map((item, index) => (
                        <li
                          key={`${item.title}-${index}`}
                          style={{ paddingLeft: `${(item.level - 1) * 12}px` }}
                          className="truncate text-ink"
                          title={item.title}
                        >
                          {item.title}
                          {item.page ? (
                            <span className="mono text-caption text-faint"> · p.{item.page}</span>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  ) : null}
                  {result.artifact?.error?.message ? (
                    <p className="text-caption text-cinnabar">
                      {result.artifact.error.code} · {result.artifact.error.message}
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="text-small text-muted">
                  上传后先显示 pending_manual 与直传结果；PDF / TXT / MD 点击上方按钮由浏览器提取文本，
                  成功后状态变为 parsed_browser，并展示真实页数与字符数。
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
