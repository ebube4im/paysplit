"use client";

import { Copy, Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ApiButton } from "@/components/ui-kit";
import { Button } from "@/components/ui/button";

export function SalaryCard({
  balance,
  accountNumber,
  accountName,
  bankName,
  status,
  eligible,
}: {
  balance: string;
  accountNumber: string | null;
  accountName: string | null;
  bankName: string | null;
  status: string;
  eligible: boolean;
}) {
  const [show, setShow] = useState(true);
  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-700">Salary Account Balance</p>
      <div className="flex items-center gap-3">
        <p className="text-4xl font-semibold tracking-tight tabular-nums" aria-live="polite">
          {show ? balance : "₦ ••••••"}
        </p>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? "Hide balance" : "Show balance"}
          aria-pressed={!show}
        >
          {show ? <Eye /> : <EyeOff />}
        </Button>
      </div>
      {status === "active" && accountNumber ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="font-mono">{accountNumber}</span>
          <span className="text-gray-700">{bankName}</span>
          <span className="text-gray-700">{accountName}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              void navigator.clipboard.writeText(accountNumber);
              toast.success("Account number copied");
            }}
          >
            <Copy aria-hidden="true" /> Copy
          </Button>
        </div>
      ) : eligible ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-gray-700">
            {status === "pending"
              ? "Your salary account is being set up…"
              : status === "failed"
                ? "We couldn't open your salary account."
                : "Get your dedicated salary account."}
          </span>
          <ApiButton
            path="/api/v1/salary-account/provision"
            size="sm"
            success="Salary account ready"
          >
            {status === "failed" ? "Retry" : "Get account"}
          </ApiButton>
        </div>
      ) : (
        <p className="text-sm text-gray-700">
          Verify your identity to get your dedicated salary account.
        </p>
      )}
    </div>
  );
}
