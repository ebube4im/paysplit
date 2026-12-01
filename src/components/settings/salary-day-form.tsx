"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { selectClass } from "@/components/ui-kit";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ApiError, api } from "@/lib/api-client";

export function SalaryDayForm({ current }: { current: number | null }) {
  const router = useRouter();
  const [day, setDay] = useState(current ? String(current) : "");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await api("/api/v1/me", {
            method: "PATCH",
            body: { expectedSalaryDay: day ? Number(day) : null },
          });
          toast.success("Salary day saved");
          router.refresh();
        } catch (err) {
          toast.error(err instanceof ApiError ? err.message : "Could not save");
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="flex-1 space-y-1.5">
        <Label htmlFor="salary-day">Day of the month</Label>
        <select
          id="salary-day"
          className={selectClass}
          value={day}
          onChange={(e) => setDay(e.target.value)}
        >
          <option value="">Not set</option>
          {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
            <option key={d} value={d}>
              {d}
              {d > 28 ? " (last day in shorter months)" : ""}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" className="h-11" disabled={busy}>
        {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
        Save
      </Button>
    </form>
  );
}
