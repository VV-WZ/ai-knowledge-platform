import { Badge, type Tone } from "@/components/ui/Badge";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { cn } from "@/lib/cn";

export type MoteStage =
  | "reading"
  | "structuring"
  | "extracting"
  | "indexing"
  | "generating"
  | "mapping"
  | "searching"
  | "simulating"
  | "consolidating"
  | "done"
  | "failed";

type StageMeta = {
  label: string;
  tone: Tone;
  accessory: MoteStage;
};

const STAGE_META: Record<MoteStage, StageMeta> = {
  reading: { label: "读取资料", tone: "signal", accessory: "reading" },
  structuring: { label: "识别结构", tone: "amber", accessory: "structuring" },
  extracting: { label: "提取图表 / 公式", tone: "amber", accessory: "extracting" },
  indexing: { label: "建立索引", tone: "signal", accessory: "indexing" },
  generating: { label: "生成解读", tone: "iris", accessory: "generating" },
  mapping: { label: "构建导图", tone: "iris", accessory: "mapping" },
  searching: { label: "检索来源", tone: "iris", accessory: "searching" },
  simulating: { label: "执行仿真", tone: "amber", accessory: "simulating" },
  consolidating: { label: "整理记忆", tone: "signal", accessory: "consolidating" },
  done: { label: "已完成", tone: "signal", accessory: "done" },
  failed: { label: "任务失败", tone: "cinnabar", accessory: "failed" },
};

const STAGE_ALIASES: Record<string, MoteStage> = {
  queued: "reading",
  read: "reading",
  reading: "reading",
  identify_structure: "structuring",
  structure: "structuring",
  extract_figures: "extracting",
  extract_equations: "extracting",
  extract: "extracting",
  chunk: "indexing",
  embed: "indexing",
  upsert: "indexing",
  index: "indexing",
  indexing: "indexing",
  outline: "generating",
  generate_deck: "generating",
  generate: "generating",
  generating: "generating",
  nodes: "mapping",
  edges: "mapping",
  validate: "mapping",
  generate_mindmap: "mapping",
  mapping: "mapping",
  query: "searching",
  filter: "searching",
  summarize: "searching",
  research_search: "searching",
  searching: "searching",
  setup: "simulating",
  warmup: "simulating",
  run: "simulating",
  report: "simulating",
  run_simulation: "simulating",
  simulating: "simulating",
  consolidate: "consolidating",
  consolidating: "consolidating",
  succeeded: "done",
  success: "done",
  done: "done",
  completed: "done",
  failed: "failed",
  error: "failed",
};

export function normalizeMoteStage(stage: string | null | undefined): MoteStage | null {
  if (!stage) return null;
  return STAGE_ALIASES[stage.toLowerCase()] ?? null;
}

/**
 * 墨点 Mote —— 静态形象骨架。
 * 进度只接受后端真实任务状态；没有 stage/progress 时不渲染任何推测值。
 */
export function Mote({
  stage,
  progress,
  message,
  compact = false,
  className,
}: {
  stage?: string | null;
  /** 0–100，必须来自真实 job.progress；未知传 null/undefined。 */
  progress?: number | null;
  message?: string;
  compact?: boolean;
  className?: string;
}) {
  const normalized = normalizeMoteStage(stage);
  const meta = normalized ? STAGE_META[normalized] : null;
  const hasProgress = typeof progress === "number" && Number.isFinite(progress);

  if (!meta && !hasProgress && !message) {
    return null;
  }

  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-md border border-line bg-surface px-4 py-3",
        compact && "px-3 py-2",
        className,
      )}
      data-mote-stage={normalized ?? "unknown"}
    >
      <MoteFigure stage={normalized} size={compact ? 36 : 48} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-small font-medium text-ink">
            {message ?? meta?.label ?? "正在处理"}
          </p>
          {meta ? <Badge tone={meta.tone}>{meta.label}</Badge> : null}
        </div>
        <ProgressBar
          value={hasProgress ? progress : null}
          tone={meta?.tone ?? "signal"}
          className="mt-2"
          showValue={hasProgress}
          label={hasProgress ? "真实任务进度" : "等待后端进度事件"}
        />
      </div>
    </div>
  );
}

function MoteFigure({
  stage,
  size = 48,
}: {
  stage: MoteStage | null;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M32 5c14.4 0 24 9.6 24 23 0 15-10.4 31-24 31S8 43 8 28C8 14.6 17.6 5 32 5Z"
        fill="rgb(var(--ink-rgb))"
        opacity="0.92"
      />
      <path
        d="M18 20c3-6 9-9 16-9"
        stroke="rgb(var(--signal-rgb))"
        strokeWidth="3"
        strokeLinecap="round"
        opacity="0.8"
      />
      <ellipse cx="25" cy="29" rx="3" ry="4" fill="rgb(var(--paper-rgb))" />
      <ellipse cx="39" cy="29" rx="3" ry="4" fill="rgb(var(--paper-rgb))" />
      <path
        d="M28 38c2.5 1.8 5.5 1.8 8 0"
        stroke="rgb(var(--paper-rgb))"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <g stroke="rgb(var(--signal-rgb))" strokeWidth="2" strokeLinecap="round">
        {stage === "reading" ? (
          <>
            <circle cx="45" cy="45" r="6" />
            <path d="m49.5 49.5 5 5" />
          </>
        ) : null}
        {stage === "structuring" ? (
          <>
            <path d="M39 51h14" />
            <path d="M41 46h10l2 5H39l2-5Z" fill="rgb(var(--amber-rgb))" />
          </>
        ) : null}
        {stage === "extracting" ? (
          <>
            <path d="m40 55 10-10M50 55 40 45" />
            <circle cx="39" cy="44" r="2.5" />
            <circle cx="51" cy="56" r="2.5" />
          </>
        ) : null}
        {stage === "indexing" ? (
          <>
            <rect x="40" y="41" width="9" height="9" rx="1.5" />
            <rect x="47" y="48" width="9" height="9" rx="1.5" fill="rgb(var(--surface-rgb))" />
          </>
        ) : null}
        {stage === "generating" ? (
          <>
            <path d="M42 55c4-8 8-12 13-14" />
            <path d="m53 39 3 3-3 2-2-2 2-3Z" fill="rgb(var(--iris-rgb))" />
          </>
        ) : null}
        {stage === "mapping" ? (
          <>
            <path d="M40 43v7a4 4 0 0 0 4 4h5v6" />
            <rect x="46" y="54" width="8" height="6" rx="1" />
            <rect x="35" y="36" width="8" height="6" rx="1" />
          </>
        ) : null}
        {stage === "searching" ? (
          <>
            <circle cx="47" cy="48" r="8" />
            <path d="m47 49 3-6-6 3 3 3Z" fill="rgb(var(--iris-rgb))" />
          </>
        ) : null}
        {stage === "simulating" ? (
          <>
            <path d="M42 42h10M45 42v4l-5 8a1 1 0 0 0 .9 1.5h10.2a1 1 0 0 0 .9-1.5l-5-8v-4" />
            <path d="M42 51h10" />
          </>
        ) : null}
        {stage === "consolidating" ? (
          <>
            <path d="M40 52h12M41 47h10M43 42h6" />
            <path d="M52 42v12" />
          </>
        ) : null}
        {stage === "done" ? (
          <>
            <circle cx="47" cy="47" r="9" />
            <path d="m43 47 3 3 5-6" stroke="rgb(var(--signal-rgb))" />
          </>
        ) : null}
        {stage === "failed" ? (
          <>
            <circle cx="47" cy="47" r="9" stroke="rgb(var(--cinnabar-rgb))" />
            <path d="m44 44 6 6M50 44l-6 6" stroke="rgb(var(--cinnabar-rgb))" />
          </>
        ) : null}
      </g>
    </svg>
  );
}
