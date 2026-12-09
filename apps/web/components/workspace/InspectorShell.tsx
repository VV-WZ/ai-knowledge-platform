"use client";

import { useEffect, useState, type ReactNode } from "react";

import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";

export function InspectorShell({
  title = "检查器",
  children,
  defaultOpen = true,
  className,
}: {
  title?: string;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "b") {
        event.preventDefault();
        setOpen((value) => !value);
      }
    }
    function onToggle() {
      setOpen((value) => !value);
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("kb:inspector-toggle", onToggle);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("kb:inspector-toggle", onToggle);
    };
  }, []);

  if (!open) {
    return (
      <div className={cn("hidden xl:block", className)}>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setOpen(true)}
          className="w-full justify-start"
        >
          <Icon name="panel-right" size={15} />
          打开{title}
          <kbd className="mono ml-auto rounded-xs border border-line bg-paper px-1 py-0.5 text-[9px] text-faint">
            Ctrl B
          </kbd>
        </Button>
      </div>
    );
  }

  return (
    <aside
      className={cn(
        "sticky top-24 h-fit overflow-hidden rounded-md border border-line bg-surface",
        className,
      )}
      aria-label={title}
    >
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="text-small font-semibold text-ink">{title}</h2>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="focus-ring rounded-xs p-1 text-faint transition-colors hover:bg-surface-hover hover:text-ink"
          aria-label={`收起${title}`}
        >
          <Icon name="x" size={15} />
        </button>
      </div>
      <div className="max-h-[calc(100vh-8rem)] overflow-y-auto scroll-thin px-4 py-4">
        {children}
      </div>
    </aside>
  );
}
