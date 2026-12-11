import Link from "next/link";

import { Icon } from "@/components/icons";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/States";
import type { SourceDetail, SourceList } from "@/lib/contracts";
import { serverApi } from "@/lib/server-api";

export const dynamic = "force-dynamic";

const TYPE_LABELS: Record<string, string> = {
  file: "文件",
  text: "文本",
  web: "网页",
  paper_url: "论文链接",
};

export default async function SourcesLensPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const list = await serverApi<SourceList>(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/sources?limit=50`,
  );

  if (!list.ok) {
    return (
      <ErrorState
        title="资料列表加载失败"
        message={list.error}
        action={
          <a
            href={`/w/${workspaceId}/sources`}
            className="inline-flex h-9 items-center rounded-sm border border-line bg-surface px-4 text-sm text-ink hover:bg-surface-hover"
          >
            重试
          </a>
        }
      />
    );
  }

  const items = list.data.items;
  const details = await Promise.all(
    items.slice(0, 20).map((source) =>
      serverApi<SourceDetail>(`/api/v1/sources/${encodeURIComponent(source.id)}`),
    ),
  );
  const rows = items.map((source, index) => ({
    source,
    detail: details[index]?.ok ? details[index].data : null,
  }));

  return (
    <div>
      <PageHeader
        eyebrow={
          <>
            <span className="mono text-[10px] uppercase tracking-[0.18em] text-faint">
              工作区镜头
            </span>
            <span className="text-line">/</span>
            <span>资料</span>
          </>
        }
        title="资料与解析契约"
        description="这里展示工作区里真实存在的资料、解析状态与提取结果；失败会给出错误码，不会伪装成功。"
        actions={
          <>
            <Link href={`/w/${workspaceId}/overview`} className={buttonClass("secondary", "sm")}>
              <Icon name="layout" size={15} />
              返回总览
            </Link>
            <Link href="/import" className={buttonClass("primary", "sm")}>
              <Icon name="file" size={15} />
              导入资料
            </Link>
          </>
        }
      />

      {rows.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon="file"
            title="还没有资料"
            description="上传 PDF / TXT / MD，或粘贴网页链接。解析完成后即可生成解读；DOCX / PPTX / XLSX 比赛版暂不支持。"
            action={
              <Link href="/import" className={buttonClass("primary", "md")}>
                <Icon name="file" size={16} />
                去导入
              </Link>
            }
          />
        </div>
      ) : (
        <div className="mt-6 space-y-3">
          {rows.map(({ source, detail }) => {
            const artifact = detail?.artifact ?? null;
            const stats = artifact?.stats ?? {};
            const warnings = artifact?.warnings ?? [];
            const error = detail?.error ?? source.error ?? artifact?.error ?? null;
            const errorText = error ? JSON.stringify(error) : null;
            return (
              <Card key={source.id}>
                <CardHeader>
                  <div className="min-w-0">
                    <CardTitle className="truncate">{source.title}</CardTitle>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <Badge tone="muted">{TYPE_LABELS[source.type] ?? source.type}</Badge>
                      <StatusBadge status={source.status} />
                      {source.license ? <Badge tone="muted">{source.license}</Badge> : null}
                      {detail ? (
                        <span className="mono text-caption text-faint">
                          {detail.span_count} 个证据锚点
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <Link
                    href={`/w/${workspaceId}/explain?source=${encodeURIComponent(source.id)}`}
                    className={buttonClass("secondary", "sm")}
                  >
                    <Icon name="presentation" size={15} />
                    生成 / 查看解读
                  </Link>
                </CardHeader>
                <CardContent className="space-y-3">
                  {errorText ? (
                    <p className="break-words rounded-sm border border-cinnabar/30 bg-cinnabar/5 px-3 py-2 text-small text-cinnabar">
                      {errorText}
                    </p>
                  ) : null}
                  {artifact ? (
                    <>
                      <div className="grid grid-cols-2 gap-2 text-small sm:grid-cols-4">
                        <Metric label="页数" value={artifact.page_count ?? "—"} />
                        <Metric label="图表" value={metricValue(stats.figures)} />
                        <Metric label="公式" value={metricValue(stats.equations)} />
                        <Metric label="表格" value={metricValue(stats.tables)} />
                        <Metric label="参考文献" value={metricValue(stats.references)} />
                        <Metric label="标题" value={metricValue(stats.headings)} />
                        <Metric label="解析器" value={`${artifact.parser} ${artifact.parser_version}`} />
                      </div>
                      {warnings.length > 0 ? (
                        <ul className="space-y-1 border-t border-line pt-2 text-caption text-amber">
                          {warnings.slice(0, 5).map((warning, index) => {
                            const item = warning as { code?: unknown; message?: unknown };
                            return (
                              <li key={`${String(item.code)}-${index}`}>
                                {String(item.code ?? "warning")} ·{" "}
                                {String(item.message ?? JSON.stringify(warning))}
                              </li>
                            );
                          })}
                        </ul>
                      ) : null}
                    </>
                  ) : (
                    <p className="text-small text-muted">
                      暂无解析产物；若任务失败会在这里显示真实错误。
                    </p>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function metricValue(value: unknown): string | number {
  return typeof value === "number" || typeof value === "string" ? value : "—";
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-sm border border-line bg-paper px-3 py-2">
      <p className="text-caption text-faint">{label}</p>
      <p className="mono mt-0.5 truncate text-ink">{value}</p>
    </div>
  );
}
