/**
 * Sign in a (test) user and print a Supabase access token for calling /api/v1 with
 * `Authorization: Bearer <token>` from curl/Postman/Bruno.
 *
 *   pnpm tsx scripts/get-token.ts you@example.com 'YourPassword1!'
 *   TOKEN=$(pnpm -s tsx scripts/get-token.ts you@example.com 'pw') && curl -H "Authorization: Bearer $TOKEN" localhost:3000/api/v1/me
 */
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";

config({ path: ".env.local", quiet: true });

async function main() {
  const [email, password] = process.argv.slice(2);
  if (!email || !password) {
    console.error("usage: tsx scripts/get-token.ts <email> <password>");
    process.exit(1);
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase URL/publishable key missing in .env.local");
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    console.error(`sign-in failed: ${error.message}`);
    process.exit(1);
  }
  process.stdout.write(`${data.session.access_token}\n`);
}

void main();
