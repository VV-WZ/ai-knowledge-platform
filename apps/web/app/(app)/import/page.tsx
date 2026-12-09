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

type Workspace = { id: string; name: string };

type Job = {
  id: string;
  status: string;
  stage: string | null;
  progress: number;
  error: { code?: string; message?: string } | null;
};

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

const TERMINAL = ["succeeded", "failed", "canceled"];

async function uploadFile(
  workspaceId: string,
  file: File,
  title: string,
): Promise<{ jobId: string; sourceId: string }> {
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
  const uploadUrl = init.data.upload.url.startsWith("http")
    ? init.data.upload.url
    : `/api/backend${init.data.upload.url}`;
  const put = await fetch(uploadUrl, {
    method: init.data.upload.method,
    credentials: "include",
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

  const complete = await clientApi(`/api/v1/uploads/${init.data.file.id}/complete`, {
    method: "POST",
    body: JSON.stringify({ sha256: null }),
  });
  if (!complete.ok) throw new Error(complete.error);

  const created = await clientApi<{ source: { id: string }; job: { id: string } }>(
    `/api/v1/workspaces/${workspaceId}/sources`,
    {
      method: "POST",
      body: JSON.stringify({ file_id: init.data.file.id, type: "file", title }),
    },
  );
  if (!created.ok) throw new Error(created.error);
  return { jobId: created.data.job.id, sourceId: created.data.source.id };
}

export default function ImportPage() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [link, setLink] = useState("");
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
    () => (file ? `${file.name} · ${(file.size / 1024).toFixed(1)} KB` : "支持 PDF / DOCX / PPTX / XLSX / TXT / MD"),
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

  async function poll(jobId: string, sourceId: string) {
    for (let tick = 0; tick < 180; tick += 1) {
      const job = await clientApi<Job>(`/api/v1/jobs/${jobId}`);
      if (!job.ok) throw new Error(job.error);
      setMessage(`${job.data.status} · ${job.data.stage ?? "-"} · ${job.data.progress}%`);
      if (TERMINAL.includes(job.data.status)) {
        const detail = await clientApi<SourceDetail>(`/api/v1/sources/${sourceId}`);
        if (!detail.ok) throw new Error(detail.error);
        setResult(detail.data);
        if (job.data.status !== "succeeded") {
          setError(
            job.data.error?.message ??
              detail.data.error?.message ??
              `解析${job.data.status === "canceled" ? "已取消" : "失败"}`,
          );
        }
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    setError("任务仍在运行，请稍后到资料页刷新");
  }

  async function submitFile() {
    if (!file) throw new Error("请选择文件");
    const name = title || file.name.replace(/\.[^.]+$/, "");
    const target = await ensureWorkspace(name);
    setWorkspaceId(target);
    const { jobId, sourceId } = await uploadFile(target, file, name);
    await poll(jobId, sourceId);
  }

  async function submitLink() {
    if (!link.trim().startsWith("http")) throw new Error("请输入 http(s) 链接");
    const response = await clientApi<{ source: { id: string }; job: { id: string } }>(
      "/api/v1/sources",
      {
        method: "POST",
        body: JSON.stringify({
          type: "web",
          origin_url: link.trim(),
          title: title || undefined,
          workspace_id: workspaceId || undefined,
        }),
      },
    );
    if (!response.ok) throw new Error(response.error);
    await poll(response.data.job.id, response.data.source.id);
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
        description="文件会进入私有对象存储，随后由解析任务提取正文、标题层级、图表位置与参考文献；失败会如实上报，不会伪装成功。"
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
        <div className="space-y-4">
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
                    accept=".pdf,.docx,.pptx,.xlsx,.txt,.md"
                    onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                  />
                  <span className="text-caption text-faint">{fileHint}</span>
                </label>
              </div>

              <Button
                variant="primary"
                disabled={busy || !file}
                onClick={() => run(submitFile)}
              >
                <Icon name="file" size={16} />
                上传并解析
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>导入链接</CardTitle>
                <CardDescription>抓取网页正文，并记录原始 URL 作为来源。</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 sm:flex-row">
              <input
                className="focus-ring h-9 flex-1 rounded-sm border border-line bg-surface px-3 text-sm text-ink"
                value={link}
                onChange={(event) => setLink(event.target.value)}
                placeholder="https://example.com/paper"
              />
              <Button
                variant="secondary"
                disabled={busy || !link}
                onClick={() => run(submitLink)}
              >
                <Icon name="external" size={16} />
                抓取并解析
              </Button>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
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
                  <dl className="grid grid-cols-2 gap-2 text-small">
                    <div className="rounded-sm border border-line bg-paper px-3 py-2">
                      <dt className="text-caption text-faint">解析器</dt>
                      <dd className="mono text-ink">{result.artifact?.parser ?? "—"}</dd>
                    </div>
                    <div className="rounded-sm border border-line bg-paper px-3 py-2">
                      <dt className="text-caption text-faint">页数</dt>
                      <dd className="mono text-ink">{result.artifact?.page_count ?? "—"}</dd>
                    </div>
                    <div className="rounded-sm border border-line bg-paper px-3 py-2">
                      <dt className="text-caption text-faint">证据锚点</dt>
                      <dd className="mono text-ink">{result.span_count}</dd>
                    </div>
                    <div className="rounded-sm border border-line bg-paper px-3 py-2">
                      <dt className="text-caption text-faint">解析状态</dt>
                      <dd className="mono text-ink">{result.artifact?.status ?? "—"}</dd>
                    </div>
                  </dl>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(result.artifact?.stats ?? {}).map(([key, value]) => (
                      <Badge key={key} tone="muted">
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
                  上传后会在这里展示真实解析结果：页数、图表/表格/参考文献数量与标题层级。
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
