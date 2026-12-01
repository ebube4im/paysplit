import { desc, eq } from "drizzle-orm";
import { notify } from "@/server/core/notifications";
import type { DbOrTx } from "@/server/db";
import { loginEvents } from "@/server/db/schema";
import { renderEmail } from "@/server/email/templates";
import type { EmailProvider } from "@/server/ports/EmailProvider";
import { writeAudit } from "@/server/security/audit";
import { hashPii } from "@/server/security/crypto";

export interface Device {
  ipHash: string;
  userAgent: string;
}

/** A sign-in is from a new device when the user has signed in before and never from this (ip, UA). */
export function isNewDevice(previous: Device[], current: Device): boolean {
  return (
    previous.length > 0 &&
    !previous.some((p) => p.ipHash === current.ipHash && p.userAgent === current.userAgent)
  );
}

/** "Chrome on Windows" style summary for alerts (no raw UA strings in emails). */
export function describeUserAgent(ua: string): string {
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Firefox\//.test(ua)
          ? "Firefox"
          : /Safari\//.test(ua)
            ? "Safari"
            : /curl|PostmanRuntime|node|undici/i.test(ua)
              ? "an API client"
              : "a browser";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad|iOS/.test(ua)
        ? "iOS"
        : /Mac OS X/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : null;
  return os ? `${browser} on ${os}` : browser;
}

export async function recordSignIn(
  db: DbOrTx,
  email: EmailProvider | null,
  input: { userId: string; ip: string; userAgent: string; at?: Date; appUrl: string },
): Promise<{ newDevice: boolean }> {
  const at = input.at ?? new Date();
  const device: Device = { ipHash: hashPii(`ip:${input.ip}`), userAgent: input.userAgent };
  const previous = await db
    .select({ ipHash: loginEvents.ipHash, userAgent: loginEvents.userAgent })
    .from(loginEvents)
    .where(eq(loginEvents.userId, input.userId))
    .orderBy(desc(loginEvents.createdAt))
    .limit(50);
  const newDevice = isNewDevice(
    previous.map((p) => ({ ipHash: p.ipHash, userAgent: p.userAgent ?? "" })),
    device,
  );

  await db
    .insert(loginEvents)
    .values({
      userId: input.userId,
      ipHash: device.ipHash,
      userAgent: device.userAgent,
      createdAt: at,
    });
  await writeAudit(db, {
    actorUserId: input.userId,
    actorRole: "user",
    action: "auth.sign_in",
    targetType: "user",
    targetId: input.userId,
    metadata: { newDevice },
    ip: input.ip,
    userAgent: input.userAgent,
  });

  if (newDevice) {
    const where = describeUserAgent(input.userAgent);
    const when = at.toLocaleString("en-NG", {
      timeZone: "Africa/Lagos",
      dateStyle: "medium",
      timeStyle: "short",
    });
    await notify(db, email, {
      userId: input.userId,
      type: "security.new_login",
      title: "New sign-in to your account",
      body: `We noticed a sign-in from ${where} on ${when}. If this wasn't you, reset your password now.`,
      link: "/settings#security",
      dedupeKey: `login:${input.userId}:${device.ipHash}:${hashPii(`ua:${input.userAgent}`).slice(0, 16)}`,
      email: renderEmail({
        subject: "New sign-in to your PaySplit account",
        heading: "New sign-in detected",
        paragraphs: [
          `Your PaySplit account was just signed in to from ${where} on ${when} (Lagos time).`,
          "If this was you, there's nothing to do. If it wasn't, reset your password immediately.",
        ],
        cta: { label: "Reset password", url: `${input.appUrl}/forgot-password` },
        footnote: "This is a mandatory security notice and cannot be turned off.",
      }),
    });
  }
  return { newDevice };
}
