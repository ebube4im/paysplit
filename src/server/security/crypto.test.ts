import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptPii, encryptPii, hashPii, protectPii } from "./crypto";

const key = randomBytes(32);

describe("PII crypto", () => {
  it("round-trips and never contains the plaintext", () => {
    const enc = encryptPii("22222222222", key);
    expect(enc).not.toContain("22222222222");
    expect(decryptPii(enc, key)).toBe("22222222222");
  });

  it("uses a fresh IV each time (same input, different ciphertext)", () => {
    expect(encryptPii("0123456789", key)).not.toBe(encryptPii("0123456789", key));
  });

  it("detects tampering (GCM auth tag)", () => {
    const enc = encryptPii("0123456789", key);
    const parts = enc.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decryptPii(parts.join("."), key)).toThrow();
  });

  it("fails with the wrong key", () => {
    expect(() => decryptPii(encryptPii("x", key), randomBytes(32))).toThrow();
  });

  it("hash is deterministic and keyed", () => {
    expect(hashPii("22222222222", key)).toBe(hashPii("22222222222", key));
    expect(hashPii("22222222222", key)).not.toBe(hashPii("22222222222", randomBytes(32)));
  });

  it("protectPii returns encrypted, hash and last4", () => {
    const p = protectPii("0123456789", key);
    expect(p.last4).toBe("6789");
    expect(decryptPii(p.encrypted, key)).toBe("0123456789");
  });
});
