/**
 * Integration test database: rebuilt from the real migrations before every run.
 * Refuses to run against anything that does not look like a local/test database, because it
 * DROPS the public schema.
 */
import path from "node:path";
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

export function testDatabaseUrl(): string | undefined {
  config({ path: ".env.local", quiet: true });
  return process.env.TEST_DATABASE_URL || undefined;
}

export function assertSafeTestUrl(url: string) {
  const u = new URL(url);
  const local = ["localhost", "127.0.0.1", "::1", "postgres"].includes(u.hostname);
  if (!local || !/test/i.test(u.pathname)) {
    throw new Error(
      `Refusing to reset ${u.hostname}${u.pathname}: TEST_DATABASE_URL must be a local database whose name contains "test".`,
    );
  }
}

export default async function setup() {
  const url = testDatabaseUrl();
  if (!url) {
    console.warn("[integration] TEST_DATABASE_URL not set — integration tests will be skipped.");
    return;
  }
  assertSafeTestUrl(url);
  const client = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await client.unsafe(`
      DROP SCHEMA IF EXISTS public CASCADE;
      DROP SCHEMA IF EXISTS drizzle CASCADE;
      CREATE SCHEMA public;`);
    await migrate(drizzle(client), {
      migrationsFolder: path.resolve(process.cwd(), "src/server/db/migrations"),
    });
  } finally {
    await client.end({ timeout: 5 });
  }
}
