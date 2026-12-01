import { describe, expect, it } from "vitest";
import { maskDigits, scrubEvent } from "./sentry-scrub";

describe("sentry scrubbing", () => {
  it("masks BVN/NIN/account-number-like digit runs, keeping last 4", () => {
    expect(maskDigits("bvn 22222222222 failed")).toBe("bvn *******2222 failed");
    expect(maskDigits("acct 0123456789")).toBe("acct ******6789");
    expect(maskDigits("amount 50000")).toBe("amount 50000");
  });

  it("drops request bodies, cookies and auth headers", () => {
    const e = scrubEvent({
      message: "x",
      request: {
        data: { bvn: "22222222222" },
        cookies: "sb=abc",
        headers: { authorization: "Bearer t", "user-agent": "ua" },
      },
    });
    expect(e.request?.data).toBeUndefined();
    expect(e.request?.cookies).toBeUndefined();
    expect(e.request?.headers).toEqual({ "user-agent": "ua" });
  });
});
