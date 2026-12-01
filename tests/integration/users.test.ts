import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { notify } from "@/server/core/notifications";
import {
  auditLogs,
  loginEvents,
  notificationPreferences,
  notifications,
  users,
} from "@/server/db/schema";
import { renderEmail } from "@/server/email/templates";
import type { EmailMessage, EmailProvider } from "@/server/ports/EmailProvider";
import { recordSignIn } from "@/server/services/login-events";
import { ensureUserMirror, getOnboarding, updateProfile } from "@/server/services/users";
import { createUser, createWallet, hasTestDb, testDb } from "./helpers";

class FakeEmail implements EmailProvider {
  readonly name = "fake";
  sent: EmailMessage[] = [];
  fail = false;
  async send(m: EmailMessage) {
    if (this.fail) throw new Error("smtp down");
    this.sent.push(m);
    return { id: String(this.sent.length) };
  }
}

describe.skipIf(!hasTestDb)("users, profile & onboarding", () => {
  it("mirrors the auth user once and syncs verification", async () => {
    const db = testDb();
    const id = randomUUID();
    const a = await ensureUserMirror(db, {
      id,
      email: `M-${id}@Test.io`,
      emailConfirmedAt: null,
      firstName: "Ada",
      lastName: "Obi",
    });
    expect(a.emailVerifiedAt).toBeNull();
    expect(a.email).toBe(`m-${id}@test.io`);
    const b = await ensureUserMirror(db, {
      id,
      email: `m-${id}@test.io`,
      emailConfirmedAt: "2026-12-01T10:00:00Z",
    });
    expect(b.emailVerifiedAt?.toISOString()).toBe("2026-12-01T10:00:00.000Z");
    expect(b.firstName).toBe("Ada"); // not overwritten
    expect(await db.select().from(users).where(eq(users.id, id))).toHaveLength(1);
  });

  it("updates country + phone (normalised to E.164) and audits field names only", async () => {
    const db = testDb();
    const u = await createUser(db);
    const updated = await updateProfile(
      db,
      { ...u, country: null },
      { country: "NG", phone: "0803 123 4567" },
    );
    expect(updated.phoneE164).toBe("+2348031234567");
    const [log] = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.actorUserId, u.id), eq(auditLogs.action, "profile.update")));
    expect(log.metadata).toEqual({ fields: ["country", "phoneE164"] });
    expect(JSON.stringify(log)).not.toContain("8031234567");
  });

  it("rejects an invalid phone for the country", async () => {
    const db = testDb();
    const u = await createUser(db);
    await expect(updateProfile(db, u, { phone: "12345" })).rejects.toMatchObject({
      code: "VALIDATION",
    });
  });

  it("audits salary-day changes separately (FR-08)", async () => {
    const db = testDb();
    const u = await createUser(db);
    await updateProfile(db, u, { expectedSalaryDay: 25 });
    const logs = await db
      .select()
      .from(auditLogs)
      .where(
        and(eq(auditLogs.actorUserId, u.id), eq(auditLogs.action, "profile.salary_day_update")),
      );
    expect(logs[0].metadata).toEqual({ from: null, to: 25 });
  });

  it("onboarding checklist reflects progress", async () => {
    const db = testDb();
    const u = await createUser(db);
    const before = await getOnboarding(db, { ...u, country: null, phoneE164: null });
    expect(before.steps.find((s) => s.id === "profile")?.done).toBe(false);
    expect(before.steps.find((s) => s.id === "wallet")?.done).toBe(false);
    await createWallet(db, u.id);
    const updated = await updateProfile(db, u, {
      country: "NG",
      phone: "08031234567",
      expectedSalaryDay: 28,
    });
    const after = await getOnboarding(db, updated);
    expect(after.steps.filter((s) => s.done).map((s) => s.id)).toEqual(
      expect.arrayContaining(["email", "profile", "kyc", "salary_day", "wallet"]),
    );
    expect(after.done).toBe(false);
  });
});

describe.skipIf(!hasTestDb)("sign-in events & notifications", () => {
  it("alerts (in-app + email) on a new device, once per device, never on first sign-in", async () => {
    const db = testDb();
    const u = await createUser(db);
    const email = new FakeEmail();
    const sign = (ip: string, userAgent = "Chrome") =>
      recordSignIn(db, email, { userId: u.id, ip, userAgent, appUrl: "https://app.test" });

    expect((await sign("1.1.1.1")).newDevice).toBe(false); // first ever
    expect((await sign("1.1.1.1")).newDevice).toBe(false); // known
    expect((await sign("9.9.9.9")).newDevice).toBe(true); // new
    expect((await sign("9.9.9.9")).newDevice).toBe(false); // now known

    const notes = await db.select().from(notifications).where(eq(notifications.userId, u.id));
    expect(notes).toHaveLength(1);
    expect(notes[0].type).toBe("security.new_login");
    expect(notes[0].emailSentAt).not.toBeNull();
    expect(email.sent).toHaveLength(1);
    expect(email.sent[0].html).not.toContain("9.9.9.9"); // no raw IPs in emails
    const events = await db.select().from(loginEvents).where(eq(loginEvents.userId, u.id));
    expect(events).toHaveLength(4);
    expect(events.every((e) => !e.ipHash.includes("9.9.9.9"))).toBe(true);
  });

  it("notify is idempotent by dedupe key and respects optional preferences", async () => {
    const db = testDb();
    const u = await createUser(db);
    const email = new FakeEmail();
    const base = {
      userId: u.id,
      type: "split.upcoming" as const,
      title: "Split coming up",
      body: "b",
      email: renderEmail({ subject: "s", heading: "h", paragraphs: ["p"] }),
    };
    expect(await notify(db, email, { ...base, dedupeKey: `up:${u.id}:1` })).toEqual({
      created: true,
      emailed: true,
    });
    expect(await notify(db, email, { ...base, dedupeKey: `up:${u.id}:1` })).toEqual({
      created: false,
      emailed: false,
    });

    await db
      .insert(notificationPreferences)
      .values({ userId: u.id, channel: "email", eventType: "split.upcoming", enabled: false });
    expect(await notify(db, email, { ...base, dedupeKey: `up:${u.id}:2` })).toEqual({
      created: true,
      emailed: false,
    });

    // Mandatory types ignore preferences.
    await db
      .insert(notificationPreferences)
      .values({ userId: u.id, channel: "email", eventType: "transfer.failed", enabled: false });
    const r = await notify(db, email, {
      ...base,
      type: "transfer.failed",
      dedupeKey: `tf:${u.id}`,
    });
    expect(r.emailed).toBe(true);
  });

  it("an email outage never loses the in-app notification", async () => {
    const db = testDb();
    const u = await createUser(db);
    const email = new FakeEmail();
    email.fail = true;
    const r = await notify(db, email, {
      userId: u.id,
      type: "salary.received",
      title: "t",
      body: "b",
      dedupeKey: `sr:${u.id}`,
      email: renderEmail({ subject: "s", heading: "h", paragraphs: [] }),
    });
    expect(r).toEqual({ created: true, emailed: false });
    const [n] = await db
      .select()
      .from(notifications)
      .where(eq(notifications.dedupeKey, `sr:${u.id}`));
    expect(n.emailSentAt).toBeNull();
  });
});
