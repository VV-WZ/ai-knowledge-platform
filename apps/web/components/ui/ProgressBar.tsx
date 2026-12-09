import { cn } from "@/lib/cn";
import type { Tone } from "@/components/ui/Badge";

const TONE_BARS: Record<Tone, string> = {
  signal: "bg-signal",
  amber: "bg-amber",
  cinnabar: "bg-cinnabar",
  iris: "bg-iris",
  sage: "bg-sage",
  muted: "bg-muted",
};

export function ProgressBar({
  value,
  label,
  tone = "signal",
  showValue = true,
  className,
}: {
  /** 必须来自后端真实任务进度；未知时传 null/undefined，不显示百分比。 */
  value?: number | null;
  label?: string;
  tone?: Tone;
  showValue?: boolean;
  className?: string;
}) {
  const known =
    typeof value === "number" && Number.isFinite(value)
      ? Math.min(100, Math.max(0, value))
      : null;

  return (
    <div className={cn("w-full", className)}>
      {label || (showValue && known !== null) ? (
        <div className="mb-1.5 flex items-center justify-between gap-3 text-caption text-muted">
          <span className="truncate">{label}</span>
          {showValue && known !== null ? (
            <span className="mono tabular">{Math.round(known)}%</span>
          ) : null}
        </div>
      ) : null}
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={known ?? undefined}
        aria-label={label ?? "任务进度"}
        className="h-1.5 w-full overflow-hidden rounded-full bg-line/70"
      >
        {known !== null ? (
          <div
            className={cn("h-full rounded-full transition-[width] duration-120", TONE_BARS[tone])}
            style={{ width: `${known}%` }}
          />
        ) : (
          <div className="shimmer h-full w-full" />
        )}
      </div>
    </div>
  );
}
