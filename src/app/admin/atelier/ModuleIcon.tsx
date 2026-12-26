import {
  Archive, Bot, Boxes, Building2, Activity, KeyRound, Network, Plug, Router, Send, Stethoscope, Ticket, Waypoints, Wifi,
  type LucideIcon,
} from "lucide-react";
import type { ModuleKey } from "@/lib/atelier/modules";

const ICONS: Record<ModuleKey, LucideIcon> = {
  mikrotik: Router,
  hotspot: Wifi,
  vpn: KeyRound,
  enterpriseWifi: Building2,
  vlan: Network,
  diagnostic: Stethoscope,
  ai: Bot,
  supervision: Activity,
  telegram: Send,
  tickets: Ticket,
  roaming: Waypoints,
  backups: Archive,
  equipment: Boxes,
  install: Plug,
};

export default function ModuleIcon({ module, planned }: { module: ModuleKey; planned: boolean }) {
  const Icon = ICONS[module];
  return (
    <span
      aria-hidden="true"
      className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${planned ? "bg-clay text-ink-soft" : "bg-slate-deep text-brand"}`}
    >
      <Icon className="h-5 w-5" />
    </span>
  );
}
