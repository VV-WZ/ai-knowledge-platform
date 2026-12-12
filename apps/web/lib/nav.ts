import type { IconName } from "@/components/icons";

export type LensSlug =
  | "overview"
  | "sources"
  | "explain"
  | "map"
  | "ask"
  | "research"
  | "sim"
  | "notes";

export type LensItem = {
  slug: LensSlug;
  label: string;
  icon: IconName;
  hint: string;
  /** Reachable for navigation, but the contest build has no implementation. */
  unavailable?: boolean;
};

export const LENSES: LensItem[] = [
  { slug: "overview", label: "总览", icon: "layout", hint: "流水线与最近活动" },
  { slug: "sources", label: "资料", icon: "file", hint: "导入与解析资料" },
  { slug: "explain", label: "解读", icon: "presentation", hint: "一页页理解资料" },
  { slug: "map", label: "导图", icon: "network", hint: "可追溯的知识结构" },
  { slug: "ask", label: "问答", icon: "message", hint: "带来源的上下文问答" },
  { slug: "research", label: "研究", icon: "compass", hint: "比赛版暂未开放", unavailable: true },
  { slug: "sim", label: "仿真", icon: "flask", hint: "比赛版暂未开放", unavailable: true },
  { slug: "notes", label: "笔记", icon: "sticky", hint: "沉淀自己的理解" },
];

export type NavItem = {
  href: string;
  label: string;
  icon: IconName;
  exact?: boolean;
  hint?: string;
  /**
   * Lens links need a workspace. Without one they would point at
   * `/workspaces/ask` and every prefetch would 404, so the sidebar renders them
   * as inert labels instead of links.
   */
  disabled?: boolean;
};

export type NavGroup = {
  label: string;
  items: NavItem[];
};

/**
 * 面向研究者的产品导航。基础设施状态（数据库 / Redis / pgvector）
 * 只出现在设置页，不进入主导航。
 */
export function buildNavGroups(workspaceId?: string): NavGroup[] {
  const workspaceBase = workspaceId ? `/w/${workspaceId}` : "/w";
  const lens = (slug: string, label: string, icon: NavItem["icon"], hint: string): NavItem => ({
    href: `${workspaceBase}/${slug}`,
    label,
    icon,
    hint: workspaceId ? hint : "先创建一个工作区",
    disabled: !workspaceId,
  });
  return [
    {
      label: "Workspace",
      items: [
        { href: "/w", label: "工作台", icon: "home", exact: true, hint: "今日概览" },
        { href: "/kb", label: "我的知识库", icon: "library", hint: "跨资料检索" },
        { href: "/datasets", label: "文献资料", icon: "folder", hint: "资料库" },
        { href: "/workspaces", label: "工作区", icon: "layers", hint: "全部工作区" },
      ],
    },
    {
      label: "AI Tools",
      items: [
        lens("ask", "AI 文献问答", "message", "基于当前工作区"),
        lens("map", "知识图谱", "network", "可追溯的知识结构"),
        { href: "/notebooks", label: "智能笔记", icon: "notebook", hint: "沉淀理解" },
      ],
    },
    {
      label: "Personal",
      items: [
        lens("explain", "阅读历史", "history", "最近阅读"),
        {
          href: "/workspaces?view=favorites",
          label: "收藏",
          icon: "bookmark",
          hint: "已收藏的工作区",
        },
        { href: "/settings", label: "设置", icon: "settings", hint: "偏好与账户" },
      ],
    },
  ];
}

export function lensHref(workspaceId: string, slug: LensSlug): string {
  return `/w/${workspaceId}/${slug}`;
}
