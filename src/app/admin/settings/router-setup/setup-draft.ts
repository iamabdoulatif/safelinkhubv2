import { saveAutoSetupDraft } from "@/lib/billing/auto-setup-draft-actions";

const keyOf = (routerId: string) => `slh:autosetup:${routerId}`;

/** Copie sur le serveur les réglages gardés par cet onglet. false = rien à copier, ou refusé. */
export async function saveSetupDraft(routerId: string): Promise<boolean> {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(keyOf(routerId));
  } catch {
    /* navigation privée */
  }
  return raw ? (await saveAutoSetupDraft(routerId, raw)).saved : false;
}

/** Marque un « Lancer » voulu : l'étape 4 installe au lieu de rouvrir le suivi précédent. */
export function markConfirmed(routerId: string): void {
  try {
    const raw = sessionStorage.getItem(keyOf(routerId));
    if (raw) sessionStorage.setItem(keyOf(routerId), JSON.stringify({ ...JSON.parse(raw), jobId: undefined, confirmedAt: Date.now() }));
  } catch {
    /* navigation privée */
  }
}
