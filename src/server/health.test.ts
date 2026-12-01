import { describe, expect, it } from "vitest";
import { runHealthChecks } from "./health";

describe("runHealthChecks", () => {
  it("reports database ok with latency when the check succeeds", async () => {
    const r = await runHealthChecks({ database: async () => {} });
    expect(r.checks.database.status).toBe("ok");
    expect(typeof r.checks.database.latencyMs).toBe("number");
    expect(["ok", "degraded"]).toContain(r.status);
  });

  it("reports down (without leaking the error) when the database is unreachable", async () => {
    const r = await runHealthChecks({
      database: async () => {
        throw new Error("connect ECONNREFUSED postgres://user:secret@host");
      },
    });
    expect(r.status).toBe("down");
    expect(JSON.stringify(r)).not.toContain("secret");
  });
});
