import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { MobileNav, Sidebar } from "@/components/shell/Sidebar";
import { Topbar } from "@/components/shell/Topbar";
import { capabilityMap } from "@/components/shell/ReadinessMatrix";
import { ErrorState } from "@/components/ui/States";
import type { Capabilities, Ready, User, Workspace } from "@/lib/contracts";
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
          title="无法连接后端 API"
          message={`${session.error}。Web 端不会在 API 不可用时展示伪造数据。`}
          action={
            <a
              href="/w"
              className="inline-flex h-9 items-center rounded-sm border border-line bg-surface px-4 text-sm text-ink hover:bg-surface-hover"
            >
              重新加载
            </a>
          }
        />
      </div>
    );
  }

  const [workspaces, ready, capabilities] = await Promise.all([
    serverApi<Workspace[]>("/api/v1/workspaces"),
    serverApi<Ready>("/readyz"),
    serverApi<Capabilities>("/api/v1/capabilities"),
  ]);

  const workspaceList = workspaces.ok ? workspaces.data : [];
  const readyData = ready.ok ? ready.data : null;
  const capabilitiesData = capabilities.ok ? capabilities.data : null;
  const capabilityStatus = {
    ...(readyData?.components ?? {}),
    ...capabilityMap(capabilitiesData),
  };

  return (
    <>
      <Sidebar
        user={session.data}
        workspaces={workspaceList}
        capabilities={capabilityStatus}
      />
      <MobileNav />
      <div className="pb-20 md:pb-0 md:pl-[76px]">
        <Topbar
          user={session.data}
          workspaces={workspaceList}
          readiness={readyData?.status ?? "error"}
        />
        <main className="min-h-[calc(100vh-3.5rem)]">{children}</main>
      </div>
    </>
  );
}
