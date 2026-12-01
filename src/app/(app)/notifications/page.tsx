import type { Metadata } from "next";
import { Bell } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/states/empty-state";

export const metadata: Metadata = { title: "Notifications" };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Notifications"
        description="Updates about your salary, splits and account."
      />
      <EmptyState
        icon={Bell}
        title="You're all caught up"
        description="New notifications will appear here."
      />
    </>
  );
}
