import type { Metadata } from "next";
import {
  ArrowRight,
  BadgeCheck,
  Bell,
  FileText,
  Landmark,
  Layers,
  LockKeyhole,
  Repeat,
  ScrollText,
  ShieldCheck,
  SplitSquareHorizontal,
  Wallet,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";

export const metadata: Metadata = {
  title: "PaySplit — split your salary the moment it lands",
  description:
    "Get a dedicated salary account and automatically split every pay day into savings wallets and the people you support.",
};

const STEPS = [
  {
    icon: BadgeCheck,
    title: "Verify once",
    body: "Sign up, confirm your email and verify with your BVN or NIN plus a quick selfie.",
  },
  {
    icon: Landmark,
    title: "Get your salary account",
    body: "We open a dedicated account in your name. Give it to your employer instead of your bank account.",
  },
  {
    icon: SplitSquareHorizontal,
    title: "Set your rules",
    body: "Fixed amounts or percentages, in the order you choose. When salary lands, PaySplit does the rest.",
  },
];

const FEATURES = [
  {
    icon: Wallet,
    title: "Savings wallets",
    body: "Emergency, rent, travel — buckets with targets and progress.",
  },
  {
    icon: Landmark,
    title: "Beneficiaries",
    body: "Pay family, landlords and bills directly to any Nigerian bank.",
  },
  {
    icon: Layers,
    title: "Priority rules",
    body: "Rule 1 runs first. If money runs short, a rule is skipped — never half-paid.",
  },
  {
    icon: Repeat,
    title: "Automatic or Run Now",
    body: "Splits run the moment salary arrives, or on demand with a preview first.",
  },
  {
    icon: Bell,
    title: "Always informed",
    body: "In-app and email alerts for every salary, split, transfer and sign-in.",
  },
  {
    icon: FileText,
    title: "Receipts & statements",
    body: "Per-transaction receipts and statements that add up to the kobo.",
  },
];

const TRUST = [
  {
    icon: ScrollText,
    title: "Double-entry ledger",
    body: "Every naira is recorded twice and balances are derived, never edited.",
  },
  {
    icon: Repeat,
    title: "No double payments",
    body: "Each salary is split once. Transfers are idempotent and verified before any retry.",
  },
  {
    icon: LockKeyhole,
    title: "Your data, encrypted",
    body: "BVN, NIN and account numbers are encrypted at rest and masked everywhere.",
  },
  {
    icon: ShieldCheck,
    title: "Fully audited",
    body: "Sign-ins, rule changes and money movements are written to an append-only log.",
  },
];

export default function LandingPage() {
  return (
    <div className="min-h-dvh bg-white">
      {/* ------------------------------------------------------------ hero */}
      <div className="relative overflow-hidden bg-gray-950 text-white">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_15%_85%,rgba(31,100,147,0.55),transparent_70%),radial-gradient(45%_40%_at_85%_10%,rgba(51,161,245,0.25),transparent_70%)]"
        />
        <header className="relative mx-auto flex h-20 max-w-7xl items-center justify-between px-4 sm:px-6">
          <Logo className="[&_span]:text-white" />
          <nav
            aria-label="Primary"
            className="hidden items-center gap-8 text-sm text-gray-200 md:flex"
          >
            <a href="#how" className="hover:text-white">
              How it works
            </a>
            <a href="#features" className="hover:text-white">
              Features
            </a>
            <a href="#security" className="hover:text-white">
              Security
            </a>
          </nav>
          <div className="flex items-center gap-2">
            <Link
              href="/sign-in"
              className="rounded-lg px-4 py-2.5 text-sm font-medium text-gray-100 hover:bg-white/10"
            >
              Sign in
            </Link>
            <Link
              href="/sign-up"
              className="inline-flex items-center gap-2 rounded-lg bg-primary-400 px-4 py-2.5 text-sm font-semibold text-primary-950 hover:bg-primary-300"
            >
              Get Started <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        </header>

        <main id="main" className="relative">
          <section className="mx-auto max-w-5xl px-4 pt-14 pb-10 text-center sm:px-6 sm:pt-20">
            <p className="mx-auto inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-primary-100">
              <span className="size-1.5 rounded-full bg-success" aria-hidden="true" /> Built for
              Nigerian salary earners
            </p>
            <h1 className="mt-6 text-4xl leading-[1.05] font-light tracking-tight sm:text-6xl lg:text-7xl">
              Split your salary
              <br />
              <span className="bg-gradient-to-r from-primary-300 via-primary-400 to-white bg-clip-text font-normal text-transparent">
                the moment it lands.
              </span>
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-base text-gray-300 sm:text-lg">
              PaySplit gives you a dedicated salary account and automatically sends each pay day to
              your savings wallets and the people you support — accurately, every time.
            </p>
            <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Link
                href="/sign-up"
                className="inline-flex h-12 items-center gap-2 rounded-xl bg-primary-400 px-6 font-semibold text-primary-950 shadow-[0_0_40px_-8px_rgba(51,161,245,0.8)] hover:bg-primary-300"
              >
                Create your free account <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <a
                href="#how"
                className="inline-flex h-12 items-center rounded-xl border border-white/25 px-6 font-medium text-white hover:bg-white/10"
              >
                See how it works
              </a>
            </div>
          </section>

          <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
            <div
              aria-hidden="true"
              className="absolute inset-x-10 top-10 bottom-0 rounded-full bg-primary-500/20 blur-3xl"
            />
            <Image
              src="/images/hero-dashboard.webp"
              alt="The PaySplit dashboard on a laptop, showing salary balance, split allocation, wallets and the next split date."
              width={1600}
              height={837}
              priority
              sizes="(min-width: 1152px) 1104px, 100vw"
              className="relative rounded-t-2xl ring-1 ring-white/10"
            />
          </div>
        </main>
      </div>

      {/* ------------------------------------------------------------ stats */}
      <section aria-label="Highlights" className="border-b bg-white">
        <dl className="mx-auto grid max-w-6xl grid-cols-2 gap-6 px-4 py-10 text-center sm:px-6 lg:grid-cols-4">
          {[
            ["To the kobo", "Integer money, no rounding surprises"],
            ["1 salary, 1 split", "Duplicate runs are impossible"],
            ["10 priorities", "You decide what's paid first"],
            ["24/7", "Splits run the moment salary arrives"],
          ].map(([k, v]) => (
            <div key={k}>
              <dt className="text-2xl font-semibold text-primary-800">{k}</dt>
              <dd className="mt-1 text-sm text-gray-700">{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* ------------------------------------------------------------ how it works */}
      <section
        id="how"
        aria-labelledby="how-title"
        className="mx-auto max-w-6xl px-4 py-20 sm:px-6"
      >
        <p className="text-sm font-semibold tracking-wide text-primary-700 uppercase">
          How it works
        </p>
        <h2
          id="how-title"
          className="mt-2 max-w-xl text-3xl font-semibold tracking-tight sm:text-4xl"
        >
          Set it up once. Every pay day takes care of itself.
        </h2>
        <ol className="mt-12 grid gap-6 md:grid-cols-3">
          {STEPS.map(({ icon: Icon, title, body }, i) => (
            <li key={title} className="relative rounded-2xl border bg-gray-50 p-6">
              <span
                className="absolute top-6 right-6 text-5xl font-light text-gray-200"
                aria-hidden="true"
              >
                0{i + 1}
              </span>
              <span className="flex size-11 items-center justify-center rounded-xl bg-primary-700 text-white">
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <h3 className="mt-5 text-lg font-semibold">{title}</h3>
              <p className="mt-2 text-sm text-gray-700">{body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* ------------------------------------------------------------ split visual */}
      <section aria-labelledby="split-title" className="bg-gray-950 text-white">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-20 sm:px-6 lg:grid-cols-2">
          <div>
            <p className="text-sm font-semibold tracking-wide text-primary-300 uppercase">
              Your money, your order
            </p>
            <h2 id="split-title" className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
              ₦500,000 arrives. Here&apos;s what happens next.
            </h2>
            <ul className="mt-8 space-y-3">
              {[
                ["1", "Emergency wallet", "20% of salary", "₦100,000"],
                ["2", "Mum — GTBank", "Fixed amount", "₦100,000"],
                ["3", "Car fund", "Fixed amount", "Skipped — not enough left"],
                ["4", "Rent — Landlord", "10% of salary", "₦50,000"],
              ].map(([p, name, how, result]) => (
                <li
                  key={p}
                  className="flex items-center gap-4 rounded-xl bg-white/5 px-4 py-3 ring-1 ring-white/10"
                >
                  <span className="flex size-8 items-center justify-center rounded-full bg-primary-400 text-sm font-semibold text-primary-950">
                    {p}
                  </span>
                  <span className="flex-1">
                    <span className="block font-medium">{name}</span>
                    <span className="text-xs text-gray-400">{how}</span>
                  </span>
                  <span
                    className={`text-sm font-medium ${result.startsWith("Skipped") ? "text-warning" : "text-success"}`}
                  >
                    {result}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-sm text-gray-400">
              ₦250,000 stays in your salary account. Nothing is ever partly paid.
            </p>
          </div>
          <Image
            src="/images/paysplit-cards.webp"
            alt="PaySplit account cards"
            width={1166}
            height={425}
            className="w-full"
          />
        </div>
      </section>

      {/* ------------------------------------------------------------ features */}
      <section
        id="features"
        aria-labelledby="features-title"
        className="mx-auto max-w-6xl px-4 py-20 sm:px-6"
      >
        <p className="text-sm font-semibold tracking-wide text-primary-700 uppercase">Features</p>
        <h2
          id="features-title"
          className="mt-2 max-w-xl text-3xl font-semibold tracking-tight sm:text-4xl"
        >
          Everything you need to make every naira count.
        </h2>
        <ul className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, body }) => (
            <li key={title} className="rounded-2xl border p-6 transition-shadow hover:shadow-md">
              <Icon className="size-6 text-primary-700" aria-hidden="true" />
              <h3 className="mt-4 font-semibold">{title}</h3>
              <p className="mt-1.5 text-sm text-gray-700">{body}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* ------------------------------------------------------------ trust */}
      <section id="security" aria-labelledby="security-title" className="bg-primary-50">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <p className="text-sm font-semibold tracking-wide text-primary-700 uppercase">Security</p>
          <h2
            id="security-title"
            className="mt-2 max-w-xl text-3xl font-semibold tracking-tight sm:text-4xl"
          >
            Built like a bank ledger, not a spreadsheet.
          </h2>
          <ul className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {TRUST.map(({ icon: Icon, title, body }) => (
              <li
                key={title}
                className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-primary-100"
              >
                <Icon className="size-6 text-primary-700" aria-hidden="true" />
                <h3 className="mt-4 font-semibold">{title}</h3>
                <p className="mt-1.5 text-sm text-gray-700">{body}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ------------------------------------------------------------ CTA */}
      <section aria-labelledby="cta-title" className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <div className="relative overflow-hidden rounded-3xl bg-gray-950 px-6 py-14 text-center text-white sm:px-12">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(50%_80%_at_50%_100%,rgba(51,161,245,0.35),transparent_70%)]"
          />
          <h2 id="cta-title" className="relative text-3xl font-semibold tracking-tight sm:text-4xl">
            Make your next pay day your easiest.
          </h2>
          <p className="relative mx-auto mt-3 max-w-xl text-gray-300">
            Set up in minutes. Your first split runs the moment your salary arrives.
          </p>
          <Link
            href="/sign-up"
            className="relative mt-8 inline-flex h-12 items-center gap-2 rounded-xl bg-primary-400 px-6 font-semibold text-primary-950 hover:bg-primary-300"
          >
            Get Started <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </section>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 text-sm text-gray-700 sm:flex-row sm:px-6">
          <Logo />
          <p>Sandbox demo — no real money moves. © {new Date().getFullYear()} PaySplit</p>
          <nav aria-label="Footer" className="flex gap-4">
            <Link href="/sign-in" className="hover:text-primary-700">
              Sign in
            </Link>
            <Link href="/api/docs" className="hover:text-primary-700">
              API docs
            </Link>
            <Link href="/admin/sign-in" className="hover:text-primary-700">
              Admin
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
