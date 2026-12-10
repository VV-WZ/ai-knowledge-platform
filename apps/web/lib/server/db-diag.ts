import { lookup } from "node:dns/promises";
import net from "node:net";
import tls from "node:tls";

import postgres from "postgres";

/**
 * In-container database diagnostics, enabled with `APP_DB_DIAG=1` and used
 * only while diagnosing the Supabase pooler hang. The FunctionWeb host gives
 * no shell, so the only way to compare the transaction pooler (6543), the
 * session pooler (5432) and a direct connection from the failing network is
 * to run the probes inside the container and return timings over HTTP.
 */

type Client = ReturnType<typeof postgres>;

export type Probe = { ok: boolean; ms: number; detail?: string };

type Variants = {
  host: string;
  port: string;
  user: string;
  tenant: string | null;
  url6543: string;
  url5432: string;
  urlDirect: string | null;
};

const PROBE_TIMEOUT_MS = 3_000;

const state = globalThis as typeof globalThis & {
  __kbDbDiagClients?: {
    pool6543: Client;
    pool5432: Client;
    poolDirect: Client | null;
  };
};

function elapsedMs(started: bigint): number {
  return Math.round(Number(process.hrtime.bigint() - started) / 1e5) / 10;
}

function brief(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const code = (error as { code?: unknown }).code;
    const message = (error as { message?: unknown }).message;
    const text = typeof message === "string" ? message : String(error);
    return (typeof code === "string" ? `${code}: ` : "") + text.slice(0, 180);
  }
  return String(error).slice(0, 180);
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timeout ${ms}ms`)), ms);
  });
  return Promise.race([work, deadline]).finally(() => {
    if (timer) {
      clearTimeout(timer);
    }
  });
}

function normalize(raw: string): string {
  return raw
    .replace(/^postgresql\+[a-z0-9_]+:\/\//i, "postgresql://")
    .replace(/^postgres\+[a-z0-9_]+:\/\//i, "postgres://");
}

function buildVariants(raw: string): Variants {
  const plain = normalize(raw);
  const parsed = new URL(plain);
  const user = decodeURIComponent(parsed.username);
  const dot = user.indexOf(".");
  const baseUser = dot === -1 ? user : user.slice(0, dot);
  const tenant = dot === -1 ? null : user.slice(dot + 1);

  const session = new URL(plain);
  session.port = "5432";

  let direct: string | null = null;
  if (tenant) {
    const target = new URL(plain);
    target.hostname = `db.${tenant}.supabase.co`;
    target.port = "5432";
    target.username = baseUser;
    direct = target.toString();
  }

  return {
    host: parsed.hostname,
    port: parsed.port || "5432",
    user: baseUser,
    tenant,
    url6543: plain,
    url5432: session.toString(),
    urlDirect: direct,
  };
}

function makeClient(url: string): Client {
  return postgres(url, {
    max: 1,
    connect_timeout: 4,
    idle_timeout: 0,
    max_lifetime: 0,
    keep_alive: 10,
    prepare: false,
    ssl: "require",
    onnotice: () => undefined,
  });
}

async function pgProbe(client: Client, label: string): Promise<Probe> {
  const started = process.hrtime.bigint();
  try {
    const rows = await withTimeout(
      client<{ version: string }[]>`select current_setting('server_version') as version`,
      PROBE_TIMEOUT_MS,
    );
    return {
      ok: true,
      ms: elapsedMs(started),
      detail: `${label} pg=${rows[0]?.version ?? "?"}`,
    };
  } catch (error) {
    return { ok: false, ms: elapsedMs(started), detail: `${label} ${brief(error)}` };
  }
}

async function freshProbe(url: string, label: string): Promise<Probe> {
  const client = makeClient(url);
  try {
    return await pgProbe(client, label);
  } finally {
    await withTimeout(client.end({ timeout: 0 }), 1_500).catch(() => undefined);
  }
}

async function tcpProbe(host: string, port: number): Promise<Probe> {
  const started = process.hrtime.bigint();
  try {
    await withTimeout(
      new Promise<void>((resolve, reject) => {
        const socket = net.connect({ host, port });
        socket.once("connect", () => {
          socket.destroy();
          resolve();
        });
        socket.once("error", reject);
      }),
      PROBE_TIMEOUT_MS,
    );
    return { ok: true, ms: elapsedMs(started) };
  } catch (error) {
    return { ok: false, ms: elapsedMs(started), detail: brief(error) };
  }
}

async function tlsProbe(host: string, port: number): Promise<Probe> {
  const started = process.hrtime.bigint();
  try {
    await withTimeout(
      new Promise<void>((resolve, reject) => {
        const socket = tls.connect({
          host,
          port,
          servername: net.isIP(host) ? undefined : host,
          rejectUnauthorized: false,
        });
        socket.once("secureConnect", () => {
          socket.destroy();
          resolve();
        });
        socket.once("error", reject);
      }),
      PROBE_TIMEOUT_MS,
    );
    return { ok: true, ms: elapsedMs(started) };
  } catch (error) {
    return { ok: false, ms: elapsedMs(started), detail: brief(error) };
  }
}

function persistentClients(variants: Variants) {
  if (!state.__kbDbDiagClients) {
    state.__kbDbDiagClients = {
      pool6543: makeClient(variants.url6543),
      pool5432: makeClient(variants.url5432),
      poolDirect: variants.urlDirect ? makeClient(variants.urlDirect) : null,
    };
  }
  return state.__kbDbDiagClients;
}

/**
 * Run the full comparison suite. One request is bounded to roughly 30s in the
 * worst case (eight sequential 4s probes); healthy probes return in well under
 * a second.
 */
export async function runDbDiagnostics(): Promise<Record<string, unknown>> {
  const raw = process.env.APP_DATABASE_URL;
  if (!raw) {
    return { error: "APP_DATABASE_URL is not set" };
  }

  const variants = buildVariants(raw);
  const clients = persistentClients(variants);

  let dns: Record<string, unknown>;
  const dnsStarted = process.hrtime.bigint();
  try {
    const addresses = await withTimeout(lookup(variants.host, { all: true }), PROBE_TIMEOUT_MS);
    dns = { ok: true, ms: elapsedMs(dnsStarted), addresses: addresses.map((entry) => entry.address) };
  } catch (error) {
    dns = { ok: false, ms: elapsedMs(dnsStarted), detail: brief(error) };
  }

  const [
    tcp6543,
    tcp5432,
    tls6543,
    tls5432,
    pool6543,
    pool5432,
    poolDirect,
    fresh6543,
    fresh5432,
    freshDirect,
  ] = await Promise.all([
    tcpProbe(variants.host, 6543),
    tcpProbe(variants.host, 5432),
    tlsProbe(variants.host, 6543),
    tlsProbe(variants.host, 5432),
    // Long-lived connections that keep one socket per target: if these start
    // failing while `fresh*` still succeeds, the pooled socket was reaped
    // without the client noticing.
    pgProbe(clients.pool6543, "pool6543"),
    pgProbe(clients.pool5432, "pool5432"),
    clients.poolDirect ? pgProbe(clients.poolDirect, "poolDirect") : Promise.resolve(null),
    freshProbe(variants.url6543, "fresh6543"),
    freshProbe(variants.url5432, "fresh5432"),
    variants.urlDirect ? freshProbe(variants.urlDirect, "freshDirect") : Promise.resolve(null),
  ]);

  return {
    at: new Date().toISOString(),
    node: process.version,
    target: {
      host: variants.host,
      port: variants.port,
      user: variants.user,
      tenant: variants.tenant,
      directHost: variants.urlDirect ? `db.${variants.tenant}.supabase.co` : null,
    },
    poolConfig: {
      max: process.env.APP_DB_POOL_MAX ?? "2",
      queryTimeoutMs: process.env.APP_DB_QUERY_TIMEOUT_MS ?? "20000",
      statementTimeoutMs: process.env.APP_DB_STATEMENT_TIMEOUT_MS ?? "15000",
      healthTimeoutMs: process.env.APP_DB_HEALTH_TIMEOUT_MS ?? "3000",
      ssl: process.env.APP_DB_SSL ?? "true",
    },
    dns,
    tcp6543,
    tcp5432,
    tls6543,
    tls5432,
    pool6543,
    pool5432,
    poolDirect,
    fresh6543,
    fresh5432,
    freshDirect,
  };
}
