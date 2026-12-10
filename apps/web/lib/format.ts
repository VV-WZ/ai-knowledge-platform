import type { ActivityItem, WorkspaceTemplate } from "@/lib/contracts";

const dateTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const dateFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return dateTimeFormatter.format(date).replace(/\//g, "-");
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return dateFormatter.format(date).replace(/\//g, "-");
}

export const TEMPLATE_LABELS: Record<WorkspaceTemplate, string> = {
  paper: "论文",
  textbook: "教材",
  product: "产品",
  device: "设备",
  free: "自由",
  custom: "自定义",
};

export function templateLabel(template: string | null | undefined): string {
  if (!template) return "未知模板";
  return TEMPLATE_LABELS[template as WorkspaceTemplate] ?? template;
}

export const ACTIVITY_LABELS: Record<string, string> = {
  page: "解读页",
  qa_thread: "问答线程",
  mindmap: "思维导图",
  notebook: "笔记本",
};

export function activityLabel(kind: string): string {
  return ACTIVITY_LABELS[kind] ?? kind;
}

export function activityHref(item: ActivityItem): string {
  const base = `/w/${item.workspace_id}`;
  switch (item.kind) {
    case "page":
      return `${base}/explain?page=${item.id}`;
    case "qa_thread":
      return `${base}/ask`;
    case "mindmap":
      return `${base}/map`;
    case "notebook":
      return `${base}/notes`;
    default:
      return `${base}/overview`;
  }
}

export function initials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  const latin = trimmed.match(/[A-Za-z0-9]/g);
  if (latin && latin.length > 0) {
    return latin.slice(0, 2).join("").toUpperCase();
  }
  return trimmed.slice(0, 2);
}

export function pipelineLabel(value: string): string {
  switch (value) {
    case "ready":
      return "已完成";
    case "parsing":
      return "解析中";
    case "pending":
      return "待处理";
    case "indexing":
      return "索引中";
    case "generating":
      return "生成中";
    case "partial":
      return "部分完成";
    case "failed":
      return "失败";
    case "none":
      return "未开始";
    default:
      return value;
  }
}

export const MODALITY_LABELS: Record<string, string> = {
  image: "图像",
  text: "文本",
  video: "视频",
  audio: "音频",
  timeseries: "时序",
  tabular: "表格",
  "3d": "3D",
};

export function modalityLabel(value: string): string {
  return MODALITY_LABELS[value] ?? value;
}

export function orMissing(value: string | null | undefined): string {
  return value && value.trim() ? value : "未标注";
}

