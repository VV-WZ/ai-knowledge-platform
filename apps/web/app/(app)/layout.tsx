import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { Sidebar } from "@/components/shell/Sidebar";
import { Topbar } from "@/components/shell/Topbar";
import { ErrorState } from "@/components/ui/States";
import type { User, Workspace } from "@/lib/contracts";
import { serverApi } from "@/lib/server-api";
import { sessionCookieName } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await serverApi<User>("/api/v1/users/me");
  if (!session.ok) {
    if (session.status === 401) {
      // A browser that still carries the session cookie but is rejected had an
      // expired or revoked session. Say so once instead of dropping the user on
      // a bare login form that looks like a logout.
      const cookieStore = await cookies();
      const hadSession = Boolean(cookieStore.get(sessionCookieName())?.value);
      redirect(hadSession ? "/login?expired=1" : "/login");
    }
    return (
      <div className="mx-auto flex min-h-screen max-w-2xl items-center px-5">
        <ErrorState
          title="服务暂时不可用"
          message={`${session.error}。页面不会在数据不可用时展示伪造内容。`}
          action={
            <a
              href="/w"
              className="inline-flex h-9 items-center rounded-sm border border-line bg-surface px-4 text-body text-ink hover:bg-surface-hover"
            >
              重新加载
            </a>
          }
        />
      </div>
    );
  }

  const workspaces = await serverApi<Workspace[]>("/api/v1/workspaces");
  const workspaceList = workspaces.ok ? workspaces.data : [];

  return (
    <>
      <Sidebar user={session.data} workspaces={workspaceList} />
      <div className="transition-[padding] duration-180 ease-signal md:pl-[var(--kb-sidebar-w)]">
        <Topbar user={session.data} workspaces={workspaceList} />
        <main className="min-h-[calc(100vh-3.5rem)] pb-10">{children}</main>
      </div>
    </>
  );
}
