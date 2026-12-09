import { redirect } from "next/navigation";

import { RegisterForm } from "@/components/auth/RegisterForm";
import { serverApi } from "@/lib/server-api";
import type { User } from "@/lib/contracts";

export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  const session = await serverApi<User>("/api/v1/users/me");
  if (session.ok) {
    redirect("/w");
  }

  return (
    <div>
      <h1 className="text-h2 font-semibold text-ink">创建账号</h1>
      <p className="mt-2 text-small text-muted">
        注册后会自动登录；你的工作区、资料与记忆相互隔离。
      </p>
      <div className="mt-7">
        <RegisterForm />
      </div>
    </div>
  );
}
