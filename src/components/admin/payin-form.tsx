"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormError } from "@/components/forms/field";
import { StatusChip } from "@/components/ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, api } from "@/lib/api-client";
import { formatNaira, parseNaira } from "@/server/core/money";

interface Run {
  status: string;
  amountKobo: string;
  providerReference: string;
  error: string | null;
  execution: null | {
    status: string;
    totalToWalletsKobo: string;
    totalToBeneficiariesKobo: string;
    remainingKobo: string;
    allocations: {
      id: string;
      priority: number;
      destinationName: string;
      requestedKobo: string;
      allocatedKobo: string;
      status: string;
      skipReason: string | null;
    }[];
  };
}

const n = (s: string) => formatNaira(BigInt(s));

export function AdminPayinForm({ userId, userLabel }: { userId: string; userLabel: string }) {
  const router = useRouter();
  const [amount, setAmount] = useState("");
  const [review, setReview] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  let kobo: bigint | null = null;
  try {
    kobo = amount ? parseNaira(amount) : null;
  } catch {
    kobo = null;
  }

  async function submit() {
    if (!kobo) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ run: Run }>("/api/v1/admin/payins", {
        body: { userId, amountKobo: kobo.toString() },
      });
      setRun(r.run);
      setReview(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Pay-in failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <FormError message={error} />
      {!review ? (
        <div className="flex gap-2">
          <label className="sr-only" htmlFor={`amt-${userId}`}>
            Salary amount for {userLabel}
          </label>
          <Input
            id={`amt-${userId}`}
            inputMode="decimal"
            placeholder="Amount, e.g. 500,000"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="h-10"
          />
          <Button onClick={() => setReview(true)} disabled={!kobo || kobo <= 0n}>
            Review
          </Button>
        </div>
      ) : (
        <div className="space-y-2 rounded-lg bg-primary-50 p-3 text-sm">
          <p>
            Send a <strong>test salary pay-in</strong> of{" "}
            <strong>{kobo ? formatNaira(kobo) : ""}</strong> to {userLabel}? It goes through the
            signed Paystack webhook path and triggers their automatic split.
          </p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setReview(false)} disabled={busy}>
              Back
            </Button>
            <Button size="sm" onClick={submit} disabled={busy}>
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
              Confirm pay-in
            </Button>
          </div>
        </div>
      )}
      {run && (
        <div className="space-y-2 rounded-lg border p-3 text-sm" aria-live="polite">
          <p className="flex flex-wrap items-center gap-2">
            Submitted {n(run.amountKobo)} · <StatusChip status={run.status} /> ·{" "}
            <span className="font-mono text-xs">{run.providerReference}</span>
          </p>
          {run.error && <p className="text-xs text-gray-700">{run.error}</p>}
          {run.execution && (
            <>
              <p>
                Split: <StatusChip status={run.execution.status} /> · wallets{" "}
                {n(run.execution.totalToWalletsKobo)} · beneficiaries{" "}
                {n(run.execution.totalToBeneficiariesKobo)} · remaining{" "}
                {n(run.execution.remainingKobo)}
              </p>
              <ul className="divide-y text-xs">
                {run.execution.allocations.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-2 py-1.5">
                    <span className="w-6">#{a.priority}</span>
                    <span className="flex-1">{a.destinationName}</span>
                    <span>req {n(a.requestedKobo)}</span>
                    <span>got {n(a.allocatedKobo)}</span>
                    <StatusChip status={a.status} />
                    {a.skipReason && a.status !== "skipped_insufficient_funds" && (
                      <span className="text-gray-700">{a.skipReason}</span>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
