import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

/**
 * 轻量 Tooltip：用于只显示图标的按钮。依赖 group hover / focus-within，
 * 不劫持焦点，也不影响键盘操作。
 */
export function Tooltip({
  label,
  children,
  side = "bottom",
  className,
}: {
  label: string;
  children: ReactNode;
  side?: "bottom" | "top";
  className?: string;
}) {
  return (
    <span className={cn("group relative inline-flex", className)}>
      {children}
      <span
        role="tooltip"
        className={cn(
          "pointer-events-none absolute left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-xs bg-ink px-2 py-1 text-[11px] font-medium text-paper opacity-0 shadow-pop transition-opacity duration-120 group-hover:opacity-100 group-focus-within:opacity-100",
          side === "bottom" ? "top-full mt-2" : "bottom-full mb-2",
        )}
      >
        {label}
      </span>
    </span>
  );
}
