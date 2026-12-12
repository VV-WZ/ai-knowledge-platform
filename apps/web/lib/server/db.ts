import { AsyncLocalStorage } from "node:async_hooks";

import postgres from "postgres";

import { ApiError } from "@/lib/server/errors";

export type Sql = postgres.Sql;
export type TxSql = postgres.TransactionSql;
type ReservedSql = postgres.ReservedSql;

/**
 * Per-request database meter. It counts the statements a single HTTP request
 * actually puts on the wire (including BEGIN/COMMIT and session resolution) so
 * latency work is driven by the round-trip distribution instead of guesses.
 * Only surfaced when APP_DB_DIAG=1.
 */
export type DbMeter = { statements: number; wallMs: number; session: "hit" | "miss" | null };

const dbMeterStore = new AsyncLocalStorage<DbMeter>();

export async function withDbMeter<T>(fn: () => Promise<T>): Promise<{ value: T; meter: DbMeter }> {
  const meter: DbMeter = { statements: 0, wallMs: 0, session: null };
  const value = await dbMeterStore.run(meter, fn);
  return { value, meter };
}

export function noteSessionLookup(hit: boolean): void {
  const meter = dbMeterStore.getStore();
  if (meter && meter.session === null) {
    meter.session = hit ? "hit" : "miss";
  }
}

function noteStatement(count = 1): void {
  const meter = dbMeterStore.getStore();
  if (meter) {
    meter.statements += count;
  }
}

function meteredTx(tx: TxSql): TxSql {
  return new Proxy(tx, {
    apply(target, thisArg, args) {
      const first = args[0] as { raw?: unknown } | undefined;
      if (Array.isArray(first) && Array.isArray(first.raw)) {
        noteStatement();
      }
      return Reflect.apply(target, thisArg, args);
    },
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") {
        return value;
      }
      if (prop === "unsafe") {
        return (...args: unknown[]) => {
          noteStatement();
          return (value as (...inner: unknown[]) => unknown).apply(target, args);
        };
      }
      return value.bind(target);
    },
  }) as TxSql;
}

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

/**
 * Raised when the pool could not hand out a connection before the deadline.
 * This is a queueing signal, not evidence of a broken socket: the connections
 * are healthy, there are simply more concurrent operations than `max`. It must
 * never trigger `resetSqlPool()`, because ending the pool rejects every query
 * the other in-flight requests are running (`CONNECTION_DESTROYED`).
 */
export class PoolQueueTimeoutError extends DatabaseUnavailableError {
  constructor(message: string) {
    super(message);
    this.name = "PoolQueueTimeoutError";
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
  __kbDbSlots?: DbSlots;
};

type SqlHandle = { sql: Sql; generation: number };

type SlotWaiter = {
  resolve: () => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  settled: boolean;
};

type DbSlots = { inUse: number; waiters: SlotWaiter[] };

/**
 * Slots live on globalThis because Next.js bundles the server code into
 * separate SSR and route-handler chunks. Each chunk would otherwise get its own
 * counter while sharing the single pool in `__kbSql`, and the two counters
 * together would let more work in than the pool can hand out.
 */
function dbSlots(): DbSlots {
  if (!globalForDb.__kbDbSlots) {
    globalForDb.__kbDbSlots = { inUse: 0, waiters: [] };
  }
  return globalForDb.__kbDbSlots;
}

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
    await acquireSlot(LIVE_PROBE_TIMEOUT_MS);
  } catch (error) {
    if (error instanceof PoolQueueTimeoutError) {
      // Every connection is busy serving real requests. That proves the pool is
      // alive, so skip the probe instead of tearing it down and rejecting those
      // requests with CONNECTION_DESTROYED.
      console.error("[web-db] liveness probe skipped", {
        reason: "pool_busy",
        ms: Date.now() - started,
        generation: handle.generation,
      });
      return;
    }
    throw error;
  }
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
  } finally {
    releaseSlot();
  }
}

/**
 * Connection slots mirror the pool's `max`. Waiting for a slot is the queue
 * wait, and it has its own deadline: when it expires the connections are busy
 * but healthy, so the pool must not be torn down. postgres.js has no hook for
 * "connection acquired", so this marker is what separates queueing from a
 * statement that actually ran and never answered.
 */
function releaseSlot(): void {
  const slots = dbSlots();
  const next = slots.waiters.shift();
  if (next) {
    next.settled = true;
    clearTimeout(next.timer);
    next.resolve();
    return;
  }
  if (slots.inUse > 0) {
    slots.inUse -= 1;
  }
}

async function acquireSlot(timeoutMs: number): Promise<void> {
  const slots = dbSlots();
  if (slots.inUse < envInt("APP_DB_POOL_MAX", 2)) {
    slots.inUse += 1;
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const waiter: SlotWaiter = {
      settled: false,
      resolve,
      reject,
      timer: setTimeout(() => {
        if (waiter.settled) {
          return;
        }
        waiter.settled = true;
        const index = slots.waiters.indexOf(waiter);
        if (index >= 0) {
          slots.waiters.splice(index, 1);
        }
        reject(new PoolQueueTimeoutError(`connection acquire exceeded ${timeoutMs}ms`));
      }, timeoutMs),
    };
    slots.waiters.push(waiter);
  });
}

/**
 * Run one operation, and on a transient connection failure reset the pool that
 * operation used and try exactly once more on a fresh pool. Non-transient
 * errors (constraint violations, bad SQL) are returned to the caller unchanged.
 *
 * A `PoolQueueTimeoutError` is deliberately *not* retried and *not* reset: it
 * means the pool was busy, so the connections are healthy and ending the pool
 * would reject every query the other in-flight requests are running.
 */
async function runWithSingleRetry<T>(
  operation: (sql: Sql) => Promise<T>,
  options: { skipLiveness?: boolean; timeoutMs?: number } = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? transactionTimeoutMs();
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
  const attempt = async (target: SqlHandle, timeout: number): Promise<T> => {
    await acquireSlot(timeout);
    try {
      return await withDeadline(operation(target.sql), timeout, "operation");
    } finally {
      releaseSlot();
    }
  };
  try {
    const result = await attempt(handle, timeoutMs);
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
    if (error instanceof PoolQueueTimeoutError) {
      console.error("[web-db] pool queue timeout", {
        code,
        ms: Date.now() - started,
        generation: handle.generation,
      });
      throw databaseUnavailable(error);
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
        const result = await attempt(retryHandle, 6_000);
        lastDatabaseSuccessAt = Date.now();
        return result;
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
    const retryHandle = acquireSql();
    try {
      return await attempt(retryHandle, timeoutMs);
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
 * parameters. The deadline bounds the transaction itself; waiting for a pool
 * slot is bounded separately by `acquireSlot`.
 */
export async function withTransaction<T>(
  fn: (tx: TxSql) => Promise<T>,
  options: { timeoutMs?: number } = {},
): Promise<T> {
  const deadline = options.timeoutMs ?? transactionTimeoutMs();
  const started = Date.now();
  const meter = dbMeterStore.getStore();
  return runWithSingleRetry(
    (connection) =>
      connection.begin(async (tx) => {
        noteStatement();
        const scoped = meteredTx(tx);
        try {
          const result = await fn(scoped);
          const contextError = takeContextError(scoped);
          if (contextError) {
            throw contextError;
          }
          return result;
        } finally {
          noteStatement();
        }
      }) as Promise<T>,
    { timeoutMs: deadline },
  ).finally(() => {
    if (meter) {
      meter.wallMs += Date.now() - started;
    }
  });
}

/** Bounded database readiness probe used by `/readyz`. */
export async function dbPing(): Promise<void> {
  // The probe itself is the liveness check, so skip the extra pre-flight round
  // trip; a dead socket trips the short health deadline and the retry dials a
  // fresh connection. A queue timeout leaves the pool untouched.
  await runWithSingleRetry((connection) => connection`select 1`, {
    skipLiveness: true,
    timeoutMs: healthTimeoutMs(),
  });
}

export async function setTransactionGuc(tx: TxSql, key: string, value: string): Promise<void> {
  await tx`select set_config(${key}, ${value}, true)`;
}

/**
 * Authenticated request context. One statement sets both the per-statement
 * timeout and the tenant GUC, so every authenticated request saves a round trip
 * compared with two separate `set_config` calls.
 */
const contextErrors = new WeakMap<TxSql, unknown>();

/**
 * Queues the context statement without awaiting it. The next statement issued
 * by the handler therefore pipelines with it on the same connection, saving a
 * network round trip. The write still reaches PostgreSQL before the business
 * query (statements execute in wire order), and any failure is rethrown when
 * `withTransaction` finishes.
 */
export function setCurrentUser(tx: TxSql, userId: string): void {
  const query = tx`
    select set_config('statement_timeout', ${String(statementTimeoutMs())}, true),
           set_config('app.user_id', ${userId}, true)
  `;
  query.catch((error: unknown) => {
    contextErrors.set(tx, error);
  });
}

export function takeContextError(tx: TxSql): unknown {
  const error = contextErrors.get(tx);
  contextErrors.delete(tx);
  return error;
}

/** Server-side timeout guard for transactions that do not authenticate. */
export async function setStatementTimeout(tx: TxSql): Promise<void> {
  await tx`select set_config('statement_timeout', ${String(statementTimeoutMs())}, true)`;
}
