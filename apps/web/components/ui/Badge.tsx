import type { HTMLAttributes, ReactNode } from "react";

import { cn } from "@/lib/cn";

export type Tone = "signal" | "amber" | "cinnabar" | "iris" | "sage" | "muted";

const TONES: Record<Tone, string> = {
  signal: "border-primary/15 bg-primary-soft text-primary",
  amber: "border-warning/20 bg-warning/10 text-warning",
  cinnabar: "border-danger/20 bg-danger/10 text-danger",
  iris: "border-iris/20 bg-iris/10 text-iris",
  sage: "border-success/20 bg-success/10 text-success",
  muted: "border-line bg-surface-hover text-muted",
};

export function Badge({
  tone = "muted",
  dot = false,
  className,
  children,
  ...props
}: HTMLAttributes<HTMLSpanElement> & {
  tone?: Tone;
  dot?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-5",
        TONES[tone],
        className,
      )}
      {...props}
    >
      {dot ? <span className="h-1.5 w-1.5 rounded-full bg-current" /> : null}
      {children}
    </span>
  );
}

type StatusMeta = { tone: Tone; label: string };

const STATUS_META: Record<string, StatusMeta> = {
  ok: { tone: "signal", label: "正常" },
  configured: { tone: "signal", label: "已配置" },
  ready: { tone: "signal", label: "已就绪" },
  parsed_browser: { tone: "signal", label: "浏览器已解析" },
  active: { tone: "signal", label: "活跃" },
  succeeded: { tone: "signal", label: "已完成" },
  completed: { tone: "signal", label: "已完成" },
  parsing: { tone: "amber", label: "解析中" },
  indexing: { tone: "amber", label: "索引中" },
  generating: { tone: "amber", label: "生成中" },
  pending: { tone: "amber", label: "待处理" },
  pending_manual: { tone: "amber", label: "待解析" },
  queued: { tone: "amber", label: "排队中" },
  running: { tone: "amber", label: "进行中" },
  partial: { tone: "amber", label: "部分完成" },
  degraded: { tone: "amber", label: "降级" },
  error: { tone: "cinnabar", label: "错误" },
  failed: { tone: "cinnabar", label: "失败" },
  conflict: { tone: "cinnabar", label: "冲突" },
  not_configured: { tone: "muted", label: "未配置" },
  unavailable: { tone: "muted", label: "不可用" },
  unknown: { tone: "muted", label: "未知" },
  none: { tone: "muted", label: "未开始" },
  archived: { tone: "muted", label: "已归档" },
  canceled: { tone: "muted", label: "已取消" },
  inferred: { tone: "iris", label: "推断" },
  pending_review: { tone: "iris", label: "待审核" },
  outdated: { tone: "iris", label: "可能过期" },
};

export function statusMeta(status: string): StatusMeta {
  return STATUS_META[status] ?? { tone: "muted", label: status };
}

export function StatusBadge({
  status,
  className,
  showDot = true,
}: {
  status: string;
  className?: string;
  showDot?: boolean;
}) {
  const meta = statusMeta(status);
  return (
    <Badge tone={meta.tone} dot={showDot} className={className}>
      {meta.label}
    </Badge>
  );
}
