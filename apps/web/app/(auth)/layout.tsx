import Link from "next/link";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-line bg-surface px-10 py-10 lg:flex">
        <Link href="/w" className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-sm bg-ink font-display text-lg font-semibold text-paper">
            墨
          </span>
          <span>
            <span className="block text-small font-semibold text-ink">知识平台</span>
            <span className="mono block text-[10px] text-faint">Ink &amp; Signal</span>
          </span>
        </Link>

        <div className="relative z-10 max-w-lg">
          <p className="text-caption uppercase tracking-[0.2em] text-faint">
            七个镜头 · 同一份知识资产
          </p>
          <h1 className="mt-4 font-display text-[40px] font-semibold leading-[1.2] text-ink">
            像纸一样安静，
            <br />
            像仪器一样精确。
          </h1>
          <p className="mt-5 max-w-md text-pretty text-sm leading-6 text-muted">
            资料导入、解读、导图、问答、研究、仿真与笔记，共享同一个工作区与同一套证据链。
            所有 AI 内容都会标明来源或推断，所有写入都走提案。
          </p>
          <dl className="mt-8 grid grid-cols-3 gap-4 border-t border-line pt-5">
            {[
              ["8", "镜头"],
              ["3", "层导航"],
              ["1", "证据链"],
            ].map(([value, label]) => (
              <div key={label}>
                <dt className="mono text-2xl font-medium text-ink">{value}</dt>
                <dd className="mt-1 text-caption text-muted">{label}</dd>
              </div>
            ))}
          </dl>
        </div>

        <p className="text-caption text-faint">
          Mote 墨点 · 进度只来自真实任务状态
        </p>

        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 top-1/3 h-80 w-80 rounded-full border border-signal/20 bg-signal/5"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-6 top-1/3 h-56 w-56 rounded-full border border-amber/20 bg-amber/5"
        />
      </aside>

      <main className="flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-sm">
          <Link href="/w" className="mb-8 flex items-center gap-2 lg:hidden">
            <span className="flex h-9 w-9 items-center justify-center rounded-sm bg-ink font-display text-base font-semibold text-paper">
              墨
            </span>
            <span className="text-small font-semibold text-ink">知识平台</span>
          </Link>
          {children}
        </div>
      </main>
    </div>
  );
}
