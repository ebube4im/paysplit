import type { Metadata } from "next";
import { Wallet } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/states/empty-state";

export const metadata: Metadata = { title: "Destination" };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Destination"
        description="Wallets and beneficiaries your salary is split into."
      />
      <EmptyState
        icon={Wallet}
        title="No wallets or beneficiaries yet"
        description="Create a savings wallet or add a beneficiary bank account to start splitting."
      />
    </>
  );
}
