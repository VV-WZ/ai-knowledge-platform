import type { ReactNode } from "react";

import { Icon, type IconName } from "@/components/icons";
import { TeacherMascot } from "@/components/mascot/TeacherMascot";
import { cn } from "@/lib/cn";

export function EmptyState({
  icon = "inbox",
  title,
  description,
  action,
  hint,
  className,
  children,
  mascot = false,
}: {
  icon?: IconName;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  hint?: ReactNode;
  className?: string;
  children?: ReactNode;
  mascot?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-lg border border-dashed border-line bg-surface px-6 py-10 text-center",
        className,
      )}
    >
      {mascot ? (
        <TeacherMascot size={64} className="mb-3" />
      ) : (
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-soft text-primary">
          <Icon name={icon} size={22} />
        </span>
      )}
      <h3 className="mt-4 text-[15px] font-semibold text-ink">{title}</h3>
      {description ? (
        <p className="mt-2 max-w-md text-pretty text-small leading-5 text-muted">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div> : null}
      {hint ? <div className="mt-4 text-caption text-faint">{hint}</div> : null}
      {children}
    </div>
  );
}

export function ErrorState({
  title = "数据加载失败",
  message,
  action,
  className,
}: {
  title?: ReactNode;
  message?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-lg border border-danger/20 bg-danger/5 px-5 py-5",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-danger/10 text-danger">
          <Icon name="alert" size={18} />
        </span>
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-ink">{title}</h3>
          {message ? (
            <p className="mt-1 break-words text-small leading-5 text-muted">
              {message}
            </p>
          ) : null}
          {action ? <div className="mt-3 flex flex-wrap gap-2">{action}</div> : null}
        </div>
      </div>
    </div>
  );
}

export function LoadingState({
  rows = 3,
  className,
  label = "正在加载",
}: {
  rows?: number;
  className?: string;
  label?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-lg border border-line bg-surface px-5 py-5",
        className,
      )}
      role="status"
      aria-label={label}
    >
      <div className="flex items-center gap-3">
        <div className="shimmer h-9 w-9 rounded-lg" />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="shimmer h-3 w-1/3 rounded-full" />
          <div className="shimmer h-3 w-2/3 rounded-full" />
        </div>
      </div>
      <div className="mt-5 space-y-3">
        {Array.from({ length: rows }).map((_, index) => (
          <div key={index} className="flex items-center gap-3">
            <div className="shimmer h-8 w-8 rounded-lg" />
            <div className="shimmer h-3 flex-1 rounded-full" />
            <div className="shimmer h-3 w-16 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
