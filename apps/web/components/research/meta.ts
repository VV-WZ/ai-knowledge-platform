import type { Tone } from "@/components/ui/Badge";

export const RESEARCH_STATUS_LABELS: Record<string, string> = {
  solved: "已有方案可解决",
  partial: "部分解决",
  related: "有成果但不直接适用",
  none: "暂未发现可靠方案",
  insufficient: "证据不足",
  outdated: "已有成果但可能过时",
};

export const RESEARCH_STATUS_ORDER = [
  "solved",
  "partial",
  "related",
  "none",
  "insufficient",
  "outdated",
];

const STATUS_TONES: Record<string, Tone> = {
  solved: "signal",
  partial: "amber",
  related: "iris",
  none: "muted",
  insufficient: "cinnabar",
  outdated: "muted",
};

export function researchStatusLabel(status: string | null | undefined): string {
  if (!status) return "未设置";
  return RESEARCH_STATUS_LABELS[status] ?? status;
}

export function researchStatusTone(status: string | null | undefined): Tone {
  if (!status) return "muted";
  return STATUS_TONES[status] ?? "muted";
}

export const STANCE_LABELS: Record<string, string> = {
  supports: "支持",
  partially_supports: "部分支持",
  irrelevant: "不相关",
  contradicts: "矛盾",
};

const STANCE_TONES: Record<string, Tone> = {
  supports: "signal",
  partially_supports: "amber",
  irrelevant: "muted",
  contradicts: "cinnabar",
};

export function stanceLabel(stance: string): string {
  return STANCE_LABELS[stance] ?? stance;
}

export function stanceTone(stance: string): Tone {
  return STANCE_TONES[stance] ?? "muted";
}

export const CHANNEL_LABELS: Record<string, string> = {
  openalex: "OpenAlex",
  crossref: "Crossref",
  arxiv: "arXiv",
  semantic_scholar: "Semantic Scholar",
};

export function channelLabel(channel: string): string {
  return CHANNEL_LABELS[channel] ?? channel;
}

export const EXTRACTION_LABELS: Record<string, string> = {
  manual: "手工创建",
  rule: "规则提取",
};

export function extractionLabel(method: string): string {
  return EXTRACTION_LABELS[method] ?? method;
}
