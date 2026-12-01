/**
 * Promote an existing, email-verified account to admin.
 *   pnpm tsx scripts/make-admin.ts admin@example.com
 * (Defaults to ADMIN_SEED_EMAIL.) The person must have signed up and verified first.
 */
import { config } from "dotenv";
import postgres from "postgres";

config({ path: ".env.local", quiet: true });

async function main() {
  const email = (process.argv[2] ?? process.env.ADMIN_SEED_EMAIL ?? "").toLowerCase().trim();
  if (!email) throw new Error("usage: tsx scripts/make-admin.ts <email>");
  const sql = postgres(process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL ?? "", {
    max: 1,
  });
  const rows =
    await sql`update users set role = 'admin', updated_at = now() where lower(email) = ${email} returning id`;
  if (rows.length) {
    await sql`insert into audit_logs (actor_role, action, target_type, target_id, metadata)
              values ('system', 'admin.promoted', 'user', ${rows[0].id}, ${sql.json({ via: "script" })})`;
  }
  console.log(
    rows.length ? "promoted to admin" : "no user with that email (sign up + verify first)",
  );
  await sql.end();
}

void main();
