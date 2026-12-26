// Les outils de l'Atelier : où ils mènent, et s'ils sont vraiment utilisables.
import { can, type Capability } from "@/lib/auth/roles";
import type { atelierFr } from "@/lib/i18n/admin/atelier";

export type ModuleKey = keyof (typeof atelierFr)["modules"];
export type CategoryKey = keyof (typeof atelierFr)["categories"];
export type ModuleState = "ready" | "router" | "role" | "planned";

type AtelierModule = {
  key: ModuleKey;
  category: CategoryKey;
  /** null = rien derrière côté serveur : « À intégrer », sans lien. "noura" = ouvre la conversation. */
  href: string | null;
  need?: Capability;
  /** Sans routeur lié, l'écran serait vide. */
  router?: true;
};

export const MODULES: AtelierModule[] = [
  { key: "mikrotik", category: "configure", href: "/admin/atelier/assistant", need: "routers", router: true },
  { key: "hotspot", category: "configure", href: "/admin/atelier/assistant?type=hotspot", need: "routers", router: true },
  { key: "vpn", category: "configure", href: "/admin/remote-access", need: "routers", router: true },
  { key: "enterpriseWifi", category: "configure", href: null },
  { key: "vlan", category: "configure", href: null },
  { key: "diagnostic", category: "watch", href: "/admin/router", need: "routers", router: true },
  { key: "ai", category: "watch", href: "noura" },
  { key: "supervision", category: "watch", href: "/admin/usage-analytics", router: true },
  { key: "telegram", category: "watch", href: null },
  { key: "tickets", category: "sell", href: "/admin/vouchers", need: "tickets" },
  { key: "roaming", category: "sell", href: "/admin/roaming", need: "routers", router: true },
  { key: "backups", category: "maintain", href: "/admin/router/backups", need: "routers", router: true },
  { key: "equipment", category: "maintain", href: "/admin/router", need: "routers" },
  { key: "install", category: "maintain", href: "/admin/settings/router-setup?new=1", need: "routers" },
];

export const CATEGORIES: CategoryKey[] = ["configure", "watch", "sell", "maintain"];

export function moduleState(m: AtelierModule, role: string, routerCount: number): ModuleState {
  if (m.href === null) return "planned";
  if (m.need && !can(role, m.need)) return "role";
  if (m.router && routerCount === 0) return "router";
  return "ready";
}

/** Recherche sans accents ni casse, sur le nom et la description. */
export function matches(query: string, ...texts: string[]) {
  const plain = (v: string) => v.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const words = plain(query).split(/\s+/).filter(Boolean);
  const text = plain(texts.join(" "));
  return words.every((w) => text.includes(w));
}
