"use client";

import { CheckCircle2, Loader2, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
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
import { parseNaira } from "@/server/core/money";
import { BENEFICIARY_CATEGORIES, WALLET_CATEGORIES } from "@/shared/schemas/destinations";

function errMsg(e: unknown) {
  return e instanceof ApiError ? e.message : "Something went wrong";
}

export function CreateWalletDialog({ triggerLabel = "Create Wallet" }: { triggerLabel?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<string>("Savings");
  const [target, setTarget] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(andRule: boolean) {
    setError(null);
    let targetKobo: string | null = null;
    if (target.trim()) {
      try {
        targetKobo = parseNaira(target).toString();
      } catch {
        return setError("Enter a valid target amount, e.g. 250000 or 250,000.00");
      }
    }
    setBusy(true);
    try {
      const r = await api<{ wallet: { id: string } }>("/api/v1/wallets", {
        body: { name, category, targetKobo, description: description || null },
      });
      toast.success("Wallet created");
      setOpen(false);
      setName("");
      setTarget("");
      setDescription("");
      if (andRule) router.push(`/split-rules?new=wallet:${r.wallet.id}`);
      router.refresh();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus aria-hidden="true" /> {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Create a wallet</DialogTitle>
          <DialogDescription>
            A savings bucket inside PaySplit. Money moves here by split rules.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <FormError message={error} />
          <Field
            label="Wallet name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Emergency Buffer"
          />
          <div className="space-y-1.5">
            <Label htmlFor="wallet-category">Category</Label>
            <select
              id="wallet-category"
              className={selectClass}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {WALLET_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          <Field
            label="Target amount (optional, ₦)"
            inputMode="decimal"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="500,000"
          />
          <Field
            label="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              variant="outline"
              className="h-11 flex-1"
              disabled={busy || !name}
              onClick={() => save(false)}
            >
              Save
            </Button>
            <Button className="h-11 flex-1" disabled={busy || !name} onClick={() => save(true)}>
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
              Save &amp; Create Split Rule
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function CreateBeneficiaryDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [banks, setBanks] = useState<{ code: string; name: string }[]>([]);
  const [bankError, setBankError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<string>("Family");
  const [bankCode, setBankCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [narration, setNarration] = useState("");
  const [resolved, setResolved] = useState<string | null>(null);
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || banks.length) return;
    api<{ banks: { code: string; name: string }[] }>("/api/v1/banks")
      .then((r) => setBanks(r.banks))
      .catch((e) => setBankError(errMsg(e)));
  }, [open, banks.length]);

  useEffect(() => {
    setResolved(null);
    if (accountNumber.length !== 10 || !bankCode) return;
    let cancelled = false;
    setResolving(true);
    api<{ accountName: string }>("/api/v1/beneficiaries/resolve", {
      body: { accountNumber, bankCode },
    })
      .then((r) => !cancelled && setResolved(r.accountName))
      .catch((e) => !cancelled && setError(errMsg(e)))
      .finally(() => !cancelled && setResolving(false));
    return () => {
      cancelled = true;
    };
  }, [accountNumber, bankCode]);

  async function save(andRule: boolean) {
    setError(null);
    setBusy(true);
    try {
      const r = await api<{ beneficiary: { id: string } }>("/api/v1/beneficiaries", {
        body: { name, category, bankCode, accountNumber, narration: narration || null },
      });
      toast.success("Beneficiary added");
      setOpen(false);
      if (andRule) router.push(`/split-rules?new=beneficiary:${r.beneficiary.id}`);
      router.refresh();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Plus aria-hidden="true" /> Add Beneficiary
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add a beneficiary</DialogTitle>
          <DialogDescription>
            An external bank account that receives part of your salary.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <FormError message={error ?? bankError} />
          <Field
            label="Beneficiary name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Mum"
          />
          <div className="space-y-1.5">
            <Label htmlFor="ben-category">Category</Label>
            <select
              id="ben-category"
              className={selectClass}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {BENEFICIARY_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ben-bank">Bank</Label>
            <select
              id="ben-bank"
              className={selectClass}
              value={bankCode}
              onChange={(e) => setBankCode(e.target.value)}
            >
              <option value="">{banks.length ? "Select a bank" : "Loading banks…"}</option>
              {banks.map((b) => (
                <option key={`${b.code}-${b.name}`} value={b.code}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <Field
            label="Account number"
            inputMode="numeric"
            maxLength={10}
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ""))}
            hint="Sandbox: use Paystack Test Bank with 0000000000"
          />
          <div aria-live="polite" className="min-h-6 text-sm">
            {resolving && (
              <span className="flex items-center gap-2 text-gray-700">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Checking account…
              </span>
            )}
            {resolved && (
              <span className="flex items-center gap-2 font-medium text-success-strong">
                <CheckCircle2 className="size-4" aria-hidden="true" /> {resolved}
              </span>
            )}
          </div>
          <Field
            label="Narration (optional)"
            value={narration}
            onChange={(e) => setNarration(e.target.value)}
          />
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              variant="outline"
              className="h-11 flex-1"
              disabled={busy || !resolved || !name}
              onClick={() => save(false)}
            >
              Save
            </Button>
            <Button
              className="h-11 flex-1"
              disabled={busy || !resolved || !name}
              onClick={() => save(true)}
            >
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
              Save &amp; Create Rule
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
