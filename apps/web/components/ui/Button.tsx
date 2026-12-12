import type { ButtonHTMLAttributes } from "react";

import { cn } from "@/lib/cn";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "ghost"
  | "accent"
  | "danger";
export type ButtonSize = "sm" | "md" | "lg" | "icon";

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-primary text-white border border-transparent shadow-subtle hover:bg-primary-strong active:bg-primary-strong",
  secondary:
    "bg-surface text-ink border border-line hover:border-line-strong hover:bg-surface-hover active:border-line-strong active:bg-surface-hover",
  ghost:
    "bg-transparent text-muted border border-transparent hover:bg-surface-hover hover:text-ink active:bg-surface-hover active:text-ink",
  accent:
    "bg-primary-soft text-primary border border-primary/15 hover:bg-primary/15 active:bg-primary/20",
  danger:
    "bg-danger text-white border border-transparent hover:bg-danger/90 active:bg-danger/80",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-small gap-1.5 rounded-sm",
  md: "h-9 px-4 text-body gap-2 rounded-sm",
  lg: "h-11 px-5 text-body gap-2 rounded-md",
  icon: "h-9 w-9 justify-center rounded-sm",
};

export function buttonClass(
  variant: ButtonVariant = "secondary",
  size: ButtonSize = "md",
  className?: string,
): string {
  return cn(
    "inline-flex select-none items-center justify-center whitespace-nowrap font-medium transition-colors duration-120 ease-signal active:translate-y-px disabled:pointer-events-none disabled:opacity-50",
    SIZES[size],
    VARIANTS[variant],
    className,
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
};

export function Button({
  variant = "secondary",
  size = "md",
  className,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClass(variant, size, className)}
      {...props}
    />
  );
}
