import Link from "next/link";

import { BookmarkButton } from "@/components/datasets/BookmarkButton";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState } from "@/components/ui/States";
import type { Dataset } from "@/lib/contracts";
import { formatDate, modalityLabel, orMissing } from "@/lib/format";
import { serverApi } from "@/lib/server-api";

export const dynamic = "force-dynamic";

const inputClass =
  "h-9 w-full rounded-sm border border-line bg-surface px-3 text-small text-ink outline-none placeholder:text-faint focus:border-signal/50 focus:ring-2 focus:ring-signal/15";

const MODALITY_OPTIONS = [
  { value: "", label: "全部模态" },
  { value: "image", label: "图像" },
  { value: "text", label: "文本" },
  { value: "video", label: "视频" },
  { value: "audio", label: "音频" },
  { value: "timeseries", label: "时序" },
  { value: "tabular", label: "表格" },
  { value: "3d", label: "3D" },
];

const UPDATED_OPTIONS = [
  { value: "", label: "不限更新时间" },
  { value: "7", label: "最近 7 天" },
  { value: "30", label: "最近 30 天" },
  { value: "90", label: "最近 90 天" },
  { value: "365", label: "最近 1 年" },
];

const SORT_OPTIONS = [
  { value: "updated", label: "按来源更新时间" },
  { value: "downloads", label: "按下载量" },
  { value: "name", label: "按名称" },
];

export default async function DatasetsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    modality?: string;
    task?: string;
    license?: string;
    quick?: string;
    bookmarked?: string;
    updated_since_days?: string;
    sort?: string;
  }>;
}) {
  const params = await searchParams;
  const q = params.q?.trim() ?? "";
  const modality = params.modality?.trim() ?? "";
  const task = params.task?.trim() ?? "";
  const license = params.license?.trim() ?? "";
  const quick = params.quick === "1" || params.quick === "on";
  const bookmarked = params.bookmarked === "1" || params.bookmarked === "on";
  const updatedSince = params.updated_since_days?.trim() ?? "";
  const sort = params.sort === "downloads" || params.sort === "name" ? params.sort : "updated";

  const search = new URLSearchParams({ limit: "100", sort });
  if (q) search.set("q", q);
  if (modality) search.set("modality", modality);
  if (task) search.set("task", task);
  if (license) search.set("license", license);
  if (quick) search.set("quick_experiment", "true");
  if (bookmarked) search.set("bookmarked", "true");
  if (updatedSince) search.set("updated_since_days", updatedSince);

  const result = await serverApi<Dataset[]>(`/api/v1/datasets?${search.toString()}`);
  const datasets = result.ok ? result.data : [];
  const hasFilter = Boolean(q || modality || task || license || quick || bookmarked || updatedSince);

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 md:px-6 md:py-8">
      <PageHeader
        eyebrow={
          <>
            <span className="mono text-[10px] uppercase tracking-[0.18em] text-faint">
              D 沉淀 · 数据集资源中心
            </span>
            <span className="text-line">/</span>
            <span>自制索引</span>
          </>
        }
        title="数据集目录"
        description="按模态、任务、许可、规模与更新时间筛选适合快速验证的数据。所有卡片均标注“自制索引”。"
        actions={
          <Link href="/workspaces" className={buttonClass("secondary", "md")}>
            <Icon name="layers" size={16} />
            回到工作区
          </Link>
        }
      />

      <div className="mt-4 rounded-md border border-amber/25 bg-amber/5 px-4 py-3 text-small leading-6 text-muted">
        <span className="font-medium text-ink">自制索引说明：</span>
        本页只聚合 Hugging Face 公开接口返回的元数据并做本地缓存，不下载、不转载数据文件；
        每张卡的许可、访问限制与引用信息均来自来源元数据，缺失时显示“未标注”，不会被补齐。
      </div>

      <form
        method="get"
        className="mt-6 grid gap-3 rounded-md border border-line bg-surface px-4 py-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
      >
        <label className="block">
          <span className="mb-1 block text-caption text-muted">关键词</span>
          <input
            name="q"
            defaultValue={q}
            placeholder="名称 / 任务 / 许可 / 描述"
            className={inputClass}
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-caption text-muted">模态</span>
          <select name="modality" defaultValue={modality} className={inputClass}>
            {MODALITY_OPTIONS.map((option) => (
              <option key={option.value || "all"} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-caption text-muted">任务</span>
          <input
            name="task"
            defaultValue={task}
            placeholder="例如 image-classification"
            className={inputClass}
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-caption text-muted">许可</span>
          <input
            name="license"
            defaultValue={license}
            placeholder="例如 mit / cc-by-4.0"
            className={inputClass}
          />
        </label>
        <div className="flex items-end">
          <button type="submit" className={buttonClass("primary", "md")}>
            <Icon name="search" size={15} />
            筛选
          </button>
        </div>

        <label className="block lg:col-span-2">
          <span className="mb-1 block text-caption text-muted">更新时间</span>
          <select
            name="updated_since_days"
            defaultValue={updatedSince}
            className={inputClass}
          >
            {UPDATED_OPTIONS.map((option) => (
              <option key={option.value || "all"} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block lg:col-span-2">
          <span className="mb-1 block text-caption text-muted">排序</span>
          <select name="sort" defaultValue={sort} className={inputClass}>
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap items-end gap-4 pb-1 lg:col-span-1">
          <label className="flex items-center gap-2 text-small text-muted">
            <input
              type="checkbox"
              name="quick"
              value="1"
              defaultChecked={quick}
              className="h-4 w-4 accent-[rgb(var(--signal-rgb))]"
            />
            快速实验
          </label>
          <label className="flex items-center gap-2 text-small text-muted">
            <input
              type="checkbox"
              name="bookmarked"
              value="1"
              defaultChecked={bookmarked}
              className="h-4 w-4 accent-[rgb(var(--signal-rgb))]"
            />
            仅收藏
          </label>
        </div>
        <div className="flex items-end">
          {hasFilter || sort !== "updated" ? (
            <Link href="/datasets" className={buttonClass("ghost", "md")}>
              清除全部
            </Link>
          ) : null}
        </div>
      </form>

      {!result.ok ? (
        <ErrorState className="mt-6" title="数据集加载失败" message={result.error} />
      ) : datasets.length === 0 ? (
        <EmptyState
          className="mt-6"
          icon="database"
          title="数据集目录没有匹配结果"
          description={
            hasFilter
              ? "当前筛选条件下没有真实结果。可以清除筛选后再试，本页不会填充示例数据。"
              : "数据库中还没有数据集元数据。运行同步脚本从 Hugging Face 公开接口拉取后，这里会显示真实结果。"
          }
          action={
            hasFilter ? (
              <Link href="/datasets" className={buttonClass("secondary", "sm")}>
                清除筛选
              </Link>
            ) : (
              <Link href="/settings#readiness" className={buttonClass("secondary", "sm")}>
                查看就绪矩阵
              </Link>
            )
          }
          hint="同步命令：.venv\\Scripts\\python.exe scripts\\datasets\\sync_huggingface.py"
        />
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-caption text-faint">
            <span>共 {datasets.length} 条真实索引结果</span>
            <span>数据来源：Hugging Face 公开 API · 文件不托管在本系统</span>
          </div>
          <div className="mt-3 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {datasets.map((dataset) => (
              <article
                key={dataset.id}
                className="flex flex-col rounded-md border border-line bg-surface px-4 py-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-[15px] font-semibold leading-5 text-ink">
                      <Link href={`/datasets/${dataset.id}`} className="hover:underline">
                        {dataset.name}
                      </Link>
                    </h2>
                    <p className="mt-1 line-clamp-2 text-caption leading-5 text-muted">
                      {dataset.description ?? "来源未提供描述"}
                    </p>
                  </div>
                  <BookmarkButton
                    datasetId={dataset.id}
                    initialBookmarked={dataset.bookmarked}
                  />
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  <Badge tone="amber">自制索引</Badge>
                  {dataset.quick_experiment ? (
                    <Badge tone="signal">快速实验</Badge>
                  ) : null}
                  {dataset.task ? (
                    <Badge tone="iris">{dataset.task}</Badge>
                  ) : (
                    <Badge>任务未标注</Badge>
                  )}
                  {dataset.modalities.length > 0 ? (
                    dataset.modalities.map((modality) => (
                      <Badge key={modality}>{modalityLabel(modality)}</Badge>
                    ))
                  ) : (
                    <Badge>模态未标注</Badge>
                  )}
                </div>

                <dl className="mt-3 space-y-1 text-caption">
                  <div className="flex justify-between gap-3">
                    <dt className="text-faint">许可</dt>
                    <dd className={dataset.license ? "text-muted" : "text-amber"}>
                      {orMissing(dataset.license)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-faint">访问限制</dt>
                    <dd className="text-muted">{orMissing(dataset.access_restriction)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-faint">规模 / 格式</dt>
                    <dd className="text-right text-muted">
                      {orMissing(dataset.size)}
                      {dataset.format ? ` · ${dataset.format}` : " · 格式未标注"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-faint">来源更新</dt>
                    <dd className="mono text-muted">{formatDate(dataset.updated_at)}</dd>
                  </div>
                </dl>

                <div className="mt-auto flex flex-wrap gap-2 border-t border-line pt-3 text-caption">
                  <Link
                    href={`/datasets/${dataset.id}`}
                    className="inline-flex items-center gap-1 text-ink hover:underline"
                  >
                    详情 <Icon name="chevron-right" size={12} />
                  </Link>
                  {dataset.homepage_url ? (
                    <a
                      href={dataset.homepage_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-signal hover:underline"
                    >
                      来源主页 <Icon name="external" size={12} />
                    </a>
                  ) : null}
                  {dataset.download_url ? (
                    <a
                      href={dataset.download_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-signal hover:underline"
                    >
                      下载 / 文件页 <Icon name="external" size={12} />
                    </a>
                  ) : null}
                  {dataset.paper_url ? (
                    <a
                      href={dataset.paper_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-signal hover:underline"
                    >
                      相关论文 <Icon name="external" size={12} />
                    </a>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
