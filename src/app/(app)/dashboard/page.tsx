import type { Metadata } from "next";
import { LayoutDashboard } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/states/empty-state";

export const metadata: Metadata = { title: "Dashboard" };

export default function Page() {
  return (
    <>
      <PageHeader title="Dashboard" description="Your salary, wallets and splits at a glance." />
      <EmptyState
        icon={LayoutDashboard}
        title="No salary yet"
        description="Once your salary lands in your PaySplit account, your balances and splits appear here."
      />
    </>
  );
}
