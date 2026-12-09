import type { NoteBlock, NoteBlockSource, NotebookCollectItem } from "@/lib/contracts";

export const NOTE_DRAG_MIME = "application/x-kb-notebook-item";
export const NOTE_BLOCK_MIME = "application/x-kb-note-block";

export type NotebookDragPayload = {
  type: NotebookCollectItem["type"];
  id?: string;
  content?: Record<string, unknown>;
  source_span_id?: string;
  tags?: string[];
};

export const BLOCK_LABELS: Record<string, string> = {
  note: "重点摘要卡",
  equation: "公式卡",
  qa: "问答卡",
  conclusion: "结论卡",
  chart: "图表卡",
  simulation: "实验卡",
  citation: "参考文献卡",
  node: "导图节点卡",
  image: "图像卡",
  divider: "分隔线",
};

export const RECIPE_OPTIONS = [
  { value: "summary_card", label: "摘要卡" },
  { value: "equation_card", label: "公式卡" },
  { value: "qa_card", label: "问答卡" },
  { value: "conclusion_card", label: "结论卡" },
  { value: "chart_card", label: "图表卡" },
  { value: "simulation_card", label: "实验卡" },
  { value: "citation_card", label: "参考文献卡" },
  { value: "node_card", label: "节点卡" },
  { value: "image_card", label: "图像卡" },
  { value: "divider", label: "分隔线" },
];

export function blockLabel(block: NoteBlock): string {
  return BLOCK_LABELS[block.block_type] ?? block.block_type;
}

export function sourceHref(source: NoteBlockSource | null | undefined): string | null {
  if (!source) return null;
  return source.workspace_href ?? source.href ?? null;
}

export function evidenceImageSrc(block: NoteBlock): string | null {
  const spanId =
    block.source_span_id ??
    (typeof block.content?.image_span_id === "string"
      ? block.content.image_span_id
      : null);
  if (!spanId) return null;
  return `/api/backend/api/v1/source-spans/${spanId}/image?dpi=150&crop=true`;
}

export function fileDownload(content: string, filename: string) {
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
