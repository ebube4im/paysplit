import type { Metadata } from "next";
import { SplitSquareHorizontal } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/states/empty-state";

export const metadata: Metadata = { title: "Split Rules" };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Split Rules"
        description="Decide how each salary is divided, in priority order."
      />
      <EmptyState
        icon={SplitSquareHorizontal}
        title="No split rules yet"
        description="Add a rule to send a fixed amount or a percentage of your salary to a destination."
      />
    </>
  );
}
