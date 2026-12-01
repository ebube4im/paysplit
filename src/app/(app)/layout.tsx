import { AppHeader } from "@/components/layout/app-header";

/**
 * Authenticated app shell. Phase 3 replaces the placeholder user with the real
 * session user (requireUser) and redirects unauthenticated visitors to /sign-in.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  const user = { firstName: "Demo", lastName: "User", email: "demo@paysplit.test" };

  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-white focus:px-4 focus:py-2 focus:shadow"
      >
        Skip to content
      </a>
      <AppHeader user={user} />
      <main id="main" className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}
