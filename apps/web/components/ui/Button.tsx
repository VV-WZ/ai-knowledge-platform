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
    "bg-ink text-paper border border-transparent hover:bg-ink/90 active:bg-ink",
  secondary:
    "bg-surface text-ink border border-line hover:border-line-strong hover:bg-surface-hover",
  ghost:
    "bg-transparent text-ink border border-transparent hover:bg-surface-hover",
  accent:
    "bg-signal/10 text-signal border border-signal/25 hover:bg-signal/15",
  danger:
    "bg-cinnabar text-white border border-transparent hover:bg-cinnabar/90",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-[13px] gap-1.5 rounded-sm",
  md: "h-9 px-4 text-sm gap-2 rounded-sm",
  lg: "h-11 px-5 text-[15px] gap-2 rounded-md",
  icon: "h-9 w-9 justify-center rounded-sm",
};

export function buttonClass(
  variant: ButtonVariant = "secondary",
  size: ButtonSize = "md",
  className?: string,
): string {
  return cn(
    "inline-flex select-none items-center justify-center whitespace-nowrap font-medium transition-colors duration-120 ease-signal disabled:pointer-events-none disabled:opacity-45",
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
