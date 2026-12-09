"use client";

import Link from "next/link";

import { Icon } from "@/components/icons";
import { CommandPalette } from "@/components/shell/CommandPalette";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { StatusBadge } from "@/components/ui/Badge";
import type { User, Workspace } from "@/lib/contracts";
import { initials } from "@/lib/format";

export function Topbar({
  user,
  workspaces,
  readiness,
}: {
  user: User;
  workspaces: Workspace[];
  readiness: string;
}) {
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-line bg-paper/95 px-4 md:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <Link
          href="/w"
          className="flex h-8 w-8 items-center justify-center rounded-sm bg-ink font-display text-sm font-semibold text-paper md:hidden"
          aria-label="知识平台"
        >
          墨
        </Link>
        <CommandPalette workspaces={workspaces} />
        <span className="hidden items-center gap-2 text-caption text-faint lg:flex">
          <Icon name="clock" size={12} />
          会话内数据均来自 8010 API
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <span className="hidden sm:inline-flex">
          <StatusBadge status={readiness} />
        </span>
        <ThemeToggle />
        <Link
          href="/settings"
          className="focus-ring flex items-center gap-2 rounded-sm border border-line bg-surface py-1 pl-1 pr-2.5 transition-colors hover:bg-surface-hover"
          title={`${user.display_name} · ${user.email}`}
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-paper text-[10px] font-semibold text-ink">
            {initials(user.display_name)}
          </span>
          <span className="hidden max-w-[120px] truncate text-caption text-muted lg:inline">
            {user.display_name}
          </span>
        </Link>
      </div>
    </header>
  );
}
