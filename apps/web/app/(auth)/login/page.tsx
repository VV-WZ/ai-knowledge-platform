import { redirect } from "next/navigation";

import { LoginForm } from "@/components/auth/LoginForm";
import { serverApi } from "@/lib/server-api";
import type { User } from "@/lib/contracts";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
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

  return (
    <div>
      <h1 className="text-h2 font-semibold text-ink">登录</h1>
      <p className="mt-2 text-small text-muted">
        使用你的账号进入工作台。会话由后端 HttpOnly Cookie 管理。
      </p>
      <div className="mt-7">
        <LoginForm next={next} />
      </div>
      <p className="mt-6 text-caption text-faint">
        首次使用请先注册；密码至少 10 位。
      </p>
    </div>
  );
}
