import Link from "next/link";
import { Logo } from "@/components/brand/logo";

export default function NotFound() {
  return (
    <main
      id="main"
      className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-gray-50 px-4 text-center"
    >
      <Logo />
      <div>
        <p className="text-sm font-semibold text-primary-700">404</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">
          We couldn&apos;t find that page
        </h1>
        <p className="mt-2 text-sm text-gray-700">
          The link may be broken, or the page may have moved.
        </p>
      </div>
      <div className="flex gap-3">
        <Link
          href="/dashboard"
          className="rounded-lg bg-primary-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-primary-800"
        >
          Go to dashboard
        </Link>
        <Link
          href="/"
          className="rounded-lg border bg-white px-4 py-2.5 text-sm font-medium hover:bg-gray-50"
        >
          Home
        </Link>
      </div>
    </main>
  );
}
