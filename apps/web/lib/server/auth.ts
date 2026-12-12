import { createHash, randomBytes } from "node:crypto";
import { isIP } from "node:net";

import { argon2Verify, argon2id } from "hash-wasm";

import { noteSessionLookup, setTransactionGuc, withTransaction, type TxSql } from "@/lib/server/db";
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
  last_seen_at: Date | null;
};

type SessionUserRow = UserRow & {
  status: string;
  deleted_at: Date | null;
};

/**
 * Resolving a session costs seven round trips (begin, two GUC sets, two
 * selects, a last_seen write, commit). A page render fans out into four
 * parallel API calls that each authenticate, so cross-region latency was
 * multiplied by ~28. Cache the resolved user for a few seconds — long enough
 * to collapse one page render, short enough that a logout or revoke is seen
 * almost immediately. Tenant data still goes through RLS on every query.
 */
const SESSION_CACHE_TTL_MS = 10_000;
const SESSION_CACHE_MAX = 1_000;
const SESSION_TOUCH_MS = 60_000;

type CachedSessionUser = { user: UserOut; expiresAt: number };
type SessionStore = {
  users: Map<string, CachedSessionUser>;
  pending: Map<string, Promise<UserOut | null>>;
};
/**
 * Keep the cache on globalThis: Next.js bundles server code into separate SSR
 * and route-handler chunks, and per-chunk maps would resolve the same cookie
 * several times during one page render. A page fan-out now shares one lookup.
 */
const SESSION_STORE_KEY = Symbol.for("kb.sessionUserStore");
function sessionStore(): SessionStore {
  const holder = globalThis as typeof globalThis & { [SESSION_STORE_KEY]?: SessionStore };
  if (!holder[SESSION_STORE_KEY]) {
    holder[SESSION_STORE_KEY] = { users: new Map(), pending: new Map() };
  }
  return holder[SESSION_STORE_KEY];
}

function cacheKey(token: string): string {
  return hashSessionToken(token).toString("hex");
}

function readCachedUser(key: string): CachedSessionUser | null {
  const entry = sessionStore().users.get(key);
  if (!entry) {
    return null;
  }
  if (entry.expiresAt <= Date.now()) {
    sessionStore().users.delete(key);
    return null;
  }
  return entry;
}

function writeCachedUser(key: string, user: UserOut, sessionExpiresAt: number): void {
  const store = sessionStore();
  if (store.users.size >= SESSION_CACHE_MAX) {
    const oldest = store.users.keys().next().value;
    if (oldest !== undefined) {
      store.users.delete(oldest);
    }
  }
  const expiresAt = Math.min(Date.now() + SESSION_CACHE_TTL_MS, sessionExpiresAt);
  store.users.set(key, { user, expiresAt });
}

function forgetCachedUser(token: string): void {
  const key = cacheKey(token);
  sessionStore().users.delete(key);
  sessionStore().pending.delete(key);
}

/** Seed the cache when a session is just created, so the next page load hits. */
export function rememberSessionUser(token: string, user: UserOut, expiresAt: Date): void {
  writeCachedUser(cacheKey(token), user, expiresAt.getTime());
}

/**
 * Resolve a cookie token with four network round trips instead of seven:
 *   begin -> [timeout+hash GUC | session row] -> [user GUC | user row | touch] -> commit
 * The GUC writes are separate statements (RLS reads them before the row scan),
 * but each pair is pipelined on the same connection, so the two statements cost
 * one round trip. Tenant data still goes through RLS on every later query.
 */
async function resolveSessionUncached(
  token: string,
): Promise<{ user: UserOut; expiresAt: number } | null> {
  const digest = hashSessionToken(token);
  const digestHex = digest.toString("hex");
  return withTransaction(async (tx) => {
    const guard = tx`
      select set_config('statement_timeout', ${String(Number(process.env.APP_DB_STATEMENT_TIMEOUT_MS) || 6000)}, true),
             set_config('app.session_token_hash', ${digestHex}, true)
    `;
    const sessionQuery = tx<SessionRow[]>`
      select id, user_id, expires_at, revoked_at, last_seen_at
      from sessions
      where token_hash = ${digest}
      limit 1
    `;
    const [, sessions] = await Promise.all([guard, sessionQuery]);
    const session = sessions[0];
    if (!session || session.revoked_at !== null) {
      return null;
    }
    const sessionExpiresAt = new Date(session.expires_at).getTime();
    if (sessionExpiresAt <= Date.now()) {
      return null;
    }

    const userContext = tx`select set_config('app.user_id', ${session.user_id}, true)`;
    const userQuery = tx<SessionUserRow[]>`
      select id, email, display_name, locale, timezone, is_admin, created_at, status, deleted_at
      from users
      where id = ${session.user_id}
      limit 1
    `;
    // last_seen_at only needs minute-level accuracy; skipping the write on
    // most requests keeps it off the critical path.
    const lastSeen = session.last_seen_at ? new Date(session.last_seen_at).getTime() : 0;
    const touch =
      Date.now() - lastSeen > SESSION_TOUCH_MS
        ? tx`update sessions set last_seen_at = now() where id = ${session.id}`
        : Promise.resolve([]);
    const [, users] = await Promise.all([userContext, userQuery, touch]);
    const user = users[0];
    if (!user || user.status !== "active" || user.deleted_at !== null) {
      return null;
    }
    return { user: toUserOut(user), expiresAt: sessionExpiresAt };
  });
}

export async function resolveSessionUser(token: string | null): Promise<UserOut | null> {
  if (!token) {
    return null;
  }
  const key = cacheKey(token);
  const cached = readCachedUser(key);
  if (cached) {
    noteSessionLookup(true);
    return cached.user;
  }
  const pending = sessionStore().pending.get(key);
  if (pending) {
    noteSessionLookup(true);
    return pending;
  }
  noteSessionLookup(false);
  const promise = resolveSessionUncached(token)
    .then((result) => {
      if (result) {
        // Cap by the real session expiry; the short TTL keeps logout/revoke
        // visible almost immediately.
        writeCachedUser(key, result.user, result.expiresAt);
      }
      return result?.user ?? null;
    })
    .finally(() => {
      sessionStore().pending.delete(key);
    });
  sessionStore().pending.set(key, promise);
  return promise;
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
  forgetCachedUser(token);
  const digest = hashSessionToken(token);
  await setTransactionGuc(tx, "app.session_token_hash", digest.toString("hex"));
  await tx`delete from sessions where token_hash = ${digest}`;
}
