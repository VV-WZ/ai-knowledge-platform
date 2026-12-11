import { redirect } from "next/navigation";

import { LoginForm } from "@/components/auth/LoginForm";
import { serverApi } from "@/lib/server-api";
import type { User } from "@/lib/contracts";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; expired?: string }>;
}) {
  const session = await serverApi<User>("/api/v1/users/me");
  if (session.ok) {
    redirect("/w");
  }

  const params = await searchParams;
  const next =
    params.next && params.next.startsWith("/") && !params.next.startsWith("//")
      ? params.next
      : "/w";
  const expired = params.expired === "1";

  return (
    <div>
      <h1 className="text-h2 font-semibold text-ink">登录</h1>
      <p className="mt-2 text-small text-muted">
        使用你的账号进入工作台。会话由后端 HttpOnly Cookie 管理。
      </p>
      {expired ? (
        <div
          role="status"
          className="mt-4 rounded-sm border border-amber/40 bg-amber/10 px-3 py-2 text-small text-amber"
        >
          登录状态已过期或已被吊销，请重新登录后继续刚才的操作。本次提示只出现一次。
        </div>
      ) : null}
      <div className="mt-7">
        <LoginForm next={next} />
      </div>
      <p className="mt-6 text-caption text-faint">
        首次使用请先注册；密码至少 10 位。
      </p>
    </div>
  );
}
