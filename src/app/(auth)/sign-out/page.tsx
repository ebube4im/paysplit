"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { api } from "@/lib/api-client";

export default function SignOutPage() {
  const router = useRouter();
  useEffect(() => {
    api("/api/v1/auth/sign-out", { body: {} })
      .catch(() => {})
      .finally(() => {
        router.replace("/sign-in");
        router.refresh();
      });
  }, [router]);
  return (
    <main
      id="main"
      className="flex min-h-dvh items-center justify-center gap-2 text-sm text-gray-700"
      aria-live="polite"
    >
      <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Signing you out…
    </main>
  );
}
