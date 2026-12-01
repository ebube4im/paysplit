import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

/**
 * PII protection (PLAN.md §9): BVN/NIN/account numbers are stored as
 *  - AES-256-GCM ciphertext ("v1.<iv>.<tag>.<ciphertext>", base64url parts) for later use,
 *  - an HMAC-SHA256 hash (keyed, so it cannot be brute-forced without the key) for lookups/dedupe,
 *  - the last 4 digits for display.
 * The key comes from PII_ENCRYPTION_KEY (32 bytes, base64). Never log plaintext.
 */
const VERSION = "v1";

function keyFrom(base64Key: string): Buffer {
  const key = Buffer.from(base64Key, "base64");
  if (key.length !== 32) throw new Error("PII key must be 32 bytes");
  return key;
}

function defaultKey(): Buffer {
  const k = process.env.PII_ENCRYPTION_KEY;
  if (!k) throw new Error("PII_ENCRYPTION_KEY is not set");
  return keyFrom(k);
}

export function encryptPii(plaintext: string, key: Buffer = defaultKey()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv, tag, ct]
    .map((p) => (typeof p === "string" ? p : p.toString("base64url")))
    .join(".");
}

export function decryptPii(payload: string, key: Buffer = defaultKey()): string {
  const [version, iv, tag, ct] = payload.split(".");
  if (version !== VERSION || !iv || !tag || ct === undefined)
    throw new Error("invalid PII payload");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString(
    "utf8",
  );
}

/** Deterministic keyed hash for equality lookups (e.g. "is this BVN already used?"). */
export function hashPii(value: string, key: Buffer = defaultKey()): string {
  return createHmac("sha256", key).update(`pii:${value}`).digest("hex");
}

export function last4(value: string): string {
  return value.slice(-4);
}

/** Encrypt + hash + last4 in one go. */
export function protectPii(value: string, key?: Buffer) {
  return {
    encrypted: encryptPii(value, key),
    hash: hashPii(value, key),
    last4: last4(value),
  };
}

export const __test = { keyFrom };
