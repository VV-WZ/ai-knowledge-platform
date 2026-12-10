import postgres from "postgres";

export type Sql = postgres.Sql;
export type TxSql = postgres.TransactionSql;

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

const globalForDb = globalThis as typeof globalThis & { __kbSql?: Sql };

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
  //
  // The pool must not hold a half-open socket forever: on the contest runtime
  // an egress hiccup between the function container and Supabase leaves
  // postgres.js with a connection it still believes is alive, every later
  // query (even `select 1`) then waits until the gateway's 30s first-byte
  // timeout, and the process never recovers. Recycling idle connections
  // quickly plus TCP keepalive turns that into a retry instead of a hang.
  const sql = postgres(normalizeDatabaseUrl(raw), {
    max: 3,
    idle_timeout: 5,
    max_lifetime: 60,
    connect_timeout: 15,
    keep_alive: 10_000,
    prepare: false,
    ssl: sslRequired() ? "require" : false,
    onnotice: () => undefined,
  });
  globalForDb.__kbSql = sql;
  return sql;
}

/**
 * Run work inside a transaction. Callers must set `app.user_id` with
 * `set_config(..., true)` before touching tenant tables: every business table
 * is ENABLE + FORCE RLS and filtered by that GUC.
 */
export async function withTransaction<T>(fn: (tx: TxSql) => Promise<T>): Promise<T> {
  const sql = getSql();
  return sql.begin(async (tx) => fn(tx)) as Promise<T>;
}

export async function setTransactionGuc(tx: TxSql, key: string, value: string): Promise<void> {
  await tx`select set_config(${key}, ${value}, true)`;
}

export async function setCurrentUser(tx: TxSql, userId: string): Promise<void> {
  await setTransactionGuc(tx, "app.user_id", userId);
}
