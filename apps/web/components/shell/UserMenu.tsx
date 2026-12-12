"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Icon } from "@/components/icons";
import { cn } from "@/lib/cn";
import type { User } from "@/lib/contracts";
import { initials } from "@/lib/format";
import { clientApi } from "@/lib/client-api";
import { useDismissable } from "@/components/shell/useDismissable";

export function UserMenu({ user }: { user: User }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const ref = useDismissable<HTMLDivElement>(open, () => setOpen(false));

  async function logout() {
    setPending(true);
    await clientApi("/api/v1/auth/logout", { method: "POST" });
    setPending(false);
    setOpen(false);
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className={cn(
          "flex h-9 items-center gap-2 rounded-full border border-line bg-surface py-0.5 pl-0.5 pr-2 transition-colors hover:border-line-strong hover:bg-surface-hover focus-ring",
          open && "border-line-strong bg-surface-hover",
        )}
        aria-label="账户菜单"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary-soft text-micro font-semibold text-primary">
          {initials(user.display_name)}
        </span>
        <span className="hidden max-w-[120px] truncate text-caption font-medium text-ink lg:block">
          {user.display_name}
        </span>
        <Icon name="chevron-down" size={13} className="hidden text-faint lg:block" />
      </button>

      {open ? (
        <div
          role="menu"
          className="absolute right-0 top-11 z-50 w-[256px] overflow-hidden rounded-md border border-line bg-surface shadow-pop animate-pop-in"
        >
          <div className="flex items-center gap-3 border-b border-line px-4 py-3.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-caption font-semibold text-primary">
              {initials(user.display_name)}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-small font-medium text-ink">
                {user.display_name}
              </span>
              <span className="block truncate text-micro text-faint">{user.email}</span>
            </span>
          </div>
          <div className="p-1.5">
            <Link
              href="/settings"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex h-8 items-center gap-2 rounded-sm px-2.5 text-caption text-muted transition-colors hover:bg-surface-hover hover:text-ink"
            >
              <Icon name="settings" size={15} />
              账户与偏好
            </Link>
            <Link
              href="/workspaces"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex h-8 items-center gap-2 rounded-sm px-2.5 text-caption text-muted transition-colors hover:bg-surface-hover hover:text-ink"
            >
              <Icon name="layers" size={15} />
              我的工作区
            </Link>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                window.dispatchEvent(new Event("kb:assistant-show"));
              }}
              className="flex h-8 w-full items-center gap-2 rounded-sm px-2.5 text-caption text-muted transition-colors hover:bg-surface-hover hover:text-ink"
            >
              <Icon name="sparkles" size={15} />
              显示 AI 助手
            </button>
          </div>
          <div className="border-t border-line p-1.5">
            <button
              type="button"
              role="menuitem"
              onClick={logout}
              disabled={pending}
              className="flex h-8 w-full items-center gap-2 rounded-sm px-2.5 text-caption text-muted transition-colors hover:bg-danger/5 hover:text-danger disabled:opacity-60"
            >
              <Icon name="logout" size={15} />
              {pending ? "正在退出…" : "退出登录"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
