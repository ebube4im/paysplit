import type { Metadata } from "next";
import { Settings } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/states/empty-state";

export const metadata: Metadata = { title: "Profile & Settings" };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Profile & Settings"
        description="Manage your profile, salary account, notifications and security."
      />
      <EmptyState
        icon={Settings}
        title="Settings coming soon"
        description="Profile, verification, salary account and security settings will live here."
      />
    </>
  );
}
