"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo } from "react";

import { Icon } from "@/components/icons";
import { cn } from "@/lib/cn";
import type { Workspace } from "@/lib/contracts";

const STATIC_LABELS: Record<string, string> = {
  w: "工作台",
  workspaces: "工作区",
  kb: "我的知识库",
  datasets: "文献资料",
  notebooks: "智能笔记",
  memory: "记忆",
  learn: "学习中心",
  settings: "设置",
  overview: "总览",
  sources: "资料",
  explain: "解读",
  map: "知识图谱",
  ask: "AI 文献问答",
  research: "研究",
  sim: "仿真",
  notes: "笔记",
  import: "导入资料",
  channels: "渠道",
  new: "新建",
};

export function Breadcrumbs({ workspaces }: { workspaces: Workspace[] }) {
  const pathname = usePathname();

  const crumbs = useMemo(() => {
    const segments = pathname.split("/").filter(Boolean);
    if (segments.length === 0) return [{ label: "工作台", href: "/w" }];
    const items: { label: string; href: string }[] = [];
    const workspaceName = (id: string) =>
      workspaces.find((workspace) => workspace.id === id)?.name;

    let path = "";
    for (let index = 0; index < segments.length; index += 1) {
      const segment = segments[index];
      path += `/${segment}`;
      if (index === 0 && segment === "w") {
        items.push({ label: "工作台", href: "/w" });
        continue;
      }
      if (segment === "w" || segment === "learn") continue;
      const previous = segments[index - 1];
      if (previous === "w") {
        items.push({
          label: workspaceName(segment) ?? "工作区",
          href: `/w/${segment}/overview`,
        });
        continue;
      }
      if (previous === "learn") {
        items.push({ label: segment === "math" ? "数学" : "语言", href: path });
        continue;
      }
      items.push({
        label: STATIC_LABELS[segment] ?? segment,
        href: path,
      });
    }
    return items.length > 0 ? items : [{ label: "工作台", href: "/w" }];
  }, [pathname, workspaces]);

  return (
    <nav aria-label="面包屑" className="hidden min-w-0 items-center gap-1.5 md:flex">
      <Link
        href="/w"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-muted transition-colors hover:bg-surface-hover hover:text-ink focus-ring"
        aria-label="工作台"
      >
        <Icon name="home" size={15} />
      </Link>
      {crumbs.map((crumb, index) => {
        const last = index === crumbs.length - 1;
        return (
          <span key={`${crumb.href}-${index}`} className="flex min-w-0 items-center gap-1.5">
            <Icon name="chevron-right" size={12} className="shrink-0 text-faint" />
            {last ? (
              <span className={cn("max-w-[220px] truncate text-[13px] font-medium text-ink")}>
                {crumb.label}
              </span>
            ) : (
              <Link
                href={crumb.href}
                className="max-w-[180px] truncate rounded-xs px-0.5 text-[13px] text-muted transition-colors hover:text-ink focus-ring"
              >
                {crumb.label}
              </Link>
            )}
          </span>
        );
      })}
    </nav>
  );
}
