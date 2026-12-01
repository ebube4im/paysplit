import { describe, expect, it } from "vitest";
import { escapeHtml, renderEmail } from "@/server/email/templates";
import { assertSameOrigin, clientInfo, toJsonSafe } from "@/server/http";
import { describeUserAgent, isNewDevice } from "@/server/services/login-events";
import { MemoryRateLimiter, enforceRateLimit } from "./rate-limit";

describe("rate limiting", () => {
  it("allows up to the limit then blocks with 429 until the window passes", async () => {
    let now = 0;
    const rl = new MemoryRateLimiter(() => now);
    for (let i = 0; i < 5; i++)
      await expect(enforceRateLimit("sign_in", "k", rl)).resolves.toBeUndefined();
    await expect(enforceRateLimit("sign_in", "k", rl)).rejects.toMatchObject({
      code: "RATE_LIMITED",
      httpStatus: 429,
    });
    await expect(enforceRateLimit("sign_in", "other", rl)).resolves.toBeUndefined(); // per key
    now += 61_000;
    await expect(enforceRateLimit("sign_in", "k", rl)).resolves.toBeUndefined();
  });

  it("fails open if the limiter backend is down", async () => {
    const broken = { limit: async () => Promise.reject(new Error("redis down")) };
    await expect(enforceRateLimit("sign_in", "k", broken)).resolves.toBeUndefined();
  });
});

describe("CSRF origin check", () => {
  const req = (method: string, headers: Record<string, string>) =>
    new Request("https://paysplit.test/api/v1/me", { method, headers });

  it("allows same-origin JSON mutations", () => {
    expect(() =>
      assertSameOrigin(
        req("PATCH", {
          host: "paysplit.test",
          origin: "https://paysplit.test",
          "content-type": "application/json",
        }),
      ),
    ).not.toThrow();
  });
  it("blocks cross-origin and missing-origin cookie mutations", () => {
    expect(() =>
      assertSameOrigin(req("POST", { host: "paysplit.test", origin: "https://evil.test" })),
    ).toThrow(/Cross-origin/);
    expect(() => assertSameOrigin(req("POST", { host: "paysplit.test" }))).toThrow(/Cross-origin/);
  });
  it("does not apply to GET or Bearer-token API clients", () => {
    expect(() => assertSameOrigin(req("GET", { host: "paysplit.test" }))).not.toThrow();
    expect(() =>
      assertSameOrigin(req("POST", { host: "paysplit.test", authorization: "Bearer x" })),
    ).not.toThrow();
  });
});

describe("http helpers", () => {
  it("serialises bigint money as strings", () => {
    expect(toJsonSafe({ amountKobo: 60000003n })).toEqual({ amountKobo: "60000003" });
  });
  it("takes the first forwarded IP", () => {
    const r = new Request("https://x.test", {
      headers: { "x-forwarded-for": "1.2.3.4, 10.0.0.1", "user-agent": "UA" },
    });
    expect(clientInfo(r)).toEqual({ ip: "1.2.3.4", userAgent: "UA" });
  });
});

describe("new-device detection", () => {
  const d = (ipHash: string, userAgent = "Chrome") => ({ ipHash, userAgent });
  it("first ever sign-in is not alerted", () => expect(isNewDevice([], d("a"))).toBe(false));
  it("known device is not alerted", () =>
    expect(isNewDevice([d("a"), d("b")], d("b"))).toBe(false));
  it("new IP or new browser is alerted", () => {
    expect(isNewDevice([d("a")], d("z"))).toBe(true);
    expect(isNewDevice([d("a")], d("a", "Firefox"))).toBe(true);
  });
  it("summarises user agents without leaking the raw string", () => {
    expect(
      describeUserAgent("Mozilla/5.0 (Windows NT 10.0) AppleWebKit Chrome/130 Safari/537"),
    ).toBe("Chrome on Windows");
    expect(describeUserAgent("curl/8.4.0")).toBe("an API client");
  });
});

describe("email templates", () => {
  it("escapes user-controlled content", () => {
    expect(escapeHtml(`<img src=x onerror="a">`)).toBe("&lt;img src=x onerror=&quot;a&quot;&gt;");
    const e = renderEmail({ subject: "s", heading: "Hi <b>", paragraphs: ["Tom & Jerry"] });
    expect(e.html).toContain("Hi &lt;b&gt;");
    expect(e.html).toContain("Tom &amp; Jerry");
    expect(e.text).toContain("Tom & Jerry");
  });
});
