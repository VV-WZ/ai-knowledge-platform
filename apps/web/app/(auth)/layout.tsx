import Link from "next/link";

import { Icon } from "@/components/icons";
import { TeacherMascot } from "@/components/mascot/TeacherMascot";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-line bg-surface px-10 py-10 lg:flex">
        <Link href="/w" className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-lg font-semibold text-white shadow-subtle">
            知
          </span>
          <span>
            <span className="block text-[13px] font-semibold text-ink">知识平台</span>
            <span className="mono block text-[10px] uppercase tracking-[0.12em] text-faint">
              Research Workspace
            </span>
          </span>
        </Link>

        <div className="relative z-10 max-w-lg">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/15 bg-primary-soft px-2.5 py-1 text-[11px] font-medium text-primary">
            <span className="h-1.5 w-1.5 rounded-full bg-primary" />
            AI 研究工作台
          </span>
          <h1 className="mt-5 text-[38px] font-semibold leading-[1.18] tracking-tight text-ink">
            把资料变成
            <br />
            可追溯的知识。
          </h1>
          <p className="mt-5 max-w-md text-pretty text-sm leading-6 text-muted">
            资料导入、解读、导图、问答、研究、仿真与笔记，共享同一个工作区与同一套证据链。
            AI 内容会标明来源或推断，写入都走可回溯的流程。
          </p>

          <div className="mt-8 flex items-center gap-4 rounded-xl border border-line bg-surface-subtle p-4">
            <TeacherMascot size={64} />
            <p className="text-[12px] leading-5 text-muted">
              “先读原文，再下结论。”我会沿着资料里的证据回答问题，并告诉你每句话从哪里来。
            </p>
          </div>

          <ul className="mt-8 flex flex-wrap gap-2 border-t border-line pt-5">
            {["原文可定位", "引用可追溯", "写入可回滚"].map((label) => (
              <li
                key={label}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] text-muted"
              >
                <Icon name="check" size={12} className="text-success" />
                {label}
              </li>
            ))}
          </ul>
        </div>

        <p className="text-caption text-faint">
          进度只来自真实任务状态 · 不使用虚构数据
        </p>
      </aside>

      <main className="flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-sm">
          <Link href="/w" className="mb-8 flex items-center gap-2 lg:hidden">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-base font-semibold text-white">
              知
            </span>
            <span className="text-[13px] font-semibold text-ink">知识平台</span>
          </Link>
          {children}
        </div>
      </main>
    </div>
  );
}
