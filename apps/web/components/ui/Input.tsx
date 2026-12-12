import type { InputHTMLAttributes, TextareaHTMLAttributes } from "react";

import { cn } from "@/lib/cn";

export const inputClass =
  "h-10 w-full rounded-sm border border-line bg-surface px-3 text-body text-ink outline-none transition-colors duration-120 placeholder:text-faint hover:border-line-strong focus:border-primary/50 focus:ring-2 focus:ring-primary/15 disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:text-muted";

export function Input({
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(inputClass, className)} {...props} />;
}

export function Textarea({
  className,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        inputClass,
        "h-auto min-h-[96px] resize-y py-2.5 leading-6",
        className,
      )}
      {...props}
    />
  );
}
