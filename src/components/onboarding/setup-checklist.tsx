import { CheckCircle2, ChevronRight, Circle } from "lucide-react";
import Link from "next/link";
import { Progress } from "@/components/ui/progress";
import type { OnboardingStep } from "@/server/services/users";

/** Setup checklist (Figma "Setup Checklist"): resumable onboarding, FR-02. */
export function SetupChecklist({
  steps,
  completed,
  total,
}: {
  steps: OnboardingStep[];
  completed: number;
  total: number;
}) {
  const next = steps.find((s) => !s.done);
  return (
    <section aria-labelledby="setup-title" className="rounded-2xl border bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="setup-title" className="text-lg font-semibold">
            Finish setting up PaySplit
          </h2>
          <p className="text-sm text-muted-foreground">
            {completed} of {total} steps complete
            {next ? ` · next: ${next.label.toLowerCase()}` : ""}
          </p>
        </div>
      </div>
      <Progress
        value={(completed / total) * 100}
        className="mt-4 h-2"
        aria-label={`Setup progress: ${completed} of ${total} steps complete`}
      />
      <ol className="mt-5 divide-y">
        {steps.map((s) => (
          <li key={s.id}>
            {s.done ? (
              <div className="flex min-h-12 items-center gap-3 py-2 text-sm text-gray-700">
                <CheckCircle2 className="size-5 shrink-0 text-success-strong" aria-hidden="true" />
                <span className="line-through decoration-gray-400">{s.label}</span>
                <span className="sr-only">(done)</span>
              </div>
            ) : (
              <Link
                href={s.href}
                className="group flex min-h-12 items-center gap-3 rounded-md py-2 text-sm font-medium hover:text-primary-700"
              >
                <Circle className="size-5 shrink-0 text-gray-400" aria-hidden="true" />
                <span className="flex-1">{s.label}</span>
                <ChevronRight
                  className="size-4 text-gray-500 transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
