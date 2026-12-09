"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { clientApi } from "@/lib/client-api";
import type { AuthOut } from "@/lib/contracts";

const inputClass =
  "h-10 w-full rounded-sm border border-line bg-surface px-3 text-sm text-ink outline-none transition-colors placeholder:text-faint focus:border-signal/50 focus:ring-2 focus:ring-signal/15";

const labelClass = "mb-1.5 block text-small font-medium text-ink";

export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const result = await clientApi<AuthOut>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.push(next);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div>
        <label htmlFor="email" className={labelClass}>
          邮箱
        </label>
        <input
          id="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className={inputClass}
          placeholder="you@example.com"
        />
      </div>
      <div>
        <label htmlFor="password" className={labelClass}>
          密码
        </label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className={inputClass}
          placeholder="至少 10 位"
        />
      </div>
      {error ? (
        <p className="rounded-sm border border-cinnabar/25 bg-cinnabar/5 px-3 py-2 text-small text-cinnabar">
          {error}
        </p>
      ) : null}
      <Button type="submit" variant="primary" size="lg" className="w-full" disabled={pending}>
        {pending ? "登录中…" : "登录"}
      </Button>
      <p className="text-center text-small text-muted">
        还没有账号？{" "}
        <Link href="/register" className="text-signal hover:underline">
          创建账号
        </Link>
      </p>
    </form>
  );
}
