"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { Icon } from "@/components/icons";
import { LensBar } from "@/components/workspace/LensBar";
import { WorkspaceHeader } from "@/components/workspace/WorkspaceHeader";
import { cn } from "@/lib/cn";
import type { Workspace, WorkspaceStats } from "@/lib/contracts";
import { LENSES, lensHref } from "@/lib/nav";

const FOCUS_LENSES = new Set(["sources", "explain", "map", "ask", "notes"]);

export function WorkspaceChrome({
  workspace,
  stats,
  children,
}: {
  workspace: Workspace;
  stats: WorkspaceStats | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const base = `/w/${workspace.id}`;
  const match = LENSES.find((lens) => {
    const href = lensHref(workspace.id, lens.slug);
    return pathname === href || pathname.startsWith(`${href}/`);
  });
  const focus = Boolean(match && FOCUS_LENSES.has(match.slug));

  if (!focus) {
    return (
      <>
        <WorkspaceHeader workspace={workspace} stats={stats} />
        <LensBar workspaceId={workspace.id} />
        <div className="mx-auto max-w-[1440px] px-4 py-6 md:px-6">{children}</div>
      </>
    );
  }

  return (
    <>
      <div className="sticky top-14 z-20 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-12 max-w-[1600px] items-center gap-2 px-3 md:px-5">
          <Link
            href={`${base}/overview`}
            className="focus-ring flex min-w-0 items-center gap-1.5 rounded-sm text-caption text-muted transition-colors hover:text-ink"
            title={`${workspace.name} · 返回总览`}
          >
            <span className="mono flex h-5 w-5 shrink-0 items-center justify-center rounded-xs bg-ink text-[10px] font-semibold text-paper">
              {workspace.name.slice(0, 1)}
            </span>
            <span className="hidden max-w-[150px] truncate font-medium text-ink sm:inline">
              {workspace.name}
            </span>
          </Link>
          <span className="hidden h-4 w-px shrink-0 bg-line sm:block" />
          <nav
            className="scroll-thin -mb-px flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto"
            aria-label="工作区镜头"
          >
            {LENSES.map((lens) => {
              const href = lensHref(workspace.id, lens.slug);
              const active = match?.slug === lens.slug;
              return (
                <Link
                  key={lens.slug}
                  href={href}
                  title={lens.hint}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "focus-ring inline-flex h-8 shrink-0 items-center gap-1.5 rounded-sm px-2 text-[12px] font-medium transition-colors",
                    active
                      ? "bg-signal/10 text-signal"
                      : "text-muted hover:bg-surface-hover hover:text-ink",
                  )}
                >
                  <Icon name={lens.icon} size={15} />
                  <span className="whitespace-nowrap">{lens.label}</span>
                  {lens.unavailable ? (
                    <span className="mono text-[9px] text-amber">未开放</span>
                  ) : null}
                </Link>
              );
            })}
          </nav>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("kb:inspector-toggle"))}
            className="focus-ring hidden h-8 shrink-0 items-center gap-1.5 rounded-sm px-2 text-caption text-faint transition-colors hover:bg-surface-hover hover:text-ink lg:inline-flex"
            title="切换页面检查器（Ctrl/⌘ B）"
          >
            <Icon name="panel-right" size={15} />
            检查器
          </button>
        </div>
      </div>
      {children}
    </>
  );
}
