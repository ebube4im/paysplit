import { requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { json, route } from "@/server/http";
import { listNotifications, unreadCount } from "@/server/services/notifications";

export const GET = route(async (req) => {
  const user = await requireUser(req);
  const [items, unread] = await Promise.all([
    listNotifications(getDb(), user.id),
    unreadCount(getDb(), user.id),
  ]);
  return json({ notifications: items, unread });
});
