// Prépare un paiement Wave AVANT que le client ne touche « Wave », pour que la
// tuile soit un vrai lien qr.pay.wave.com (lien universel Wave) : touché à la
// main dans la fenêtre Wi-Fi captive iOS, il part vers le navigateur puis
// l'app Wave — un écran intermédiaire de moins. Un lien construit APRÈS le
// tap (fetch asynchrone) n'est plus un geste : la fenêtre captive le
// chargerait elle-même et refuserait wave:// (RUE-NICOLAS, 12/10/2026).
//
// Le paiement est créé sur une COPIE de la commande : l'original reste
// payable par Orange/MTN/Moov (une commande ne porte qu'une référence). La
// copie non payée expire avec les autres (reconcile.ts, 3 h).
// Une copie par téléphone / routeur / forfait / moyen toutes les 5 min au plus :
// au-delà, chaque ouverture de page créait une transaction non payée chez la
// passerelle (wave-prepare-cache.ts).
import { and, eq, gte, isNotNull, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { organizations, portalOrders } from "@/lib/db/schema";
import { corsJson, corsPreflight } from "@/lib/portal/cors";
import { POST as startPayment } from "../pay/route";
import { openPaymentLaneForOrder } from "@/lib/portal/payment-lane-open";
import { enforcePublicSubmissionRateLimit } from "@/lib/public-rate-limit";
import { forgetPrepared, getPrepared, preparedKey, setPrepared } from "@/lib/portal/wave-prepare-cache";
import { noteLane } from "@/lib/portal/lane-resume";
import { waveQrHref } from "@/lib/portal/browser-href";

export function OPTIONS() {
  return corsPreflight();
}

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const orderId = String(body.orderId ?? "").trim();
  if (!orderId) return corsJson({ error: "Commande manquante." }, { status: 400 });

  const limit = await enforcePublicSubmissionRateLimit("portal_payment");
  if (!limit.allowed) return corsJson({ error: limit.error }, { status: 429 });

  const db = getDb();
  const [org] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.slug, slug))
    .limit(1);
  if (!org) return corsJson({ error: "Organisation inconnue." }, { status: 404 });

  // Seule une commande fraîche, encore en attente et sans paiement, se copie.
  const [prev] = await db
    .select()
    .from(portalOrders)
    .where(
      and(
        eq(portalOrders.id, orderId),
        eq(portalOrders.orgId, org.id),
        eq(portalOrders.status, "pending"),
        isNull(portalOrders.paymentReference),
        gte(portalOrders.createdAt, new Date(Date.now() - 60 * 60 * 1000)),
      ),
    )
    .limit(1);
  if (!prev) return corsJson({ error: "Commande non préparable." }, { status: 409 });

  const method = String(body.method ?? "wave");
  const key = preparedKey({
    orgId: org.id,
    routerId: prev.routerId,
    mac: prev.mac,
    packageId: prev.packageId,
    priceCents: prev.priceCents,
    method,
  });
  // Même téléphone, même forfait, page rouverte : on rend le lien déjà préparé
  // tant que sa commande attend encore le paiement.
  const reused = getPrepared(key);
  if (reused) {
    const [still] = await db
      .select({ id: portalOrders.id })
      .from(portalOrders)
      .where(
        and(
          eq(portalOrders.id, reused.orderId),
          eq(portalOrders.status, "pending"),
          isNotNull(portalOrders.paymentReference),
        ),
      )
      .limit(1);
    if (still) {
      const laneRes =
        body.captive === true
          ? await openPaymentLaneForOrder(
              { ...prev, id: reused.orderId, orgId: org.id, packageName: null, checkoutUrl: "" },
              { sms: false },
            )
          : { lane: false };
      if (laneRes.lane) noteWaveLane(prev, method, reused.checkoutUrl);
      return corsJson({ ...reused, lane: laneRes.lane });
    }
    forgetPrepared(key);
  }

  const [copy] = await db
    .insert(portalOrders)
    .values({
      orgId: org.id,
      routerId: prev.routerId,
      packageId: prev.packageId,
      phone: prev.phone,
      mac: prev.mac,
      profileName: prev.profileName,
      priceCents: prev.priceCents,
      status: "pending",
      smsStatus: "pending",
    })
    .returning({ id: portalOrders.id });

  // Même chemin que le choix « Wave » classique (routage, pays, URLs de retour),
  // EN PARALLÈLE de l'ouverture de la voie de paiement : enchaînées, les deux
  // prenaient 7 à 9 s et le client touchait Wave avant (21:54). La voie
  // n'attend pas le checkout (pas de SMS ici).
  //
  // Voie ouverte AVANT le tap : la fenêtre Wi-Fi iOS ne confie un lien au
  // navigateur (« Ouvrir dans Chrome ? ») que si le téléphone est déjà en
  // ligne (✓) ; ouverte au tap, la page Wave se chargeait sur place.
  const [res, laneRes] = await Promise.all([
    startPayment(
      new Request(request.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // method par défaut "wave" ; Orange/MTN/Moov passent aussi par ici pour
        // obtenir un vrai lien touché vers leur checkout (sortie du CNA → Chrome).
        body: JSON.stringify({ orderId: copy.id, method, theme: body.theme, android: body.android === true, payPhone: body.payPhone }),
      }),
      { params: Promise.resolve({ slug }) },
    ),
    body.captive === true
      ? openPaymentLaneForOrder(
          { ...prev, id: copy.id, orgId: org.id, packageName: null, checkoutUrl: "" },
          { sms: false },
        )
      : Promise.resolve({ lane: false, smsSent: false }),
  ]);
  const data = (await res.json()) as {
    checkoutUrl?: string | null;
    fallbackUrl?: string | null;
    action?: { kind: string; url?: string; instructions?: string };
    error?: string;
    phoneMismatch?: boolean;
  };
  // GeniusPay v4 (Orange/MTN/Moov) : OTP et push n'ont PAS d'URL — l'action suffit.
  if (!res.ok || (!data.checkoutUrl && !data.action)) {
    return corsJson(
      { error: data.error || "Préparation Wave impossible.", phoneMismatch: data.phoneMismatch === true },
      { status: 422 },
    );
  }
  const prepared = {
    orderId: copy.id,
    checkoutUrl: data.checkoutUrl ?? null,
    fallbackUrl: data.fallbackUrl ?? null,
    action: data.action ?? null,
  };
  // Seul un LIEN se réutilise ; un code OTP ou un push est propre à chaque essai.
  if (prepared.checkoutUrl && !prepared.action) setPrepared(key, prepared);
  if (laneRes.lane) noteWaveLane(prev, method, prepared.checkoutUrl);
  return corsJson({ ...prepared, lane: laneRes.lane });
}

/** Voie ouverte pour Wave : /portal/resume y renverra Chrome (fenêtre Wi-Fi Android). */
function noteWaveLane(prev: { routerId: string; mac: string; phone: string }, method: string, checkoutUrl: string | null) {
  const link = method === "wave" && checkoutUrl ? waveQrHref(checkoutUrl) : null;
  if (link) noteLane(prev.routerId, { mac: prev.mac, phone: prev.phone, link });
}
