import type { Metadata } from "next";
import { Bell } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/states/empty-state";
import { ApiButton, Card } from "@/components/ui-kit";
import { getCurrentUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { listNotifications } from "@/server/services/notifications";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");
  const items = await listNotifications(getDb(), user.id);
  const unread = items.filter((n) => !n.readAt).length;
  return (
    <>
      <PageHeader
        title="Notifications"
        description={unread ? `${unread} unread` : "You're all caught up."}
        actions={
          unread ? (
            <ApiButton
              path="/api/v1/notifications/read-all"
              variant="outline"
              success="All marked as read"
            >
              Mark all as read
            </ApiButton>
          ) : null
        }
      />
      {items.length === 0 ? (
        <EmptyState
          icon={Bell}
          title="You're all caught up"
          description="Updates about your salary, splits and account appear here."
        />
      ) : (
        <Card className="p-0 sm:p-0">
          <ul className="divide-y">
            {items.map((n) => (
              <li
                key={n.id}
                className={`flex flex-wrap items-start gap-3 px-5 py-4 ${n.readAt ? "" : "bg-primary-50/60"}`}
              >
                <span
                  className={`mt-1.5 size-2 shrink-0 rounded-full ${n.readAt ? "bg-transparent" : "bg-primary-600"}`}
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {n.title}
                    {!n.readAt && <span className="sr-only"> (unread)</span>}
                  </p>
                  <p className="text-sm text-gray-700">{n.body}</p>
                  <p className="mt-1 text-xs text-gray-600">
                    {n.createdAt.toLocaleString("en-NG", {
                      dateStyle: "medium",
                      timeStyle: "short",
                      timeZone: user.timezone,
                    })}
                  </p>
                </div>
                <div className="flex gap-2">
                  {n.link && (
                    <Link
                      href={n.link}
                      className="text-sm font-medium text-primary-700 underline-offset-4 hover:underline"
                    >
                      View
                    </Link>
                  )}
                  {!n.readAt && (
                    <ApiButton
                      path={`/api/v1/notifications/${n.id}/read`}
                      size="sm"
                      variant="ghost"
                    >
                      Mark read
                    </ApiButton>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
