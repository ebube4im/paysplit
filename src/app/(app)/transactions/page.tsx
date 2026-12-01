import type { Metadata } from "next";
import { ArrowLeftRight } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/states/empty-state";

export const metadata: Metadata = { title: "Transactions" };

export default function Page() {
  return (
    <>
      <PageHeader title="Transactions" description="Every pay-in, allocation and transfer." />
      <EmptyState
        icon={ArrowLeftRight}
        title="No transactions yet"
        description="Salary pay-ins, wallet allocations and beneficiary transfers will be listed here."
      />
    </>
  );
}
