import { Writable } from "node:stream";
import pino from "pino";
import { describe, expect, it } from "vitest";
import { REDACT_PATHS } from "./logger";

describe("logger redaction", () => {
  it("redacts PII and secrets at top level and one level deep", () => {
    let out = "";
    const sink = new Writable({
      write(chunk, _enc, cb) {
        out += chunk.toString();
        cb();
      },
    });
    const log = pino({ redact: { paths: REDACT_PATHS, censor: "[REDACTED]" } }, sink);
    log.info({ bvn: "22222222222", user: { accountNumber: "0123456789", id: "u1" } }, "kyc");
    expect(out).not.toContain("22222222222");
    expect(out).not.toContain("0123456789");
    expect(out).toContain('"id":"u1"');
  });
});
