// The dashboard's sections (DESIGN.md section 7): the rail on desktop, bottom tabs on a phone.
import type { IconComponent } from "@/components/ui/icon";
import {
  BookOpen,
  Calendar,
  CalendarCheck,
  ChartColumn,
  Clock,
  CreditCard,
  Mail,
  Settings,
  Tag,
  User,
  Users,
} from "@/components/ui/icons";

export type NavItem = {
  key: string;
  label: string;
  /** Path under /dashboard/{slug}; "" is Today. */
  path: string;
  icon: IconComponent;
  ownerOnly?: boolean;
  /** One of the four phone tabs; the rest sit under More. */
  tab?: boolean;
};

export const NAV: NavItem[] = [
  { key: "today", label: "Today", path: "", icon: CalendarCheck, tab: true },
  { key: "calendar", label: "Calendar", path: "/calendar", icon: Calendar, tab: true },
  { key: "bookings", label: "Bookings", path: "/bookings", icon: BookOpen, tab: true },
  { key: "clients", label: "Clients", path: "/clients", icon: Users, tab: true },
  { key: "services", label: "Services", path: "/services", icon: Tag },
  { key: "staff", label: "Staff", path: "/staff", icon: User },
  { key: "hours", label: "Hours", path: "/hours", icon: Clock },
  { key: "stats", label: "Stats", path: "/stats", icon: ChartColumn, ownerOnly: true },
  { key: "billing", label: "Billing", path: "/billing", icon: CreditCard, ownerOnly: true },
  { key: "settings", label: "Settings", path: "/settings", icon: Settings, ownerOnly: true },
];

export const OUTBOX: NavItem = { key: "outbox", label: "Outbox", path: "/outbox", icon: Mail };

export function navFor(role: "owner" | "staff"): NavItem[] {
  return NAV.filter((n) => role === "owner" || !n.ownerOnly);
}

/** Whether `pathname` is inside this section of /dashboard/{slug}. */
export function isCurrent(pathname: string, base: string, item: NavItem): boolean {
  const href = base + item.path;
  if (item.path === "") return pathname === base || pathname === `${base}/`;
  return pathname === href || pathname.startsWith(`${href}/`);
}
