import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { serverEnv } from "@/env";
import * as schema from "./schema";

/**
 * Postgres (Supabase) connection.
 * DATABASE_URL is the pooled (PgBouncer, transaction mode) URL, so prepared statements
 * must be disabled. One client is reused across hot reloads / warm lambdas.
 */
export function createDb(url: string, opts: { max?: number } = {}) {
  const client = postgres(url, {
    prepare: false,
    max: opts.max ?? (process.env.NODE_ENV === "production" ? 5 : 10),
    idle_timeout: 10,
    max_lifetime: 60 * 5,
    connect_timeout: 10,
    onnotice: () => {},
  });
  const db = drizzle(client, { schema, casing: "snake_case" });
  return Object.assign(db, { $client: client });
}

export type Db = ReturnType<typeof createDb>;
/** A Drizzle transaction handle (the argument of db.transaction's callback). */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
/** Anything that can run queries: the db itself or an open transaction. */
export type DbOrTx = Db | Tx;

const globalForDb = globalThis as unknown as { __paysplitDb?: Db };

/**
 * Runtime connection URL. The app uses Supabase's SESSION pooler (DIRECT_DATABASE_URL, port
 * 5432): postgres.js pipelines concurrent queries on a connection, and Supabase's transaction
 * pooler (port 6543) hangs on pipelined queries (reproduced: 12 parallel selects never return),
 * which made pages that run queries in parallel (e.g. the dashboard) time out on Vercel.
 * A small pool per serverless instance keeps the session pooler within its client limit.
 */
export function runtimeDatabaseUrl(): string {
  const env = serverEnv();
  return env.DIRECT_DATABASE_URL ?? env.DATABASE_URL;
}

export function getDb(): Db {
  if (!globalForDb.__paysplitDb) {
    globalForDb.__paysplitDb = createDb(runtimeDatabaseUrl(), {
      max: process.env.NODE_ENV === "production" ? 3 : 5,
    });
  }
  return globalForDb.__paysplitDb;
}

/** Raw postgres.js client (used by health checks). */
export function sql() {
  return getDb().$client;
}

export { schema };
