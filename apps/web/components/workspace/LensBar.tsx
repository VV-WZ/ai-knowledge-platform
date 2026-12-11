"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { Icon } from "@/components/icons";
import { cn } from "@/lib/cn";
import { LENSES, lensHref } from "@/lib/nav";

export function LensBar({ workspaceId }: { workspaceId: string }) {
  const pathname = usePathname();
  const base = `/w/${workspaceId}`;

  function isActive(slug: string): boolean {
    const href = lensHref(workspaceId, slug as never);
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  return (
    <div className="sticky top-14 z-20 border-b border-line bg-paper/95">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 md:px-6">
        <nav
          className="-mb-px flex min-w-0 flex-1 gap-0.5 overflow-x-auto scroll-thin"
          aria-label="工作区镜头"
        >
          {LENSES.map((lens) => {
            const active = isActive(lens.slug);
            return (
              <Link
                key={lens.slug}
                href={lensHref(workspaceId, lens.slug)}
                title={lens.hint}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex h-11 shrink-0 items-center gap-1.5 border-b-2 px-2.5 text-small transition-colors duration-120 focus-ring sm:px-3",
                  active
                    ? "border-signal bg-signal/5 text-signal"
                    : "border-transparent text-muted hover:bg-surface-hover hover:text-ink",
                )}
              >
                <Icon name={lens.icon} size={16} />
                <span className="whitespace-nowrap">{lens.label}</span>
                {lens.unavailable ? (
                  <span className="rounded-xs border border-amber/40 px-1 py-0.5 text-[9px] text-amber">
                    未开放
                  </span>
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
          <kbd className="mono rounded-xs border border-line bg-surface px-1 py-0.5 text-[9px]">
            B
          </kbd>
        </button>
      </div>
      <span className="sr-only">
        当前路径 {base}，镜头计数来自工作区统计端点。
      </span>
    </div>
  );
}
