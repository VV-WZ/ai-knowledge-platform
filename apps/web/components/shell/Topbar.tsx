"use client";

import Link from "next/link";

import { Icon } from "@/components/icons";
import { AiAssistantMenu } from "@/components/mascot/AiAssistantMenu";
import { Breadcrumbs } from "@/components/shell/Breadcrumbs";
import { CommandPalette } from "@/components/shell/CommandPalette";
import { NotificationsMenu } from "@/components/shell/NotificationsMenu";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { UserMenu } from "@/components/shell/UserMenu";
import { WorkspaceSwitcher } from "@/components/shell/WorkspaceSwitcher";
import { Tooltip } from "@/components/ui/Tooltip";
import type { User, Workspace } from "@/lib/contracts";

export function Topbar({
  user,
  workspaces,
}: {
  user: User;
  workspaces: Workspace[];
}) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface/85 backdrop-blur-md">
      <div className="flex h-14 items-center gap-2 px-3 md:gap-3 md:px-5">
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event("kb:mobile-nav-open"))}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm text-muted transition-colors hover:bg-surface-hover hover:text-ink focus-ring md:hidden"
          aria-label="打开导航"
        >
          <Icon name="menu" size={19} />
        </button>

        <Link
          href="/w"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-[13px] font-semibold text-white md:hidden"
          aria-label="知识平台"
        >
          知
        </Link>

        <Breadcrumbs workspaces={workspaces} />

        <div className="ml-auto flex shrink-0 items-center gap-1.5 md:gap-2">
          <CommandPalette workspaces={workspaces} />
          <AiAssistantMenu />
          <div className="hidden lg:block">
            <WorkspaceSwitcher workspaces={workspaces} />
          </div>
          <Tooltip label="通知" className="hidden md:inline-flex">
            <NotificationsMenu />
          </Tooltip>
          <Tooltip label="切换主题" className="hidden xl:inline-flex">
            <ThemeToggle />
          </Tooltip>
          <UserMenu user={user} />
        </div>
      </div>
    </header>
  );
}
