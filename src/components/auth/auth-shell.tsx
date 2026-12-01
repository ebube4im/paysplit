import { CheckCircle2 } from "lucide-react";
import { Logo } from "@/components/brand/logo";

const POINTS = [
  "A dedicated salary account in your name",
  "Automatic splits to savings and family",
  "Every naira tracked in a double-entry ledger",
];

/** Two-column auth layout: brand panel (desktop) + form card. */
export function AuthShell({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-primary-900 p-10 text-white lg:flex">
        <Logo className="text-white [&_span]:text-white" />
        <div className="max-w-md">
          <p className="text-3xl leading-tight font-semibold">
            Your salary, split the way you planned — every pay day.
          </p>
          <ul className="mt-8 space-y-3">
            {POINTS.map((p) => (
              <li key={p} className="flex items-center gap-3 text-primary-100">
                <CheckCircle2 className="size-5 shrink-0 text-primary-300" aria-hidden="true" />
                {p}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-sm text-primary-200">Sandbox demo · no real money moves</p>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -bottom-24 size-96 rounded-full bg-primary-700/40"
        />
      </aside>

      <main id="main" className="flex items-center justify-center bg-gray-50 px-4 py-10 sm:px-6">
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          <div className="rounded-2xl border bg-white p-6 shadow-sm sm:p-8">
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            {description && <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>}
            <div className="mt-6">{children}</div>
          </div>
          {footer && <div className="mt-6 text-center text-sm text-gray-700">{footer}</div>}
        </div>
      </main>
    </div>
  );
}
