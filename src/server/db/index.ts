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
    idle_timeout: 20,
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

export function getDb(): Db {
  if (!globalForDb.__paysplitDb) {
    globalForDb.__paysplitDb = createDb(serverEnv().DATABASE_URL);
  }
  return globalForDb.__paysplitDb;
}

/** Raw postgres.js client (used by health checks). */
export function sql() {
  return getDb().$client;
}

export { schema };
