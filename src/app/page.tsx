import Link from "next/link";
import { ArrowRight, Landmark, ShieldCheck, SplitSquareHorizontal } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

const FEATURES = [
  {
    icon: Landmark,
    title: "Your own salary account",
    body: "Get a dedicated virtual account number to give your employer.",
  },
  {
    icon: SplitSquareHorizontal,
    title: "Split automatically",
    body: "Fixed amounts or percentages, in your priority order, the moment salary lands.",
  },
  {
    icon: ShieldCheck,
    title: "Verified & auditable",
    body: "BVN/NIN verification, a double-entry ledger, receipts and statements.",
  },
];

export default function LandingPage() {
  return (
    <div className="min-h-dvh bg-white">
      <header className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
        <Logo />
        <nav aria-label="Account" className="flex items-center gap-2">
          <Button variant="ghost" asChild>
            <Link href="/sign-in">Sign in</Link>
          </Button>
          <Button asChild>
            <Link href="/sign-up">Get started</Link>
          </Button>
        </nav>
      </header>

      <main>
        <section className="bg-primary-900 text-white">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 sm:py-28">
            <h1 className="max-w-2xl text-4xl font-semibold tracking-tight sm:text-5xl">
              Split your salary the moment it arrives.
            </h1>
            <p className="mt-4 max-w-xl text-lg text-primary-100">
              PaySplit sends your salary to savings wallets and the people you support —
              automatically, accurately, every pay day.
            </p>
            <Button
              size="lg"
              className="mt-8 bg-white text-primary-900 hover:bg-primary-50"
              asChild
            >
              <Link href="/sign-up">
                Create your account <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </section>

        <section aria-labelledby="features" className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
          <h2 id="features" className="sr-only">
            Features
          </h2>
          <ul className="grid gap-6 sm:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, body }) => (
              <li key={title} className="rounded-xl border bg-gray-50 p-6">
                <Icon className="size-6 text-primary-700" aria-hidden="true" />
                <h3 className="mt-4 font-semibold">{title}</h3>
                <p className="mt-1 text-sm text-gray-700">{body}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
