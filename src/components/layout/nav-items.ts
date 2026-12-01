import { ArrowLeftRight, LayoutDashboard, SplitSquareHorizontal, Wallet } from "lucide-react";

export const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
  { href: "/destinations", label: "Destination", icon: Wallet },
  { href: "/split-rules", label: "Split Rules", icon: SplitSquareHorizontal },
] as const;

export function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}
