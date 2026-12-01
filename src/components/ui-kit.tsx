"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api-client";
import { cn } from "@/lib/utils";

/** Status chip: always text + colour (never colour alone). */
const TONES: Record<string, string> = {
  success: "bg-success/15 text-success-strong",
  successful: "bg-success/15 text-success-strong",
  active: "bg-success/15 text-success-strong",
  approved: "bg-success/15 text-success-strong",
  confirmed: "bg-success/15 text-success-strong",
  pending: "bg-warning/15 text-warning-strong",
  unknown: "bg-warning/15 text-warning-strong",
  retrying: "bg-warning/15 text-warning-strong",
  in_progress: "bg-warning/15 text-warning-strong",
  partially_completed: "bg-warning/15 text-warning-strong",
  draft: "bg-gray-100 text-gray-800",
  paused: "bg-gray-100 text-gray-800",
  skipped_insufficient_funds: "bg-gray-100 text-gray-800",
  skipped_ineligible: "bg-gray-100 text-gray-800",
  skipped_zero_amount: "bg-gray-100 text-gray-800",
  will_allocate: "bg-primary-50 text-primary-800",
  failed: "bg-danger/10 text-danger-strong",
  reversed: "bg-danger/10 text-danger-strong",
  action_required: "bg-danger/10 text-danger-strong",
  rejected: "bg-danger/10 text-danger-strong",
};
const LABELS: Record<string, string> = {
  partially_completed: "Partially completed",
  skipped_insufficient_funds: "Skipped — insufficient funds",
  skipped_ineligible: "Skipped — not eligible",
  skipped_zero_amount: "Skipped — ₦0",
  will_allocate: "Will allocate",
  in_progress: "In progress",
  action_required: "Action required",
  not_started: "Not started",
  unknown: "Pending",
  retrying: "Pending",
};

export function StatusChip({ status, className }: { status: string; className?: string }) {
  const label =
    LABELS[status] ?? status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, " ");
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium",
        TONES[status] ?? "bg-gray-100 text-gray-800",
        className,
      )}
    >
      {label}
    </span>
  );
}

/** Button that calls the API, toasts the result and refreshes server data. */
export function ApiButton({
  path,
  method = "POST",
  body,
  children,
  confirm,
  success,
  variant,
  size,
  className,
  headers,
}: {
  path: string;
  method?: string;
  body?: unknown;
  children: React.ReactNode;
  confirm?: string;
  success?: string;
  variant?: React.ComponentProps<typeof Button>["variant"];
  size?: React.ComponentProps<typeof Button>["size"];
  className?: string;
  headers?: Record<string, string>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className={className}
      disabled={busy}
      onClick={async () => {
        if (confirm && !window.confirm(confirm)) return;
        setBusy(true);
        try {
          await api(path, { method, body: body ?? {}, headers });
          if (success) toast.success(success);
          router.refresh();
        } catch (e) {
          toast.error(e instanceof ApiError ? e.message : "Something went wrong");
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
      {children}
    </Button>
  );
}

export function Card({ className, ...props }: React.ComponentProps<"section">) {
  return <section className={cn("rounded-2xl border bg-white p-5 sm:p-6", className)} {...props} />;
}

export const selectClass =
  "h-11 w-full rounded-md border border-input bg-white px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring";
