import postgres from "postgres";

import { ApiError } from "@/lib/server/errors";

export type Sql = postgres.Sql;
export type TxSql = postgres.TransactionSql;

/**
 * Bound every database operation. A Supavisor connection can accept the
 * handshake and then never answer a query (saturated pooler, half-open socket,
 * or a connection the platform's NAT silently dropped). postgres.js has no
 * per-query timeout, so without this guard a request waits for the gateway's
 * 30s first-byte timeout and the process never recovers.
 */
const DEFAULT_TRANSACTION_TIMEOUT_MS = 10_000;
const DEFAULT_STATEMENT_TIMEOUT_MS = 6_000;
const DEFAULT_HEALTH_TIMEOUT_MS = 4_000;
const POOL_CLOSE_TIMEOUT_MS = 1_000;

/**
 * In-container measurements showed a brand-new Supavisor session costs
 * ~2-3s and occasionally stalls, while an established one answers in
 * ~200-660ms. Before reusing a connection that has been idle for a few
 * seconds, probe it so a silently dropped socket is replaced instead of
 * blocking the request for the whole transaction budget.
 */
const LIVE_IDLE_THRESHOLD_MS = 5_000;
const LIVE_PROBE_TIMEOUT_MS = 2_000;
const LIVE_RECONNECT_TIMEOUT_MS = 6_000;

/**
 * A freshly started container has no pooled socket yet: the first query pays
 * the full DNS + TCP + TLS + Supavisor auth handshake. Measured in-container
 * against aws-1-us-west-2 that is ~2.8-3s, which is longer than both the 2s
 * liveness probe and the 4s warm health budget. Those budgets are only meant
 * for reusing an established socket, so until the first query has succeeded
 * they must not apply or cold start answers 503 before the socket is even up.
 */
const COLD_START_GRACE_MS = 8_000;

function hasCompletedQuery(): boolean {
  return lastDatabaseSuccessAt > 0;
}

let lastDatabaseSuccessAt = 0;

function envInt(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.trunc(value) : fallback;
}

function transactionTimeoutMs(): number {
  return envInt("APP_DB_QUERY_TIMEOUT_MS", DEFAULT_TRANSACTION_TIMEOUT_MS);
}

function statementTimeoutMs(): number {
  return envInt("APP_DB_STATEMENT_TIMEOUT_MS", DEFAULT_STATEMENT_TIMEOUT_MS);
}

function healthTimeoutMs(): number {
  const configured = envInt("APP_DB_HEALTH_TIMEOUT_MS", DEFAULT_HEALTH_TIMEOUT_MS);
  // Readiness is the first caller on a cold instance, so its budget has to
  // cover the initial handshake too; otherwise the platform sees 503 while the
  // connection is still being established and restarts a healthy instance.
  return hasCompletedQuery() ? configured : Math.max(configured, COLD_START_GRACE_MS);
}

/** Raised when a database operation exceeds its local deadline. */
export class DatabaseUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DatabaseUnavailableError";
  }
}

function withDeadline<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new DatabaseUnavailableError(`${label} exceeded ${ms}ms`));
    }, ms);
  });
  return Promise.race([work, deadline]).finally(() => {
    if (timer) {
      clearTimeout(timer);
    }
  });
}

/**
 * The Python services store a SQLAlchemy DSN such as
 * `postgresql+asyncpg://...`. postgres.js only understands the plain
 * `postgres://` / `postgresql://` schemes, so strip the dialect suffix.
 */
function normalizeDatabaseUrl(raw: string): string {
  return raw
    .replace(/^postgresql\+[a-z0-9_]+:\/\//i, "postgresql://")
    .replace(/^postgres\+[a-z0-9_]+:\/\//i, "postgres://");
}

function sslRequired(): boolean {
  const value = (process.env.APP_DB_SSL ?? "true").trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes" || value === "require";
}

const globalForDb = globalThis as typeof globalThis & {
  __kbSql?: Sql;
  __kbSqlGeneration?: number;
  __kbShutdownHook?: boolean;
};

type SqlHandle = { sql: Sql; generation: number };

let poolCloseInFlight: Promise<void> | null = null;
let liveCheckInFlight: Promise<void> | null = null;

function acquireSql(): SqlHandle {
  return { sql: getSql(), generation: globalForDb.__kbSqlGeneration ?? 0 };
}

export function getSql(): Sql {
  if (globalForDb.__kbSql) {
    return globalForDb.__kbSql;
  }
  const raw = process.env.APP_DATABASE_URL;
  if (!raw) {
    throw new Error("APP_DATABASE_URL is not set");
  }
  // Small pool: serverless/edge runtimes multiply instances, and Supavisor
  // already pools. prepare=false is required when the connection goes through
  // the Supabase transaction pooler on port 6543.
  const sql = postgres(normalizeDatabaseUrl(raw), {
    max: envInt("APP_DB_POOL_MAX", 2),
    // Keep the two connections warm. Supavisor queues every new client, so
    // frequent reconnects add latency exactly when the pooler is busiest.
    // Dead sockets are handled by the per-operation deadline + pool reset.
    idle_timeout: 0,
    max_lifetime: 0,
    connect_timeout: 5,
    keep_alive: 10,
    prepare: false,
    ssl: sslRequired() ? "require" : false,
    onnotice: () => undefined,
  });
  globalForDb.__kbSql = sql;
  globalForDb.__kbSqlGeneration = (globalForDb.__kbSqlGeneration ?? 0) + 1;
  registerShutdownHooks();
  return sql;
}

/**
 * Tear down the pool a failed operation was using so a socket the OS still
 * considers writable but the server will never answer cannot be reused. The
 * generation check is essential: when several requests time out together,
 * only the one whose generation is still current may reset. Otherwise a late
 * timeout would destroy the fresh pool a retry just created and turn one slow
 * query into a reset storm.
 */
export async function resetSqlPool(generation?: number): Promise<void> {
  const current = globalForDb.__kbSql;
  if (!current) {
    return;
  }
  if (generation !== undefined && globalForDb.__kbSqlGeneration !== generation) {
    return;
  }
  globalForDb.__kbSql = undefined;
  // Several page-level requests can hit the same timeout together. Closing the
  // same pool twice races two `end()` calls against the same sockets, so all
  // callers share one close operation.
  if (!poolCloseInFlight) {
    poolCloseInFlight = Promise.race([
      current.end({ timeout: 0 }).catch(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, POOL_CLOSE_TIMEOUT_MS)),
    ]).then(() => {
      poolCloseInFlight = null;
    });
  }
  await poolCloseInFlight;
}

/**
 * Close pooled sockets on platform shutdown. Supavisor keeps a server-side
 * pool slot per client connection, so an instance killed without closing its
 * sockets can starve the next instance of slots.
 */
function registerShutdownHooks(): void {
  if (globalForDb.__kbShutdownHook) {
    return;
  }
  globalForDb.__kbShutdownHook = true;
  const close = () => {
    void resetSqlPool();
  };
  process.once("SIGTERM", close);
  process.once("SIGINT", close);
}

const TRANSIENT_NETWORK_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ECONNABORTED",
  "ETIMEDOUT",
  "EPIPE",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENOTFOUND",
  "EAI_AGAIN",
]);

function transientCode(error: unknown): string | null {
  if (error instanceof DatabaseUnavailableError) {
    return "DB_TIMEOUT";
  }
  if (typeof error !== "object" || error === null) {
    return null;
  }
  const code = (error as { code?: unknown }).code;
  if (typeof code !== "string") {
    return null;
  }
  if (code.startsWith("CONNECTION_") || code === "CONNECT_TIMEOUT") {
    return code;
  }
  // Class 08 = connection exceptions; 57014 statement cancelled (our own
  // statement_timeout); 53300 too many connections; 57P01/57P03 admin
  // shutdown / cannot connect now.
  if (code.startsWith("08") || code === "57014" || code === "53300" || code === "57P01" || code === "57P03") {
    return code;
  }
  return TRANSIENT_NETWORK_CODES.has(code) ? code : null;
}

function databaseUnavailable(cause: unknown): ApiError {
  return new ApiError(503, "database_unavailable", "数据库暂时不可用，请稍后重试", {
    reason: transientCode(cause) ?? "unknown",
  });
}

/**
 * Reuse of a pooled socket that the pooler already dropped is the failure mode
 * that produced the 30s hangs. Before handing the pool to a real operation,
 * probe a connection that has been idle long enough to be suspect, and replace
 * the whole pool when the probe does not answer.
 */
async function ensureLive(): Promise<void> {
  // No query has succeeded in this process yet, so there is no reused socket to
  // validate. Probing here would spend the 2s probe budget on the initial
  // cross-region Supavisor handshake, time out, and tear the pool down while it
  // is still connecting; the caller then answered 503. That is exactly how the
  // first request after a cold start failed. Let the operation dial under its
  // own read/write deadline instead.
  if (!hasCompletedQuery()) {
    return;
  }
  if (Date.now() - lastDatabaseSuccessAt < LIVE_IDLE_THRESHOLD_MS) {
    return;
  }
  // A page load fires several API calls at once. Without single-flight each of
  // them probes, times out and resets the same pool, which tears down sockets
  // the others are using and turns one slow probe into a reset storm.
  if (!liveCheckInFlight) {
    liveCheckInFlight = probeLive().finally(() => {
      liveCheckInFlight = null;
    });
  }
  return liveCheckInFlight;
}

async function probeLive(): Promise<void> {
  const handle = acquireSql();
  const started = Date.now();
  try {
    await withDeadline(handle.sql`select 1`, LIVE_PROBE_TIMEOUT_MS, "liveness probe");
    lastDatabaseSuccessAt = Date.now();
    console.error("[web-db] liveness ok", {
      ms: Date.now() - started,
      generation: handle.generation,
    });
  } catch (error) {
    const code = transientCode(error);
    if (!code) {
      throw error;
    }
    console.error("[web-db] stale pooled connection", {
      code,
      ms: Date.now() - started,
      generation: handle.generation,
    });
    await resetSqlPool(handle.generation);
    const fresh = acquireSql();
    const reconnectStarted = Date.now();
    await withDeadline(fresh.sql`select 1`, LIVE_RECONNECT_TIMEOUT_MS, "liveness reconnect");
    console.error("[web-db] liveness reconnect ok", {
      ms: Date.now() - reconnectStarted,
      generation: fresh.generation,
    });
    lastDatabaseSuccessAt = Date.now();
  }
}

/**
 * Run one operation, and on a transient connection failure reset the pool that
 * operation used and try exactly once more on a fresh pool. Non-transient
 * errors (constraint violations, bad SQL) are returned to the caller unchanged.
 */
async function runWithSingleRetry<T>(
  operation: (handle: SqlHandle) => Promise<T>,
  options: { skipLiveness?: boolean } = {},
): Promise<T> {
  if (!options.skipLiveness) {
    try {
      await ensureLive();
    } catch (error) {
      if (transientCode(error)) {
        throw databaseUnavailable(error);
      }
      throw error;
    }
  }
  const handle = acquireSql();
  const started = Date.now();
  try {
    const result = await operation(handle);
    const ms = Date.now() - started;
    if (ms > 1_500) {
      console.error("[web-db] slow operation", { ms, generation: handle.generation });
    }
    lastDatabaseSuccessAt = Date.now();
    return result;
  } catch (error) {
    const code = transientCode(error);
    if (!code) {
      console.error("[web-db] query failed", {
        code: (error as { code?: unknown }).code ?? null,
        message: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
    console.error("[web-db] transient failure", {
      code,
      ms: Date.now() - started,
      generation: handle.generation,
    });
    // A local deadline means Supavisor never answered the statement. The
    // socket is still "busy" from postgres.js's perspective, so the pool must
    // be replaced; retrying immediately would queue behind that socket and
    // push the response past the gateway's 30s limit.
    if (code === "DB_TIMEOUT") {
      await resetSqlPool(handle.generation);
      // One bounded retry on a brand-new connection. A fresh Supavisor session
      // costs ~2s across regions, so 6s recovers from a stall while keeping the
      // whole response under the gateway's 30s limit.
      const retryHandle = acquireSql();
      try {
        const result = await withDeadline(operation(retryHandle), 6_000, "timeout retry");
        lastDatabaseSuccessAt = Date.now();
        return result;
      } catch (retryError) {
        await resetSqlPool(retryHandle.generation);
        if (transientCode(retryError)) {
          throw databaseUnavailable(retryError);
        }
        throw retryError;
      }
    }
    const retryHandle = acquireSql();
    try {
      return await operation(retryHandle);
    } catch (retryError) {
      if (transientCode(retryError) === "DB_TIMEOUT") {
        await resetSqlPool(retryHandle.generation);
      }
      if (transientCode(retryError)) {
        throw databaseUnavailable(retryError);
      }
      throw retryError;
    }
  }
}

/**
 * Run work inside a transaction. Callers must set `app.user_id` with
 * `set_config(..., true)` before touching tenant tables: every business table
 * is ENABLE + FORCE RLS and filtered by that GUC.
 *
 * The first statement sets a transaction-local `statement_timeout`. Doing the
 * per-statement guard on the server keeps nested `tx` SQL fragments (used for
 * conditional WHERE clauses and `in (...)` lists) intact; wrapping the tagged
 * template in a Promise on the client would turn those fragments into query
 * parameters. The outer deadline still bounds connection acquisition and
 * queueing inside Supavisor, where a server-side timer has not started yet.
 */
export async function withTransaction<T>(
  fn: (tx: TxSql) => Promise<T>,
  options: { timeoutMs?: number } = {},
): Promise<T> {
  const statementTimeout = String(statementTimeoutMs());
  const deadline = options.timeoutMs ?? transactionTimeoutMs();
  return runWithSingleRetry((handle) =>
    withDeadline(
      handle.sql.begin(async (tx) => {
        await tx`select set_config('statement_timeout', ${statementTimeout}, true)`;
        return fn(tx);
      }) as Promise<T>,
      deadline,
      "transaction",
    ),
  );
}

/** Bounded database readiness probe used by `/readyz`. */
export async function dbPing(): Promise<void> {
  // The probe itself is the liveness check, so skip the extra pre-flight round
  // trip; a dead socket trips the short health deadline and the retry dials a
  // fresh connection.
  await runWithSingleRetry(
    (handle) => withDeadline(handle.sql`select 1`, healthTimeoutMs(), "health probe"),
    { skipLiveness: true },
  );
}

export async function setTransactionGuc(tx: TxSql, key: string, value: string): Promise<void> {
  await tx`select set_config(${key}, ${value}, true)`;
}

export async function setCurrentUser(tx: TxSql, userId: string): Promise<void> {
  await setTransactionGuc(tx, "app.user_id", userId);
}
