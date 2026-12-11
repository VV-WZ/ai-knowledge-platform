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
  capability?: string;
  phase?: string;
  exact?: boolean;
  /** Reachable for navigation, but the contest build has no implementation. */
  unavailable?: boolean;
};

export const MAIN_NAV: NavItem[] = [
  { href: "/w", label: "工作台", icon: "home", exact: true },
  { href: "/workspaces", label: "我的工作区", icon: "layers" },
  { href: "/kb", label: "知识库", icon: "book", capability: "embedding" },
  { href: "/notebooks", label: "笔记", icon: "notebook" },
  { href: "/learn/math", label: "学习中心", icon: "graduation", phase: "P2" },
  { href: "/memory", label: "记忆", icon: "memory", unavailable: true },
  { href: "/datasets", label: "数据集", icon: "database", unavailable: true },
  { href: "/channels", label: "渠道", icon: "plug", unavailable: true },
];

export const FOOTER_NAV: NavItem[] = [
  { href: "/settings", label: "设置", icon: "settings" },
];

export function lensHref(workspaceId: string, slug: LensSlug): string {
  return `/w/${workspaceId}/${slug}`;
}
