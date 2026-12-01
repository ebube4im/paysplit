import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { serverEnv } from "@/env";
import * as schema from "./schema";

/**
 * Postgres (Supabase) connection.
 * DATABASE_URL is the pooled (PgBouncer, transaction mode) URL, so prepared statements
 * must be disabled. A single client is reused across hot reloads / warm lambdas.
 */
const globalForDb = globalThis as unknown as { __pgClient?: postgres.Sql };

function getClient(): postgres.Sql {
  if (!globalForDb.__pgClient) {
    globalForDb.__pgClient = postgres(serverEnv().DATABASE_URL, {
      prepare: false,
      max: process.env.NODE_ENV === "production" ? 5 : 10,
      idle_timeout: 20,
      connect_timeout: 10,
    });
  }
  return globalForDb.__pgClient;
}

export function getDb() {
  return drizzle(getClient(), { schema, casing: "snake_case" });
}

export type Db = ReturnType<typeof getDb>;

export function sql() {
  return getClient();
}
