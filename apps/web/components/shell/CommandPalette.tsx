"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { Icon, type IconName } from "@/components/icons";
import { cn } from "@/lib/cn";
import type { Workspace } from "@/lib/contracts";

type Item = {
  id: string;
  group: string;
  label: string;
  hint?: string;
  href: string;
  icon: IconName;
  keywords?: string;
};

export function CommandPalette({
  workspaces,
  trigger = "button",
}: {
  workspaces: Pick<Workspace, "id" | "name">[];
  trigger?: "button" | "icon";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const items = useMemo<Item[]>(() => {
    const first = workspaces[0]?.id;
    const workspaceItems: Item[] = workspaces.map((workspace) => ({
      id: `ws-${workspace.id}`,
      group: "工作区",
      label: workspace.name,
      hint: "打开总览",
      href: `/w/${workspace.id}/overview`,
      icon: "layers",
      keywords: workspace.id,
    }));
    return [
      ...workspaceItems,
      { id: "nav-w", group: "导航", label: "工作台", href: "/w", icon: "home", keywords: "home dashboard 首页" },
      { id: "nav-ws", group: "导航", label: "工作区", href: "/workspaces", icon: "layers", keywords: "workspace 项目" },
      { id: "nav-kb", group: "导航", label: "我的知识库", href: "/kb", icon: "library", keywords: "knowledge 索引" },
      { id: "nav-sources", group: "导航", label: "文献资料", href: "/datasets", icon: "folder", keywords: "source 资料" },
      { id: "nav-notes", group: "导航", label: "智能笔记", href: "/notebooks", icon: "notebook", keywords: "notebook notes" },
      { id: "nav-settings", group: "导航", label: "设置", href: "/settings", icon: "settings", keywords: "settings 偏好 账户" },
      {
        id: "ai-ask",
        group: "AI 工具",
        label: "AI 文献问答",
        hint: first ? "当前工作区" : "先创建工作区",
        href: first ? `/w/${first}/ask` : "/workspaces",
        icon: "message",
        keywords: "ask qa 问答",
      },
      {
        id: "ai-map",
        group: "AI 工具",
        label: "知识图谱",
        hint: first ? "当前工作区" : "先创建工作区",
        href: first ? `/w/${first}/map` : "/workspaces",
        icon: "network",
        keywords: "mindmap graph 导图",
      },
      { id: "action-new-ws", group: "动作", label: "新建工作区", hint: "选择模板", href: "/workspaces?new=1", icon: "plus", keywords: "create new workspace" },
      { id: "action-import", group: "动作", label: "导入资料", hint: "PDF / DOCX / PPTX", href: "/import", icon: "upload", keywords: "upload import 上传" },
    ];
  }, [workspaces]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) =>
      `${item.label} ${item.hint ?? ""} ${item.keywords ?? ""}`.toLowerCase().includes(q),
    );
  }, [items, query]);

  useEffect(() => {
    setActive(0);
  }, [query, open]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
      }
      if (event.key === "Escape") {
        setOpen(false);
      }
    }
    function onOpen() {
      setOpen(true);
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("kb:command-open", onOpen);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("kb:command-open", onOpen);
    };
  }, []);

  useEffect(() => {
    if (open) {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
      return () => window.clearTimeout(timer);
    }
    setQuery("");
    return undefined;
  }, [open]);

  function go(item: Item) {
    setOpen(false);
    router.push(item.href);
  }

  function onInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((value) => (filtered.length ? (value + 1) % filtered.length : 0));
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((value) =>
        filtered.length ? (value - 1 + filtered.length) % filtered.length : 0,
      );
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const item = filtered[active];
      if (item) go(item);
    }
  }

  let lastGroup = "";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "focus-ring inline-flex h-9 items-center gap-2 rounded-sm border border-line bg-surface text-small text-muted transition-colors hover:border-line-strong hover:bg-surface-hover",
          trigger === "button"
            ? "w-9 justify-center px-0 xl:w-[230px] xl:justify-start xl:px-3"
            : "h-9 w-9 justify-center",
        )}
        aria-label="打开搜索"
      >
        <Icon name="search" size={16} />
        {trigger === "button" ? (
          <span className="hidden min-w-0 flex-1 truncate text-left xl:inline">
            搜索工作区、页面、命令…
          </span>
        ) : null}
        {trigger === "button" ? (
          <kbd className="mono hidden rounded-xs border border-line bg-surface-subtle px-1.5 py-0.5 text-[10px] text-faint xl:inline-block">
            Ctrl K
          </kbd>
        ) : null}
      </button>

      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-ink/25 px-4 pt-[12vh] backdrop-blur-[2px] animate-fade-in"
          role="presentation"
          onMouseDown={() => setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="搜索"
            className="w-full max-w-[560px] overflow-hidden rounded-xl border border-line bg-surface shadow-modal"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-line px-4 py-3">
              <Icon name="search" size={18} className="text-faint" />
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={onInputKeyDown}
                placeholder="搜索工作区、页面、命令…"
                className="h-8 min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-faint"
              />
              <kbd className="mono rounded-xs border border-line bg-surface-subtle px-1.5 py-0.5 text-[10px] text-faint">
                Esc
              </kbd>
            </div>

            <div className="max-h-[52vh] overflow-y-auto scroll-thin px-2 py-2">
              {filtered.length === 0 ? (
                <div className="px-3 py-8 text-center text-small text-muted">
                  没有匹配项。搜索范围是导航与真实工作区名称。
                </div>
              ) : (
                filtered.map((item, index) => {
                  const showGroup = item.group !== lastGroup;
                  lastGroup = item.group;
                  return (
                    <div key={item.id}>
                      {showGroup ? (
                        <p className="px-2 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-faint">
                          {item.group}
                        </p>
                      ) : null}
                      <button
                        type="button"
                        onMouseEnter={() => setActive(index)}
                        onClick={() => go(item)}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-sm px-2.5 py-2 text-left transition-colors",
                          index === active
                            ? "bg-primary-soft text-primary"
                            : "text-ink hover:bg-surface-hover",
                        )}
                      >
                        <Icon
                          name={item.icon}
                          size={16}
                          className={index === active ? "text-primary" : "text-muted"}
                        />
                        <span className="min-w-0 flex-1 truncate text-small">{item.label}</span>
                        {item.hint ? (
                          <span className="truncate text-caption text-faint">{item.hint}</span>
                        ) : null}
                        <Icon name="chevron-right" size={14} className="text-faint" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface-subtle px-4 py-2 text-caption text-faint">
              <span>↑↓ 选择 · Enter 打开 · Esc 关闭</span>
              <span>只检索导航与真实工作区</span>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
