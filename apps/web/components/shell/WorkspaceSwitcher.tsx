"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo, useState } from "react";

import { Icon } from "@/components/icons";
import { cn } from "@/lib/cn";
import type { Workspace } from "@/lib/contracts";
import { templateLabel } from "@/lib/format";
import { useDismissable } from "@/components/shell/useDismissable";

export function WorkspaceSwitcher({ workspaces }: { workspaces: Workspace[] }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const ref = useDismissable<HTMLDivElement>(open, () => setOpen(false));

  const current = useMemo(() => {
    const match = pathname.match(/^\/w\/([^/]+)/);
    if (!match) return null;
    return workspaces.find((workspace) => workspace.id === match[1]) ?? null;
  }, [pathname, workspaces]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className={cn(
          "inline-flex h-9 max-w-[230px] items-center gap-2 rounded-sm border border-line bg-surface px-2.5 text-small text-ink transition-colors hover:border-line-strong hover:bg-surface-hover focus-ring",
          open && "border-line-strong bg-surface-hover",
        )}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="切换工作区"
      >
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary">
          <Icon name="layers" size={14} />
        </span>
        <span className="hidden max-w-[140px] truncate sm:block">
          {current?.name ?? "选择工作区"}
        </span>
        <Icon name="chevron-down" size={14} className="shrink-0 text-faint" />
      </button>

      {open ? (
        <div
          role="menu"
          className="absolute right-0 top-11 z-50 w-[300px] overflow-hidden rounded-md border border-line bg-surface shadow-pop animate-pop-in"
        >
          <div className="border-b border-line px-3 py-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-faint">
              工作区
            </p>
          </div>
          <div className="max-h-[300px] overflow-y-auto scroll-thin p-1.5">
            {workspaces.length === 0 ? (
              <p className="px-2.5 py-6 text-center text-small text-muted">
                还没有工作区，先创建一个。
              </p>
            ) : (
              workspaces.map((workspace) => {
                const active = current?.id === workspace.id;
                return (
                  <Link
                    key={workspace.id}
                    href={`/w/${workspace.id}/overview`}
                    role="menuitem"
                    onClick={() => setOpen(false)}
                    className={cn(
                      "flex items-center gap-2.5 rounded-sm px-2.5 py-2 transition-colors",
                      active ? "bg-primary-soft" : "hover:bg-surface-hover",
                    )}
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-hover text-muted">
                      <Icon name="folder" size={15} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          "block truncate text-[13px] font-medium",
                          active ? "text-primary" : "text-ink",
                        )}
                      >
                        {workspace.name}
                      </span>
                      <span className="block text-[11px] text-faint">
                        {templateLabel(workspace.template)}
                      </span>
                    </span>
                    {active ? <Icon name="check" size={14} className="text-primary" /> : null}
                  </Link>
                );
              })
            )}
          </div>
          <div className="border-t border-line p-1.5">
            <Link
              href="/workspaces"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex h-8 items-center gap-2 rounded-sm px-2.5 text-[12px] text-muted transition-colors hover:bg-surface-hover hover:text-ink"
            >
              <Icon name="grid" size={14} />
              全部工作区
            </Link>
            <Link
              href="/workspaces?new=1"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex h-8 items-center gap-2 rounded-sm px-2.5 text-[12px] text-primary transition-colors hover:bg-primary-soft"
            >
              <Icon name="plus" size={14} />
              新建工作区
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
