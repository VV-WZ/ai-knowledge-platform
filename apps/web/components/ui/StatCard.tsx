import type { ReactNode } from "react";

import { Icon, type IconName } from "@/components/icons";
import { cn } from "@/lib/cn";

export function StatCard({
  label,
  value,
  hint,
  icon,
  href,
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: IconName;
  href?: string;
  className?: string;
}) {
  const content = (
    <div
      className={cn(
        "rounded-lg border border-line bg-surface px-4 py-4 shadow-subtle transition-colors duration-120",
        href && "hover:border-line-strong hover:bg-surface-hover",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-caption text-muted">{label}</p>
        {icon ? (
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary-soft text-primary">
            <Icon name={icon} size={15} />
          </span>
        ) : null}
      </div>
      <p className="mono mt-2 text-[24px] font-medium leading-8 text-ink">{value}</p>
      {hint ? <p className="mt-1 text-caption text-faint">{hint}</p> : null}
    </div>
  );

  if (href) {
    return (
      <a href={href} className="block rounded-lg focus-ring">
        {content}
      </a>
    );
  }
  return content;
}
