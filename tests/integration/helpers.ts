import { randomBytes, randomUUID } from "node:crypto";
import { afterAll } from "vitest";
import { type Db, createDb } from "@/server/db";
import { beneficiaries, splitRules, users, wallets } from "@/server/db/schema";
import { protectPii } from "@/server/security/crypto";
import { testDatabaseUrl } from "./global-setup";

export const TEST_URL = testDatabaseUrl();
export const hasTestDb = !!TEST_URL;

/** Random per-run PII key, also exported via env so code paths using the default key work. */
export const PII_KEY = randomBytes(32);
process.env.PII_ENCRYPTION_KEY = PII_KEY.toString("base64");

let shared: Db | undefined;
export function testDb(): Db {
  if (!shared) {
    shared = createDb(TEST_URL!, { max: 10 });
    afterAll(async () => {
      await shared?.$client.end({ timeout: 5 });
      shared = undefined;
    });
  }
  return shared;
}

export async function createUser(
  db: Db,
  opts: { verified?: boolean; tier?: number; timezone?: string } = {},
) {
  const verified = opts.verified ?? true;
  const id = randomUUID();
  const [u] = await db
    .insert(users)
    .values({
      id,
      email: `user-${id}@test.paysplit`,
      firstName: "Ada",
      lastName: "Obi",
      country: "NG",
      emailVerifiedAt: new Date(),
      kycStatus: verified ? "approved" : "not_started",
      kycTier: opts.tier ?? (verified ? 1 : 0),
      timezone: opts.timezone ?? "Africa/Lagos",
    })
    .returning();
  return u;
}

export async function createWallet(db: Db, userId: string, name = "Savings") {
  const [w] = await db.insert(wallets).values({ userId, name, category: "Savings" }).returning();
  return w;
}

export async function createBeneficiary(
  db: Db,
  userId: string,
  name = "Mum",
  accountNumber = "0123456789",
) {
  const p = protectPii(accountNumber, PII_KEY);
  const [b] = await db
    .insert(beneficiaries)
    .values({
      userId,
      name,
      category: "Family",
      bankCode: "058",
      bankName: "GTBank",
      accountNumberEncrypted: p.encrypted,
      accountNumberHash: p.hash,
      accountNumberLast4: p.last4,
      accountName: name.toUpperCase(),
    })
    .returning();
  return b;
}

type RuleSpec =
  | {
      wallet: { id: string };
      fixedNaira?: number;
      percent?: number;
      priority: number;
      name?: string;
    }
  | {
      beneficiary: { id: string };
      fixedNaira?: number;
      percent?: number;
      priority: number;
      name?: string;
    };

export async function createRule(db: Db, userId: string, spec: RuleSpec, createdAt = new Date()) {
  const isWallet = "wallet" in spec;
  const [r] = await db
    .insert(splitRules)
    .values({
      userId,
      name: spec.name ?? (isWallet ? "Wallet rule" : "Beneficiary rule"),
      destinationType: isWallet ? "wallet" : "beneficiary",
      walletId: isWallet ? spec.wallet.id : null,
      beneficiaryId: isWallet ? null : spec.beneficiary.id,
      method: spec.fixedNaira != null ? "fixed" : "percentage",
      amountKobo: spec.fixedNaira != null ? BigInt(spec.fixedNaira) * 100n : null,
      percentBps: spec.percent != null ? Math.round(spec.percent * 100) : null,
      priority: spec.priority,
      status: "active",
      createdAt,
    })
    .returning();
  return r;
}

export const naira = (n: number) => BigInt(Math.round(n * 100));
export const ref = (prefix = "ref") => `${prefix}_${randomUUID().slice(0, 12)}`;

/** Assert a query was rejected by Postgres with a message matching `re` (Drizzle wraps errors). */
export async function expectDbError(p: Promise<unknown>, re: RegExp) {
  let err: unknown;
  try {
    await p;
  } catch (e) {
    err = e;
  }
  if (!err) throw new Error(`expected database error matching ${re}, but the query succeeded`);
  const messages: string[] = [];
  for (let e: unknown = err; e; e = (e as { cause?: unknown }).cause) {
    messages.push((e as Error).message ?? String(e));
  }
  if (!messages.some((m) => re.test(m))) {
    throw new Error(`expected database error matching ${re}, got: ${messages.join(" <- ")}`);
  }
}
