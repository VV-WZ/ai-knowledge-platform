"use client";

import { useEffect, useState } from "react";

import { Icon, type IconName } from "@/components/icons";
import { cn } from "@/lib/cn";

type Mode = "system" | "light" | "dark";

const STORAGE_KEY = "kb-theme";
const ORDER: Mode[] = ["system", "light", "dark"];
const META: Record<Mode, { label: string; icon: IconName }> = {
  system: { label: "跟随系统", icon: "monitor" },
  light: { label: "Paper 亮色", icon: "sun" },
  dark: { label: "Night Lab 暗色", icon: "moon" },
};

function resolveMode(mode: Mode): "light" | "dark" {
  if (mode === "light" || mode === "dark") return mode;
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyMode(mode: Mode) {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = resolveMode(mode);
  document.documentElement.dataset.themeMode = mode;
}

export function ThemeToggle({ className }: { className?: string }) {
  const [mode, setMode] = useState<Mode>("system");

  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    const next = stored === "light" || stored === "dark" || stored === "system" ? stored : "system";
    setMode(next);
  }, []);

  useEffect(() => {
    applyMode(mode);
    window.localStorage.setItem(STORAGE_KEY, mode);
    if (mode !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = () => applyMode("system");
    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
  }, [mode]);

  const meta = META[mode];
  return (
    <button
      type="button"
      onClick={() => setMode(ORDER[(ORDER.indexOf(mode) + 1) % ORDER.length])}
      className={cn(
        "inline-flex h-9 items-center gap-2 rounded-sm border border-line bg-surface px-2.5 text-small text-muted transition-colors hover:border-line-strong hover:bg-surface-hover focus-ring",
        className,
      )}
      title={`主题：${meta.label}（点击切换）`}
      aria-label={`当前主题：${meta.label}，点击切换`}
    >
      <Icon name={meta.icon} size={16} />
      <span className="hidden lg:inline">{meta.label}</span>
    </button>
  );
}

export function ThemePreference() {
  const [mode, setMode] = useState<Mode>("system");

  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "light" || stored === "dark" || stored === "system") {
      setMode(stored);
    }
  }, []);

  function select(next: Mode) {
    setMode(next);
    window.localStorage.setItem(STORAGE_KEY, next);
    applyMode(next);
  }

  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="主题偏好">
      {ORDER.map((item) => {
        const meta = META[item];
        const active = mode === item;
        return (
          <button
            key={item}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => select(item)}
            className={cn(
              "inline-flex items-center gap-2 rounded-sm border px-3 py-2 text-small transition-colors focus-ring",
              active
                ? "border-signal/40 bg-signal/10 text-signal"
                : "border-line bg-surface text-muted hover:bg-surface-hover",
            )}
          >
            <Icon name={meta.icon} size={16} />
            {meta.label}
          </button>
        );
      })}
    </div>
  );
}
