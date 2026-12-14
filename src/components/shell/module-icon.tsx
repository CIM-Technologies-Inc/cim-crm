// Maps registry icon names to Lucide icons (OD-42). Add an entry here when the registry uses
// a new icon name.
import {
  BadgeCheck,
  Building2,
  CalendarRange,
  ChartColumn,
  ClipboardList,
  Handshake,
  History,
  House,
  Inbox,
  Link,
  ListChecks,
  Megaphone,
  Receipt,
  Settings,
  ShieldCheck,
  Square,
  Target,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  "badge-check": BadgeCheck,
  "building-2": Building2,
  "calendar-range": CalendarRange,
  "chart-column": ChartColumn,
  "clipboard-list": ClipboardList,
  handshake: Handshake,
  history: History,
  house: House,
  inbox: Inbox,
  link: Link,
  "list-checks": ListChecks,
  megaphone: Megaphone,
  receipt: Receipt,
  settings: Settings,
  "shield-check": ShieldCheck,
  target: Target,
  users: Users,
  workflow: Workflow,
};

export function ModuleIcon({ name, className }: { name: string; className?: string }) {
  const Icon = ICONS[name] ?? Square;
  return <Icon className={className} aria-hidden="true" />;
}
