"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { clientApi } from "@/lib/client-api";

export function LogoutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function onClick() {
    setPending(true);
    await clientApi("/api/v1/auth/logout", { method: "POST" });
    setPending(false);
    router.push("/login");
    router.refresh();
  }

  return (
    <Button variant="secondary" onClick={onClick} disabled={pending}>
      {pending ? "退出中…" : "退出登录"}
    </Button>
  );
}
