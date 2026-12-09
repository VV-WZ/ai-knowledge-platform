import Link from "next/link";

import { BookmarkButton } from "@/components/datasets/BookmarkButton";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState } from "@/components/ui/States";
import type { Dataset } from "@/lib/contracts";
import { formatDateTime, modalityLabel, orMissing } from "@/lib/format";
import { serverApi } from "@/lib/server-api";

export const dynamic = "force-dynamic";

function Fact({
  label,
  value,
  mono = false,
  missing = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
  missing?: boolean;
}) {
  return (
    <div className="flex justify-between gap-4 border-b border-line py-2 text-small last:border-b-0">
      <dt className="shrink-0 text-faint">{label}</dt>
      <dd
        className={[
          "break-words text-right",
          missing ? "text-amber" : "text-muted",
          mono ? "mono text-[11px]" : "",
        ].join(" ")}
      >
        {value}
      </dd>
    </div>
  );
}

export default async function DatasetDetailPage({
  params,
}: {
  params: Promise<{ datasetId: string }>;
}) {
  const { datasetId } = await params;
  const result = await serverApi<Dataset>(`/api/v1/datasets/${datasetId}`);

  if (!result.ok) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8 md:px-6">
        <PageHeader
          eyebrow={
            <>
              <span className="mono text-[10px] uppercase tracking-[0.18em] text-faint">
                D 沉淀 · 自制索引
              </span>
              <span className="text-line">/</span>
              <span>数据集详情</span>
            </>
          }
          title="无法打开数据集"
        />
        <ErrorState
          className="mt-6"
          title="数据集加载失败"
          message={result.error}
          action={
            <Link href="/datasets" className={buttonClass("secondary", "sm")}>
              返回数据集目录
            </Link>
          }
        />
      </div>
    );
  }

  const dataset = result.data;
  const facts: Array<{ label: string; value: string; mono?: boolean; missing?: boolean }> = [
    { label: "来源", value: orMissing(dataset.provider) },
    { label: "任务", value: orMissing(dataset.task), missing: !dataset.task },
    {
      label: "模态",
      value:
        dataset.modalities.length > 0
          ? dataset.modalities.map(modalityLabel).join(" / ")
          : "未标注",
      missing: dataset.modalities.length === 0,
    },
    { label: "规模", value: orMissing(dataset.size), missing: !dataset.size },
    { label: "数据格式", value: orMissing(dataset.format), missing: !dataset.format },
    { label: "许可", value: orMissing(dataset.license), missing: !dataset.license },
    {
      label: "访问限制",
      value: orMissing(dataset.access_restriction),
      missing: !dataset.access_restriction,
    },
    { label: "来源更新时间", value: formatDateTime(dataset.updated_at) },
    { label: "元数据拉取时间", value: formatDateTime(dataset.fetched_at) },
    { label: "Hub ID", value: orMissing(dataset.hub_id), mono: true },
    {
      label: "下载量 / 点赞",
      value: `${dataset.downloads ?? "未标注"} / ${dataset.likes ?? "未标注"}`,
    },
  ];

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-6 md:px-6 md:py-8">
      <div className="mb-4">
        <Link
          href="/datasets"
          className="inline-flex items-center gap-1 text-caption text-muted hover:text-ink"
        >
          <Icon name="chevron-left" size={14} />
          返回数据集目录
        </Link>
      </div>

      <PageHeader
        eyebrow={
          <>
            <span className="mono text-[10px] uppercase tracking-[0.18em] text-faint">
              D 沉淀 · 自制索引
            </span>
            <span className="text-line">/</span>
            <span>数据集详情</span>
          </>
        }
        title={dataset.name}
        description={dataset.description ?? "来源未提供描述。"}
        meta={
          <>
            <Badge tone="amber">自制索引</Badge>
            {dataset.quick_experiment ? <Badge tone="signal">快速实验</Badge> : null}
            {dataset.task ? <Badge tone="iris">{dataset.task}</Badge> : <Badge>任务未标注</Badge>}
            {dataset.modalities.length > 0 ? (
              dataset.modalities.map((modality) => (
                <Badge key={modality}>{modalityLabel(modality)}</Badge>
              ))
            ) : (
              <Badge>模态未标注</Badge>
            )}
            {dataset.license ? (
              <Badge>{dataset.license}</Badge>
            ) : (
              <Badge tone="amber">许可未标注</Badge>
            )}
          </>
        }
        actions={
          <>
            <BookmarkButton
              datasetId={dataset.id}
              initialBookmarked={dataset.bookmarked}
              size="md"
            />
            {dataset.homepage_url ? (
              <a
                href={dataset.homepage_url}
                target="_blank"
                rel="noreferrer"
                className={buttonClass("primary", "md")}
              >
                <Icon name="external" size={15} />
                打开来源页
              </a>
            ) : null}
          </>
        }
      />

      <div className="mt-4 rounded-md border border-amber/25 bg-amber/5 px-4 py-3 text-small leading-6 text-muted">
        <span className="font-medium text-ink">自制索引说明：</span>
        本条记录由本系统从 Hugging Face 公开 API 拉取并缓存，只保存元数据，不托管数据文件。
        许可、访问限制、引用方式与下载入口均以来源页面为准；来源缺失的字段不会被补齐。
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <section className="rounded-md border border-line bg-surface px-5 py-5">
            <h2 className="text-h3 font-semibold text-ink">来源与访问</h2>
            <dl className="mt-3">
              <Fact label="来源平台" value={orMissing(dataset.provider)} />
              <Fact
                label="访问限制"
                value={orMissing(dataset.access_restriction)}
                missing={!dataset.access_restriction}
              />
              <Fact
                label="许可类型"
                value={orMissing(dataset.license)}
                missing={!dataset.license}
              />
              <Fact
                label="下载方式"
                value={orMissing(dataset.download_method)}
                missing={!dataset.download_method}
              />
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
              {dataset.homepage_url ? (
                <a
                  href={dataset.homepage_url}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonClass("secondary", "sm")}
                >
                  <Icon name="external" size={13} />
                  来源主页
                </a>
              ) : null}
              {dataset.download_url ? (
                <a
                  href={dataset.download_url}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonClass("secondary", "sm")}
                >
                  <Icon name="external" size={13} />
                  下载 / 文件页
                </a>
              ) : null}
              {dataset.paper_url ? (
                <a
                  href={dataset.paper_url}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonClass("secondary", "sm")}
                >
                  <Icon name="external" size={13} />
                  相关论文 / 基准页
                </a>
              ) : (
                <span className="text-caption text-faint">来源未提供相关论文链接</span>
              )}
            </div>
          </section>

          <section className="rounded-md border border-line bg-surface px-5 py-5">
            <h2 className="text-h3 font-semibold text-ink">引用方式</h2>
            <p className="mt-1 text-caption text-faint">
              以下引用格式由来源元数据拼接生成，便于标注出处。
            </p>
            <pre className="mt-3 whitespace-pre-wrap break-words rounded-sm border border-line bg-paper/60 px-3 py-3 text-small leading-6 text-muted">
              {dataset.citation ?? "来源未提供引用信息。"}
            </pre>
          </section>

          <section className="rounded-md border border-line bg-surface px-5 py-5">
            <h2 className="text-h3 font-semibold text-ink">来源标签</h2>
            {(dataset.task_categories ?? []).length > 0 || (dataset.tags ?? []).length > 0 ? (
              <div className="mt-3 space-y-3">
                {(dataset.task_categories ?? []).length > 0 ? (
                  <div>
                    <p className="text-caption text-faint">任务分类</p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {(dataset.task_categories ?? []).map((task) => (
                        <Badge key={task} tone="iris">
                          {task}
                        </Badge>
                      ))}
                    </div>
                  </div>
                ) : null}
                {(dataset.tags ?? []).length > 0 ? (
                  <div>
                    <p className="text-caption text-faint">Hugging Face 标签</p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {(dataset.tags ?? []).map((tag) => (
                        <Badge key={tag}>{tag}</Badge>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="mt-2 text-small text-muted">来源未提供标签。</p>
            )}
          </section>

          {dataset.quick_experiment ? (
            <section className="rounded-md border border-signal/25 bg-signal/5 px-5 py-4 text-small leading-6 text-muted">
              <span className="font-medium text-signal">快速实验：</span>
              {dataset.quick_experiment_reason ?? "已满足快速实验条件。"}
            </section>
          ) : dataset.quick_experiment_reason ? (
            <section className="rounded-md border border-line bg-surface px-5 py-4 text-small leading-6 text-muted">
              <span className="font-medium text-ink">未标记为快速实验的原因：</span>
              {dataset.quick_experiment_reason}
            </section>
          ) : null}
        </div>

        <aside className="space-y-4">
          <section className="rounded-md border border-line bg-surface px-5 py-5">
            <h2 className="text-h3 font-semibold text-ink">元数据</h2>
            <dl className="mt-3">
              {facts.map((fact) => (
                <Fact
                  key={fact.label}
                  label={fact.label}
                  value={fact.value}
                  mono={fact.mono}
                  missing={fact.missing}
                />
              ))}
            </dl>
          </section>

          <section className="rounded-md border border-line bg-surface px-5 py-5">
            <h2 className="text-h3 font-semibold text-ink">本地索引信息</h2>
            <dl className="mt-3">
              <Fact label="数据集 ID" value={dataset.id} mono />
              <Fact label="是否自制索引" value={dataset.is_custom ? "是" : "否"} />
              <Fact label="是否已收藏" value={dataset.bookmarked ? "是" : "否"} />
              <Fact
                label="体积（字节）"
                value={dataset.size_bytes ? dataset.size_bytes.toLocaleString("zh-CN") : "未标注"}
                missing={!dataset.size_bytes}
                mono={Boolean(dataset.size_bytes)}
              />
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
