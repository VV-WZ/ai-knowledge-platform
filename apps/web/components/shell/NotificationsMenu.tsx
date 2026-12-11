"use client";

import { useState } from "react";

import { Icon } from "@/components/icons";
import { cn } from "@/lib/cn";
import { useDismissable } from "@/components/shell/useDismissable";

export function NotificationsMenu() {
  const [open, setOpen] = useState(false);
  const ref = useDismissable<HTMLDivElement>(open, () => setOpen(false));

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className={cn(
          "flex h-9 w-9 items-center justify-center rounded-sm border border-line bg-surface text-muted transition-colors hover:border-line-strong hover:bg-surface-hover hover:text-ink focus-ring",
          open && "border-line-strong bg-surface-hover text-ink",
        )}
        aria-label="通知"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Icon name="bell" size={17} />
      </button>

      {open ? (
        <div
          role="menu"
          className="absolute right-0 top-11 z-50 w-[312px] overflow-hidden rounded-md border border-line bg-surface shadow-pop animate-pop-in"
        >
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="text-[13px] font-semibold text-ink">通知</p>
            <span className="text-[11px] text-faint">暂无</span>
          </div>
          <div className="px-5 py-8 text-center">
            <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-surface-hover text-muted">
              <Icon name="bell" size={19} />
            </span>
            <p className="mt-3 text-[13px] font-medium text-ink">当前没有通知</p>
            <p className="mx-auto mt-1 max-w-[230px] text-[12px] leading-5 text-muted">
              资料解析完成、任务结果与 @提及 会在通知能力接入后出现在这里。
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
