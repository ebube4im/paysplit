"use client";

import { Loader2, Play } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/forms/field";
import { StatusChip } from "@/components/ui-kit";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError, api } from "@/lib/api-client";
import { formatNaira } from "@/server/core/money";

interface Preview {
  salaryAmountKobo: string;
  availableKobo: string;
  totalToWalletsKobo: string;
  totalToBeneficiariesKobo: string;
  remainingKobo: string;
  allocations: {
    ruleId: string;
    destinationName: string;
    priority: number;
    requestedKobo: string;
    allocatedKobo: string;
    status: string;
    skipReason: string | null;
  }[];
}

const n = (s: string) => formatNaira(BigInt(s));

export function RunNowButton({
  disabled,
  disabledReason,
}: {
  disabled?: boolean;
  disabledReason?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const key = useRef<string>("");

  async function load() {
    setError(null);
    setPreview(null);
    setBusy(true);
    setOpen(true);
    key.current = crypto.randomUUID(); // one key per confirmed attempt: double clicks never double-run
    try {
      const r = await api<{ preview: Preview }>("/api/v1/split-executions/preview", { body: {} });
      setPreview(r.preview);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not prepare the split");
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ execution: { id: string; status: string } }>(
        "/api/v1/split-executions",
        {
          body: {},
          headers: { "Idempotency-Key": key.current },
        },
      );
      toast.success("Split complete");
      setOpen(false);
      router.push(`/split-rules/history/${r.execution.id}`);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "The split could not run");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button onClick={load} disabled={disabled} title={disabled ? disabledReason : undefined}>
        <Play aria-hidden="true" /> Run Now
      </Button>
      {disabled && disabledReason && <span className="sr-only">{disabledReason}</span>}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Run split now</DialogTitle>
            <DialogDescription>
              Preview of what will happen. Nothing moves until you confirm.
            </DialogDescription>
          </DialogHeader>
          <FormError message={error} />
          {busy && !preview && (
            <p className="flex items-center gap-2 text-sm text-gray-700" aria-live="polite">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Calculating…
            </p>
          )}
          {preview && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                {[
                  ["Salary (base)", preview.salaryAmountKobo],
                  ["Available", preview.availableKobo],
                  [
                    "To allocate",
                    String(
                      BigInt(preview.totalToWalletsKobo) + BigInt(preview.totalToBeneficiariesKobo),
                    ),
                  ],
                  ["Stays in account", preview.remainingKobo],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-lg bg-gray-50 p-3">
                    <p className="text-xs text-gray-700">{k}</p>
                    <p className="font-semibold tabular-nums">{n(v)}</p>
                  </div>
                ))}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-gray-700">
                    <tr>
                      <th className="py-2 pr-2 font-medium">#</th>
                      <th className="py-2 pr-2 font-medium">Destination</th>
                      <th className="py-2 pr-2 font-medium">Requested</th>
                      <th className="py-2 pr-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {preview.allocations.map((a) => (
                      <tr key={a.ruleId}>
                        <td className="py-2 pr-2">{a.priority}</td>
                        <td className="py-2 pr-2">{a.destinationName}</td>
                        <td className="py-2 pr-2 tabular-nums">{n(a.requestedKobo)}</td>
                        <td className="py-2 pr-2">
                          <StatusChip status={a.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Button className="h-11 w-full" onClick={confirm} disabled={busy}>
                {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
                Confirm and split
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
