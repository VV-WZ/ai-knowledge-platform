import Link from "next/link";

import { buttonClass } from "@/components/ui/Button";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[70vh] max-w-lg flex-col items-center justify-center px-5 text-center">
      <p className="mono text-[10px] uppercase tracking-[0.24em] text-faint">404</p>
      <h1 className="mt-3 font-display text-h1 font-semibold text-ink">
        页面不存在或无权访问
      </h1>
      <p className="mt-3 text-small leading-6 text-muted">
        为不暴露资源存在性，跨租户访问统一返回此页面。
      </p>
      <div className="mt-6 flex gap-2">
        <Link href="/w" className={buttonClass("primary", "md")}>
          回到工作台
        </Link>
        <Link href="/workspaces" className={buttonClass("secondary", "md")}>
          我的工作区
        </Link>
      </div>
    </div>
  );
}
