"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { Icon } from "@/components/icons";
import { TeacherMascot } from "@/components/mascot/TeacherMascot";
import { cn } from "@/lib/cn";
import { useDismissable } from "@/components/shell/useDismissable";

const HIDDEN_KEY = "kb-assistant-hidden";

export function AiAssistantMenu() {
  const pathname = usePathname();
  const [hidden, setHidden] = useState(false);
  const [open, setOpen] = useState(false);
  const ref = useDismissable<HTMLDivElement>(open, () => setOpen(false));
  const workspaceId = pathname.match(/^\/w\/([^/]+)/)?.[1];

  useEffect(() => {
    setHidden(window.localStorage.getItem(HIDDEN_KEY) === "1");
    function show() {
      window.localStorage.removeItem(HIDDEN_KEY);
      setHidden(false);
      setOpen(true);
    }
    window.addEventListener("kb:assistant-show", show);
    return () => window.removeEventListener("kb:assistant-show", show);
  }, []);

  if (hidden) return null;

  const askHref = workspaceId ? `/w/${workspaceId}/ask` : "/workspaces";

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className={cn(
          "flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface pl-1 pr-2.5 text-[12px] font-medium text-ink transition-colors hover:border-line-strong hover:bg-surface-hover focus-ring",
          open && "border-line-strong bg-surface-hover",
        )}
        aria-label="AI 研究助手"
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <TeacherMascot size={26} variant="head" />
        <span className="hidden xl:inline">AI 助手</span>
        <Icon name="chevron-down" size={12} className="hidden text-faint xl:inline" />
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="AI 研究助手"
          className="absolute right-0 top-11 z-50 w-[340px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-line bg-surface shadow-modal animate-pop-in"
        >
          <div className="flex items-start gap-3 border-b border-line bg-primary-soft/60 px-4 py-4">
            <TeacherMascot size={52} className="mt-0.5" />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-ink">AI 研究助手</p>
              <p className="mt-0.5 text-[11px] leading-5 text-muted">
                基于工作区里已解析的资料回答，并标注来源。
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-muted transition-colors hover:bg-surface-hover hover:text-ink focus-ring"
              aria-label="关闭 AI 助手"
            >
              <Icon name="x" size={16} />
            </button>
          </div>

          <div className="p-2">
            <Link
              href={askHref}
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-sm px-2.5 py-2.5 transition-colors hover:bg-surface-hover"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-soft text-primary">
                <Icon name="message" size={15} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] font-medium text-ink">向当前工作区提问</span>
                <span className="block text-[11px] text-faint">带引用与原文定位</span>
              </span>
              <Icon name="chevron-right" size={14} className="text-faint" />
            </Link>
            <Link
              href="/import"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-sm px-2.5 py-2.5 transition-colors hover:bg-surface-hover"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface-hover text-muted">
                <Icon name="upload" size={15} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] font-medium text-ink">上传一份新资料</span>
                <span className="block text-[11px] text-faint">PDF / DOCX / PPTX / MD</span>
              </span>
              <Icon name="chevron-right" size={14} className="text-faint" />
            </Link>
            <Link
              href="/notebooks"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-sm px-2.5 py-2.5 transition-colors hover:bg-surface-hover"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface-hover text-muted">
                <Icon name="notebook" size={15} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] font-medium text-ink">整理智能笔记</span>
                <span className="block text-[11px] text-faint">沉淀自己的理解</span>
              </span>
              <Icon name="chevron-right" size={14} className="text-faint" />
            </Link>
          </div>

          <div className="flex items-center justify-between border-t border-line px-3 py-2">
            <button
              type="button"
              onClick={() => {
                window.localStorage.setItem(HIDDEN_KEY, "1");
                setHidden(true);
                setOpen(false);
              }}
              className="rounded-xs px-1.5 py-1 text-[11px] text-faint transition-colors hover:text-ink focus-ring"
            >
              隐藏助手
            </button>
            <span className="text-[10px] text-faint">可在账户菜单重新显示</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
