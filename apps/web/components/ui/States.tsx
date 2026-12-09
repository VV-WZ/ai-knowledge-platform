import type { ReactNode } from "react";

import { Icon, type IconName } from "@/components/icons";
import { cn } from "@/lib/cn";

export function EmptyState({
  icon = "inbox",
  title,
  description,
  action,
  hint,
  className,
  children,
}: {
  icon?: IconName;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  hint?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-md border border-dashed border-line bg-surface/60 px-6 py-12 text-center",
        className,
      )}
    >
      <span className="flex h-12 w-12 items-center justify-center rounded-full border border-line bg-paper text-muted">
        <Icon name={icon} size={24} />
      </span>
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
        "rounded-md border border-cinnabar/25 bg-cinnabar/5 px-5 py-5",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 text-cinnabar">
          <Icon name="alert" size={20} />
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
