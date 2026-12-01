"use client";

import { Loader2, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Field, FormError } from "@/components/forms/field";
import { selectClass } from "@/components/ui-kit";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { ApiError, api } from "@/lib/api-client";
import { formatNaira, parseNaira, percentToBps } from "@/server/core/money";

export interface DestinationOption {
  type: "wallet" | "beneficiary";
  id: string;
  name: string;
  hasRule: boolean;
}

export function RuleBuilder({
  destinations,
  preselect,
  defaultOpen = false,
}: {
  destinations: DestinationOption[];
  preselect?: string;
  defaultOpen?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(defaultOpen);
  const [dest, setDest] = useState(preselect ?? "");
  const [name, setName] = useState("");
  const [method, setMethod] = useState<"fixed" | "percentage">("percentage");
  const [value, setValue] = useState("");
  const [priority, setPriority] = useState(1);
  const [review, setReview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selected = destinations.find((d) => `${d.type}:${d.id}` === dest);

  function parsed(): { amountKobo?: string; percentBps?: number; label: string } | null {
    try {
      if (method === "fixed") {
        const k = parseNaira(value);
        if (k <= 0n) return null;
        return { amountKobo: k.toString(), label: formatNaira(k) };
      }
      const bps = percentToBps(value);
      return { percentBps: bps, label: `${value}% of each salary` };
    } catch {
      return null;
    }
  }

  function toReview() {
    setError(null);
    if (!selected) return setError("Choose a destination");
    if (selected.hasRule)
      return setError("This destination already has a rule. Edit that rule instead.");
    if (!parsed())
      return setError(
        method === "fixed"
          ? "Enter an amount greater than ₦0"
          : "Enter a percentage between 0.01 and 100",
      );
    setReview(true);
  }

  async function create(activate: boolean) {
    const p = parsed();
    if (!selected || !p) return;
    setBusy(true);
    setError(null);
    try {
      await api("/api/v1/split-rules", {
        body: {
          name: name || `${selected.name} split`,
          destinationType: selected.type,
          destinationId: selected.id,
          method,
          amountKobo: p.amountKobo,
          percentBps: p.percentBps,
          priority,
          activate,
        },
      });
      toast.success(activate ? "Rule created and activated" : "Rule saved as draft");
      setOpen(false);
      setReview(false);
      setValue("");
      setName("");
      router.replace("/split-rules");
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong");
      setReview(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setReview(false);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <Plus aria-hidden="true" /> New Rule
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{review ? "Review your rule" : "Create a split rule"}</DialogTitle>
          <DialogDescription>
            {review
              ? "Check the details, then activate. Draft rules don't run."
              : "Send a fixed amount or a percentage of each salary to one destination."}
          </DialogDescription>
        </DialogHeader>
        <FormError message={error} />
        {!review ? (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="rule-dest">Destination</Label>
              <select
                id="rule-dest"
                className={selectClass}
                value={dest}
                onChange={(e) => setDest(e.target.value)}
              >
                <option value="">Select a wallet or beneficiary</option>
                <optgroup label="Wallets">
                  {destinations
                    .filter((d) => d.type === "wallet")
                    .map((d) => (
                      <option key={d.id} value={`wallet:${d.id}`} disabled={d.hasRule}>
                        {d.name}
                        {d.hasRule ? " (has a rule)" : ""}
                      </option>
                    ))}
                </optgroup>
                <optgroup label="Beneficiaries">
                  {destinations
                    .filter((d) => d.type === "beneficiary")
                    .map((d) => (
                      <option key={d.id} value={`beneficiary:${d.id}`} disabled={d.hasRule}>
                        {d.name}
                        {d.hasRule ? " (has a rule)" : ""}
                      </option>
                    ))}
                </optgroup>
              </select>
            </div>
            <Field
              label="Rule name (optional)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={selected ? `${selected.name} split` : ""}
            />
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Split method</legend>
              <div className="grid grid-cols-2 gap-2">
                {(["percentage", "fixed"] as const).map((m) => (
                  <Label
                    key={m}
                    className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg border text-sm ${method === m ? "border-primary-700 bg-primary-50 text-primary-900" : ""}`}
                  >
                    <input
                      type="radio"
                      className="sr-only"
                      checked={method === m}
                      onChange={() => setMethod(m)}
                    />
                    {m === "percentage" ? "Percentage" : "Fixed amount"}
                  </Label>
                ))}
              </div>
            </fieldset>
            <Field
              label={method === "fixed" ? "Amount (₦)" : "Percentage of salary (%)"}
              inputMode="decimal"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={method === "fixed" ? "50,000" : "10"}
              hint={
                method === "percentage"
                  ? "Calculated on your full salary and rounded down to the kobo."
                  : undefined
              }
            />
            <div className="space-y-1.5">
              <Label htmlFor="rule-priority">Priority (1 runs first)</Label>
              <select
                id="rule-priority"
                className={selectClass}
                value={priority}
                onChange={(e) => setPriority(Number(e.target.value))}
              >
                {Array.from({ length: 10 }, (_, i) => i + 1).map((p) => (
                  <option key={p} value={p}>
                    {p}
                    {p === 1 ? " — highest" : p === 10 ? " — lowest" : ""}
                  </option>
                ))}
              </select>
            </div>
            <Button className="h-11 w-full" onClick={toReview}>
              Review rule
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <dl className="divide-y rounded-xl border text-sm">
              {[
                ["Destination", `${selected?.name} (${selected?.type})`],
                ["Amount", parsed()?.label ?? ""],
                ["Priority", String(priority)],
                [
                  "If funds run short",
                  "This rule is skipped (never partly funded) and lower-priority rules still run.",
                ],
              ].map(([k, v]) => (
                <div key={k} className="grid grid-cols-3 gap-2 px-4 py-3">
                  <dt className="text-gray-700">{k}</dt>
                  <dd className="col-span-2 font-medium">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                variant="outline"
                className="h-11 flex-1"
                onClick={() => setReview(false)}
                disabled={busy}
              >
                Back
              </Button>
              <Button
                variant="outline"
                className="h-11 flex-1"
                onClick={() => create(false)}
                disabled={busy}
              >
                Save draft
              </Button>
              <Button className="h-11 flex-1" onClick={() => create(true)} disabled={busy}>
                {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
                Activate
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
