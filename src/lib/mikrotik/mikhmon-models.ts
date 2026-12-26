import { MIKHMON_EDITIONS } from "./mikhmon-editions";

// Les images autorisées sont fixes. Le formulaire transmet uniquement un identifiant.
export const mikhmonModels = [
  { id: "sf", label: "SafeLinkHub SF", detail: "Rapports par période et prix des tickets corrigés.", image: MIKHMON_EDITIONS.v7.image },
  { id: "v3-slh", label: "MikHmon v3 SafeLinkHub", detail: "Interface v3 adaptée par SafeLinkHub.", image: "latif225/mikhmonv3-safelinkhub:latest" },
  { id: "v3", label: "MikHmon v3 classique", detail: "Interface v3 d’origine, édition Naufkia.", image: "naufkia/mikhmonv3:latest" },
] as const;

export type MikhmonModel = typeof mikhmonModels[number]["id"];

export function mikhmonModel(value: unknown) {
  return mikhmonModels.find(model => model.id === value) ?? mikhmonModels[0];
}
