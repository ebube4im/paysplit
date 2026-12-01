import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Logo } from "@/components/brand/logo";
import { getCurrentUser } from "@/server/auth/session";

/** Separate admin portal. Non-admins get a 404 (the portal is not discoverable). */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/admin/sign-in");
  if (user.role !== "admin") notFound();
  return (
    <div className="min-h-dvh bg-gray-50">
      <header className="border-b bg-gray-950 text-white">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6">
          <Logo href="/admin" className="[&_span]:text-white" />
          <span className="rounded bg-primary-700 px-2 py-0.5 text-xs font-semibold">Admin</span>
          <span className="ml-auto text-sm text-gray-300">{user.email}</span>
          <Link href="/sign-out" className="text-sm font-medium underline-offset-4 hover:underline">
            Sign out
          </Link>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        {children}
      </main>
    </div>
  );
}
