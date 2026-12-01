"use client";

import { Loader2, MailCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { Field, FormError } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api-client";

const COOLDOWN_SECONDS = 60;

export function VerifyEmailPanel({
  email: initialEmail,
  justSent,
  expired,
}: {
  email?: string;
  justSent?: boolean;
  expired?: boolean;
}) {
  const [email, setEmail] = useState(initialEmail ?? "");
  const [cooldown, setCooldown] = useState(justSent ? COOLDOWN_SECONDS : 0);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    expired ? "That link has expired or was already used. Send a new one below." : null,
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function resend() {
    setError(null);
    setStatus(null);
    setBusy(true);
    try {
      await api("/api/v1/auth/resend-verification", { body: { email } });
      setStatus(`If an account exists for ${email}, a new verification link is on its way.`);
      setCooldown(COOLDOWN_SECONDS);
    } catch (e) {
      if (e instanceof ApiError && e.retryAfter) setCooldown(e.retryAfter);
      setError(e instanceof ApiError ? e.message : "Could not send the email. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3 rounded-xl bg-primary-50 p-4">
        <MailCheck className="mt-0.5 size-5 shrink-0 text-primary-700" aria-hidden="true" />
        <p className="text-sm text-primary-900">
          {initialEmail ? (
            <>
              We sent a verification link to <strong className="break-all">{initialEmail}</strong>.
            </>
          ) : (
            <>We sent you a verification link.</>
          )}{" "}
          Open it on any device to activate your account. Check spam if you can&apos;t find it.
        </p>
      </div>
      <FormError message={error} />
      <p aria-live="polite" className="text-sm text-success-strong">
        {status}
      </p>
      {!initialEmail && (
        <Field
          label="Email address"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      )}
      <Button
        type="button"
        variant="outline"
        className="h-11 w-full"
        onClick={resend}
        disabled={busy || cooldown > 0 || !email}
      >
        {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
        {cooldown > 0 ? `Resend link in ${cooldown}s` : "Resend verification link"}
      </Button>
    </div>
  );
}
