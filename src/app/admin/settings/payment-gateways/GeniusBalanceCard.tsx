import { Wallet, TriangleAlert, ArrowDownToLine, Clock, ArrowUpFromLine } from "lucide-react";
import { getGeniusPayBalance } from "@/lib/payment-gateways/actions";
import ScrollToPayout from "./ScrollToPayout";
import BalanceSync from "./BalanceSync";
import GeniusWithdrawChoices from "./GeniusWithdrawChoices";
import { getSession } from "@/lib/auth/session";

/** « 1 325 000 XOF » — montants GeniusPay en XOF entier (pas de centimes). */
function fcfa(n: number): string {
  return `${new Intl.NumberFormat("fr-FR").format(Math.round(n))} XOF`;
}

function Tile({ icon, label, value, hint, accent }: { icon: React.ReactNode; label: string; value: string; hint: string; accent?: boolean }) {
  return (
    <div className={`p-4 rounded-xl border ${accent ? "border-ok bg-ok/5" : "border-line bg-paper"}`}>
      <div className={`flex items-center gap-2 ${accent ? "text-ok" : "text-ink-soft"}`}>
        {icon}
        <p className="font-mono text-xs font-bold uppercase tracking-widest">{label}</p>
      </div>
      <p className="mt-2 font-display text-2xl font-extrabold text-ink">{value}</p>
      <p className="mt-1 text-xs text-ink-soft">{hint}</p>
    </div>
  );
}

/**
 * Carte « Solde GeniusPay » (lecture seule), lue en direct à chaque affichage
 * et resynchronisée chaque minute (BalanceSync). Avec une clé v4 : solde de
 * l'application dash.geniuspay.ci, wallet payout compris ; sinon compte v1.
 * Aucune clé n'atteint le navigateur.
 */
export default async function GeniusBalanceCard() {
  const res = await getGeniusPayBalance();
  if (res === null) return null; // pas de compte GeniusPay actif
  const session = await getSession();

  const icon = "h-4 w-4";
  return (
    <section className="mt-8">
      <div className="flex items-center gap-2">
        <Wallet aria-hidden="true" className="h-5 w-5 text-ink" />
        <h2 className="font-display text-lg font-bold text-ink">Solde GeniusPay</h2>
      </div>
      <p className="mt-1 text-sm text-ink-soft">
        {res.ok && res.source === "v4"
          ? "Soldes de votre application GeniusPay (dash.geniuspay.ci), mode Live — les mêmes que votre tableau de bord GeniusPay."
          : "Solde de votre compte marchand GeniusPay (ancienne API). Renseignez la clé v4 sur la carte Genius Pay pour lire l'application dash.geniuspay.ci."}{" "}
        SafeLinkHub ne touche jamais ces fonds. Seules les ventes marquées « payout » alimentent le wallet de retrait : cochez
        « Verser mes ventes directement dans mon wallet de retrait » sur la carte Genius Pay
        (<a href="/admin/settings/payment-gateways#passerelle-genius_pay" className="underline">Passerelles de paiement</a>).
      </p>
      <ScrollToPayout className="btn btn-sm btn-primary mt-3 inline-flex">Retirer mes gains</ScrollToPayout>

      {!res.ok ? (
        <p className="mt-3 flex items-center gap-2 border border-warn bg-warn/10 px-4 py-3 text-sm text-ink rounded-xl">
          <TriangleAlert aria-hidden="true" className="h-4 w-4 shrink-0 text-warn" />
          Solde momentanément indisponible : {res.error}
        </p>
      ) : (
        <>
          <div className={`mt-3 grid grid-cols-1 gap-4 ${res.source === "v4" ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-3"}`}>
            <Tile accent icon={<ArrowDownToLine aria-hidden="true" className={icon} />} label="Disponible" value={fcfa(res.balance.available)} hint="Fonds confirmés chez GeniusPay." />
            <Tile icon={<Clock aria-hidden="true" className={icon} />} label="En attente" value={fcfa(res.balance.pending)} hint="Transactions en cours de confirmation." />
            {res.source === "v4" && (
              <Tile
                icon={<ArrowUpFromLine aria-hidden="true" className={icon} />}
                label="Wallet de retrait"
                value={res.balance.payoutWallet === null ? "—" : fcfa(res.balance.payoutWallet)}
                hint="Source des retraits programmés ci-dessous."
              />
            )}
            <Tile icon={<Wallet aria-hidden="true" className={icon} />} label="Solde total" value={fcfa(res.balance.total)} hint={res.source === "v4" && res.balance.reserved > 0 ? `Dont ${fcfa(res.balance.reserved)} réservés.` : "Tous wallets confondus."} />
          </div>
          {res.source === "v4" && session ? (
            <GeniusWithdrawChoices
              orgId={session.orgId}
              collected={res.balance.collectedWallet}
              available={res.balance.availableWallet}
            />
          ) : null}
          <BalanceSync syncedAt={res.syncedAt} />
        </>
      )}
    </section>
  );
}
