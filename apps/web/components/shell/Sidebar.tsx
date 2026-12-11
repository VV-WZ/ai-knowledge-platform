"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { Icon } from "@/components/icons";
import { cn } from "@/lib/cn";
import type { User, Workspace } from "@/lib/contracts";
import { initials } from "@/lib/format";
import { FOOTER_NAV, MAIN_NAV, type NavItem } from "@/lib/nav";

function isActive(pathname: string, item: NavItem): boolean {
  if (item.exact) return pathname === item.href;
  if (item.href === "/learn/math") return pathname.startsWith("/learn");
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function Sidebar({
  user,
  workspaces,
  capabilities,
}: {
  user: User;
  workspaces: Workspace[];
  capabilities: Record<string, string>;
}) {
  const pathname = usePathname();

  return (
    <aside className="group/sidebar fixed inset-y-0 left-0 z-40 hidden w-[76px] flex-col overflow-hidden border-r border-line bg-surface transition-[width] duration-180 ease-signal hover:w-[236px] md:flex">
      <Link
        href="/w"
        className="flex h-14 shrink-0 items-center gap-3 px-4 focus-ring"
        aria-label="知识平台首页"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-ink font-display text-[17px] font-semibold text-paper">
          墨
        </span>
        <span className="min-w-0 whitespace-nowrap opacity-0 transition-opacity duration-120 group-hover/sidebar:opacity-100">
          <span className="block text-small font-semibold text-ink">知识平台</span>
          <span className="mono block text-[10px] text-faint">Ink &amp; Signal</span>
        </span>
      </Link>

      <nav className="mt-2 flex min-h-0 flex-1 flex-col gap-0.5 px-2" aria-label="主导航">
        {MAIN_NAV.map((item) => {
          const active = isActive(pathname, item);
          const capabilityStatus = item.capability ? capabilities[item.capability] : "ok";
          const locked =
            Boolean(item.capability) &&
            capabilityStatus !== "ok" &&
            capabilityStatus !== "configured";
          return (
            <Link
              key={item.href}
              href={item.href}
              title={
                locked
                  ? `${item.label}：${item.capability} 尚未就绪，点击查看设置`
                  : item.unavailable
                    ? `${item.label}：比赛版暂未开放`
                    : item.label
              }
              className={cn(
                "relative flex h-10 shrink-0 items-center gap-3 rounded-sm px-3 transition-colors duration-120 focus-ring",
                active
                  ? "bg-signal/10 text-signal"
                  : "text-muted hover:bg-surface-hover hover:text-ink",
              )}
            >
              {active ? (
                <span className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-full bg-signal" />
              ) : null}
              <Icon name={item.icon} size={20} />
              <span className="whitespace-nowrap text-small opacity-0 transition-opacity duration-120 group-hover/sidebar:opacity-100">
                {item.label}
              </span>
              <span className="ml-auto flex items-center gap-1 opacity-0 transition-opacity duration-120 group-hover/sidebar:opacity-100">
                {locked ? <Icon name="lock" size={13} className="text-faint" /> : null}
                {item.unavailable ? (
                  <span className="rounded-xs border border-amber/40 px-1 py-0.5 text-[9px] text-amber">
                    未开放
                  </span>
                ) : null}
                {item.phase ? (
                  <span className="rounded-xs border border-line px-1 py-0.5 text-[9px] text-faint">
                    {item.phase}
                  </span>
                ) : null}
              </span>
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-line p-2">
        {FOOTER_NAV.map((item) => {
          const active = isActive(pathname, item);
          return (
            <Link
              key={item.href}
              href={item.href}
              title={item.label}
              className={cn(
                "flex h-10 items-center gap-3 rounded-sm px-3 transition-colors focus-ring",
                active
                  ? "bg-signal/10 text-signal"
                  : "text-muted hover:bg-surface-hover hover:text-ink",
              )}
            >
              <Icon name={item.icon} size={20} />
              <span className="whitespace-nowrap text-small opacity-0 transition-opacity duration-120 group-hover/sidebar:opacity-100">
                {item.label}
              </span>
            </Link>
          );
        })}

        <Link
          href="/settings"
          title={`${user.display_name} · ${user.email}`}
          className="mt-1 flex items-center gap-3 rounded-sm px-2 py-2 transition-colors hover:bg-surface-hover focus-ring"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-paper text-caption font-semibold text-ink">
            {initials(user.display_name)}
          </span>
          <span className="min-w-0 whitespace-nowrap opacity-0 transition-opacity duration-120 group-hover/sidebar:opacity-100">
            <span className="block max-w-[150px] truncate text-small font-medium text-ink">
              {user.display_name}
            </span>
            <span className="block max-w-[150px] truncate text-[10px] text-faint">
              {workspaces.length} 个工作区
            </span>
          </span>
        </Link>
      </div>
    </aside>
  );
}

export function MobileNav() {
  const pathname = usePathname();
  const items: NavItem[] = [
    { href: "/w", label: "工作台", icon: "home", exact: true },
    { href: "/workspaces", label: "工作区", icon: "layers" },
    { href: "/notebooks", label: "笔记", icon: "notebook" },
    { href: "/memory", label: "记忆", icon: "memory" },
    { href: "/settings", label: "设置", icon: "settings" },
  ];
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] md:hidden"
      aria-label="移动端导航"
    >
      {items.map((item) => {
        const active = isActive(pathname, item);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "flex flex-col items-center gap-1 py-2 text-[10px] transition-colors",
              active ? "text-signal" : "text-muted",
            )}
          >
            <Icon name={item.icon} size={20} />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
