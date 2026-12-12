"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { Icon } from "@/components/icons";
import { cn } from "@/lib/cn";
import type { User, Workspace } from "@/lib/contracts";
import { initials } from "@/lib/format";
import { buildNavGroups, type NavItem } from "@/lib/nav";

const STORAGE_KEY = "kb-sidebar-collapsed";

function isActive(pathname: string, item: NavItem): boolean {
  if (item.exact) return pathname === item.href;
  const base = item.href.split("?")[0];
  if (base === "/kb") return pathname === "/kb" || pathname.startsWith("/kb/");
  if (item.label === "收藏") return false;
  return pathname === base || pathname.startsWith(`${base}/`);
}

function Brand({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <Link
      href="/w"
      className="flex h-14 shrink-0 items-center gap-2.5 px-3.5 focus-ring"
      aria-label="知识平台首页"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-[16px] font-semibold text-white shadow-subtle">
        知
      </span>
      <span
        className={cn(
          "min-w-0 overflow-hidden whitespace-nowrap transition-opacity duration-180",
          collapsed ? "pointer-events-none w-0 opacity-0" : "opacity-100",
        )}
      >
        <span className="block text-[14px] font-semibold leading-5 text-ink">知识平台</span>
        <span className="mono block text-[10px] uppercase tracking-[0.12em] text-faint">
          Research Workspace
        </span>
      </span>
    </Link>
  );
}

function NavLink({
  item,
  active,
  collapsed,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  if (item.disabled) {
    return (
      <span
        title={collapsed ? item.label : item.hint}
        aria-disabled="true"
        className={cn(
          "flex h-9 shrink-0 items-center gap-2.5 rounded-sm px-2.5 text-[13px] text-faint opacity-70",
          collapsed && "justify-center px-0",
        )}
      >
        <Icon name={item.icon} size={18} className="text-faint" />
        <span
          className={cn(
            "min-w-0 truncate whitespace-nowrap",
            collapsed ? "hidden" : "block",
          )}
        >
          {item.label}
        </span>
      </span>
    );
  }
  return (
    <Link
      href={item.href}
      title={collapsed ? item.label : undefined}
      onClick={onNavigate}
      className={cn(
        "group relative flex h-9 shrink-0 items-center gap-2.5 rounded-sm px-2.5 text-[13px] transition-colors duration-120 focus-ring",
        active
          ? "bg-primary-soft font-medium text-primary"
          : "text-muted hover:bg-surface-hover hover:text-ink",
        collapsed && "justify-center px-0",
      )}
      aria-current={active ? "page" : undefined}
    >
      <Icon
        name={item.icon}
        size={18}
        className={active ? "text-primary" : "text-muted group-hover:text-ink"}
      />
      <span
        className={cn(
          "min-w-0 truncate whitespace-nowrap transition-opacity duration-180",
          collapsed ? "pointer-events-none hidden w-0 opacity-0" : "opacity-100",
        )}
      >
        {item.label}
      </span>
    </Link>
  );
}

function SidebarBody({
  user,
  workspaces,
  collapsed,
  onToggle,
  onNavigate,
  onClose,
}: {
  user: User;
  workspaces: Workspace[];
  collapsed: boolean;
  onToggle?: () => void;
  onNavigate?: () => void;
  onClose?: () => void;
}) {
  const pathname = usePathname();
  const activeWorkspaceId = useMemo(() => {
    const match = pathname.match(/^\/w\/([^/]+)/);
    if (match && match[1] !== "new") return match[1];
    return workspaces[0]?.id;
  }, [pathname, workspaces]);
  const groups = useMemo(() => buildNavGroups(activeWorkspaceId), [activeWorkspaceId]);

  return (
    <>
      <div className="flex items-center justify-between">
        <Brand collapsed={collapsed} />
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="mr-2 flex h-8 w-8 items-center justify-center rounded-sm text-muted hover:bg-surface-hover hover:text-ink focus-ring"
            aria-label="关闭导航"
          >
            <Icon name="x" size={18} />
          </button>
        ) : null}
      </div>

      <nav
        className={cn(
          "scroll-thin mt-1 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-2.5 pb-3",
          collapsed && "items-stretch gap-3 px-2",
        )}
        aria-label="主导航"
      >
        {groups.map((group) => (
          <div key={group.label}>
            {!collapsed ? (
              <p className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-faint">
                {group.label}
              </p>
            ) : (
              <div className="mx-auto mb-2 h-px w-6 bg-line" aria-hidden="true" />
            )}
            <div className="flex flex-col gap-0.5">
              {group.items.map((item) => (
                <NavLink
                  key={`${group.label}-${item.label}`}
                  item={item}
                  active={isActive(pathname, item)}
                  collapsed={collapsed}
                  onNavigate={onNavigate}
                />
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className={cn("border-t border-line p-2.5", collapsed && "px-2")}>
        {onToggle ? (
          <button
            type="button"
            onClick={onToggle}
            className={cn(
              "mb-1 flex h-8 w-full items-center gap-2 rounded-sm px-2.5 text-[12px] text-muted transition-colors hover:bg-surface-hover hover:text-ink focus-ring",
              collapsed && "justify-center px-0",
            )}
            title={collapsed ? "展开侧栏" : "收起侧栏"}
            aria-label={collapsed ? "展开侧栏" : "收起侧栏"}
            aria-expanded={!collapsed}
          >
            <Icon
              name={collapsed ? "panel-left-open" : "panel-left-close"}
              size={17}
            />
            {!collapsed ? <span>收起侧栏</span> : null}
          </button>
        ) : null}

        <Link
          href="/settings"
          title={collapsed ? user.display_name : undefined}
          onClick={onNavigate}
          className={cn(
            "flex items-center gap-2.5 rounded-md p-1.5 transition-colors hover:bg-surface-hover focus-ring",
            collapsed && "justify-center",
          )}
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[11px] font-semibold text-primary">
            {initials(user.display_name)}
          </span>
          <span
            className={cn(
              "min-w-0 flex-1 overflow-hidden whitespace-nowrap",
              collapsed ? "hidden" : "block",
            )}
          >
            <span className="block truncate text-[12px] font-medium text-ink">
              {user.display_name}
            </span>
            <span className="block truncate text-[10px] text-faint">
              {workspaces.length} 个工作区
            </span>
          </span>
        </Link>
      </div>
    </>
  );
}

export function Sidebar({
  user,
  workspaces,
}: {
  user: User;
  workspaces: Workspace[];
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    setCollapsed(stored === "1");
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty(
      "--kb-sidebar-w",
      collapsed ? "72px" : "264px",
    );
  }, [collapsed]);

  useEffect(() => {
    function onOpen() {
      setMobileOpen(true);
    }
    window.addEventListener("kb:mobile-nav-open", onOpen);
    return () => window.removeEventListener("kb:mobile-nav-open", onOpen);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMobileOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileOpen]);

  function toggle() {
    setCollapsed((value) => {
      const next = !value;
      window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      return next;
    });
  }

  return (
    <>
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 hidden flex-col overflow-hidden border-r border-line bg-surface transition-[width] duration-180 ease-signal md:flex",
          collapsed ? "w-[72px]" : "w-[264px]",
        )}
      >
        <SidebarBody
          user={user}
          workspaces={workspaces}
          collapsed={collapsed}
          onToggle={toggle}
        />
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 md:hidden" role="presentation">
          <button
            type="button"
            className="absolute inset-0 bg-ink/25 backdrop-blur-[1px] animate-fade-in"
            aria-label="关闭导航"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 flex w-[284px] max-w-[86vw] flex-col border-r border-line bg-surface shadow-modal animate-slide-in">
            <SidebarBody
              user={user}
              workspaces={workspaces}
              collapsed={false}
              onNavigate={() => setMobileOpen(false)}
              onClose={() => setMobileOpen(false)}
            />
          </aside>
        </div>
      ) : null}
    </>
  );
}
