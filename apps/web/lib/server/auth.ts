import { createHash, randomBytes } from "node:crypto";
import { isIP } from "node:net";

import { argon2Verify, argon2id } from "hash-wasm";

import { setTransactionGuc, withTransaction, type TxSql } from "@/lib/server/db";
import { unauthenticated } from "@/lib/server/errors";
import { toUserOut, type UserOut, type UserRow } from "@/lib/server/serialize";

/**
 * argon2-cffi defaults used by `services/backend/app/core/security.py`.
 * hash-wasm reads m/t/p from an existing encoded hash when verifying, so
 * hashes produced by either runtime stay mutually verifiable.
 */
const ARGON2 = {
  memorySize: 65536,
  iterations: 3,
  parallelism: 4,
  hashLength: 32,
};

export function sessionCookieName(): string {
  const value = process.env.SESSION_COOKIE_NAME?.trim();
  return value ? value : "sid";
}

export function sessionCookieSecure(): boolean {
  const value = (process.env.SESSION_COOKIE_SECURE ?? "false").trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes";
}

export function sessionTtlSeconds(): number {
  const raw = Number(process.env.SESSION_TTL_DAYS);
  const days = Number.isFinite(raw) && raw > 0 ? raw : 30;
  return Math.floor(days * 24 * 3600);
}

export function newSessionToken(): string {
  // Equivalent to Python's secrets.token_urlsafe(32).
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): Buffer {
  return createHash("sha256").update(token, "utf8").digest();
}

export async function hashPassword(password: string): Promise<string> {
  return argon2id({
    password,
    salt: randomBytes(16),
    ...ARGON2,
    outputType: "encoded",
  });
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  try {
    return await argon2Verify({ password, hash: encoded });
  } catch {
    return false;
  }
}

export function validatePasswordStrength(password: string): string | null {
  if (password.length < 10) {
    return "密码至少 10 位";
  }
  if (!/[a-z]/.test(password)) {
    return "密码必须包含小写字母";
  }
  if (!/[A-Z]/.test(password)) {
    return "密码必须包含大写字母";
  }
  if (!/[0-9]/.test(password)) {
    return "密码必须包含数字";
  }
  return null;
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) {
    return null;
  }
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) {
      continue;
    }
    if (part.slice(0, index).trim() !== name) {
      continue;
    }
    const raw = part.slice(index + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

function cookieAttributes(): string {
  return `Path=/; HttpOnly; SameSite=Lax${sessionCookieSecure() ? "; Secure" : ""}`;
}

export function sessionCookie(token: string): string {
  return `${sessionCookieName()}=${token}; ${cookieAttributes()}; Max-Age=${sessionTtlSeconds()}`;
}

export function clearedSessionCookie(): string {
  return `${sessionCookieName()}=; ${cookieAttributes()}; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
}

export function clientIp(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  const candidate = (forwarded?.split(",")[0] ?? request.headers.get("x-real-ip") ?? "").trim();
  if (!candidate) {
    return null;
  }
  return isIP(candidate) ? candidate : null;
}

type SessionRow = {
  id: string;
  user_id: string;
  expires_at: Date;
  revoked_at: Date | null;
};

type SessionUserRow = UserRow & {
  status: string;
  deleted_at: Date | null;
};

export async function resolveSessionUser(token: string | null): Promise<UserOut | null> {
  if (!token) {
    return null;
  }
  const digest = hashSessionToken(token);
  return withTransaction(async (tx) => {
    await setTransactionGuc(tx, "app.session_token_hash", digest.toString("hex"));
    const sessions = await tx<SessionRow[]>`
      select id, user_id, expires_at, revoked_at
      from sessions
      where token_hash = ${digest}
      limit 1
    `;
    const session = sessions[0];
    if (!session || session.revoked_at !== null) {
      return null;
    }
    if (new Date(session.expires_at).getTime() <= Date.now()) {
      return null;
    }

    await setTransactionGuc(tx, "app.user_id", session.user_id);
    const users = await tx<SessionUserRow[]>`
      select id, email, display_name, locale, timezone, is_admin, created_at, status, deleted_at
      from users
      where id = ${session.user_id}
      limit 1
    `;
    const user = users[0];
    if (!user || user.status !== "active" || user.deleted_at !== null) {
      return null;
    }

    await tx`update sessions set last_seen_at = now() where id = ${session.id}`;
    return toUserOut(user);
  });
}

export async function requireUser(request: Request): Promise<UserOut> {
  const token = readCookie(request.headers.get("cookie"), sessionCookieName());
  const user = await resolveSessionUser(token);
  if (!user) {
    throw unauthenticated();
  }
  return user;
}

export async function deleteSessionByToken(tx: TxSql, token: string): Promise<void> {
  const digest = hashSessionToken(token);
  await setTransactionGuc(tx, "app.session_token_hash", digest.toString("hex"));
  await tx`delete from sessions where token_hash = ${digest}`;
}
