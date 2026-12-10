import { Bell } from "lucide-react";
import { getSession } from "@/lib/auth/session";
import { can } from "@/lib/auth/roles";
import { isOrgSmsEnabled } from "@/lib/sms/send";
import { getNotificationPrefs, isWhatsappAlertsAvailable } from "@/lib/notifications/notification-delivery";
import { saveNotificationPrefs, sendTestAlert } from "@/lib/notifications/notification-actions";
import { ALERTS, CHANNELS } from "@/lib/notifications/notification-prefs";
import { Table, Td, Th, Tr } from "@/components/ui/Table";

export const dynamic = "force-dynamic";

/** « 2250700000000 » → « +2250700000000 » pour l'affichage dans le champ. */
const plus = (d: string | null) => (d ? `+${d}` : "");

export default async function NotificationsSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; error?: string; test?: string }>;
}) {
  const session = await getSession();
  if (!session) return null;
  const sp = await searchParams;
  const [prefs, smsReady] = await Promise.all([getNotificationPrefs(session.orgId), isOrgSmsEnabled(session.orgId)]);
  const waReady = isWhatsappAlertsAvailable();
  const editable = can(session.role, "settings");
  const available = { email: true, sms: smsReady, whatsapp: waReady };

  return (
    <div className="mx-auto max-w-4xl animate-fade-in-up">
      <div className="flex items-center gap-2">
        <Bell aria-hidden="true" className="h-5 w-5 text-ink" />
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Notifications</h1>
      </div>
      <p className="mt-1 text-sm text-ink-soft">
        Choisissez les alertes que vous recevez et par quel canal. Les e-mails partent vers les membres vérifiés de
        l&apos;organisation ; SMS et WhatsApp vers le numéro d&apos;alerte ci-dessous.
      </p>

      {sp.saved ? <p role="status" className="mt-4 rounded-xl border border-ok bg-ok/10 px-4 py-3 text-sm text-ink">Préférences enregistrées.</p> : null}
      {sp.test ? <p role="status" className="mt-4 rounded-xl border border-line bg-clay px-4 py-3 text-sm text-ink">Essai : {sp.test}</p> : null}
      {sp.error ? <p role="alert" className="mt-4 rounded-xl border border-err bg-err/10 px-4 py-3 text-sm text-ink">{sp.error}</p> : null}

      <form action={saveNotificationPrefs} className="mt-6 space-y-6">
        <fieldset disabled={!editable} className="space-y-6">
          <Table caption="Alertes et canaux">
            <thead>
              <tr>
                <Th>Alerte</Th>
                {CHANNELS.map((c) => (
                  <Th key={c.key} className="text-center">
                    {c.label}
                  </Th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ALERTS.map((a) => (
                <Tr key={a.key}>
                  <Td>
                    <span className="font-semibold text-ink">{a.label}</span>
                    <span className="block text-xs text-ink-soft">{a.hint}</span>
                  </Td>
                  {CHANNELS.map((c) => {
                    const locked = c.key === "email" && "emailLocked" in a;
                    const off = !available[c.key];
                    return (
                      <Td key={c.key} className="text-center">
                        <input
                          type="checkbox"
                          name={`${a.key}:${c.key}`}
                          defaultChecked={prefs.alerts[a.key][c.key]}
                          disabled={locked || off}
                          aria-label={`${a.label} par ${c.label}`}
                          title={locked ? "Toujours envoyé : il protège vos gains." : off ? `${c.label} indisponible (voir plus bas)` : undefined}
                          className="h-5 w-5 accent-[var(--brand-deep)]"
                        />
                        {locked ? <input type="hidden" name={`${a.key}:email`} value="on" /> : null}
                      </Td>
                    );
                  })}
                </Tr>
              ))}
            </tbody>
          </Table>

          <div className="max-w-sm">
            <label htmlFor="phone" className="block text-sm font-semibold text-ink">
              Numéro d&apos;alerte (SMS / WhatsApp)
            </label>
            <input
              id="phone"
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="+225 07 00 00 00 00"
              defaultValue={plus(prefs.phone)}
              aria-describedby="phone-note"
              className="field mt-1 w-full"
            />
            <p id="phone-note" className="mt-1 text-xs text-ink-soft">
              Avec l&apos;indicatif du pays.
            </p>
          </div>

          <ul className="space-y-2 rounded-xl bg-clay px-4 py-3 text-xs leading-5 text-ink-soft">
            <li>
              <strong className="text-ink">SMS :</strong>{" "}
              {smsReady ? (
                <>envoyés par votre passerelle SMS (chaque alerte consomme 1 SMS de votre crédit).</>
              ) : (
                <>
                  activez d&apos;abord une passerelle dans <a href="/admin/settings/sms" className="underline">Paramètres → SMS</a>.
                </>
              )}
            </li>
            <li>
              <strong className="text-ink">WhatsApp :</strong>{" "}
              {waReady ? <>envoyé par le compte WhatsApp de SafeLinkHub.</> : <>pas encore disponible sur la plateforme.</>}
            </li>
            <li>
              <strong className="text-ink">Retraits :</strong> l&apos;e-mail reste obligatoire — il vous permet d&apos;annuler une
              demande que vous n&apos;auriez pas faite.
            </li>
          </ul>

          <div className="flex flex-wrap gap-3">
            <button type="submit" className="btn btn-md btn-primary">
              Enregistrer
            </button>
            {prefs.phone && (smsReady || waReady) ? (
              <button type="submit" formAction={sendTestAlert} className="btn btn-md btn-outline">
                Envoyer un essai au {plus(prefs.phone)}
              </button>
            ) : null}
          </div>
        </fieldset>
        {!editable ? <p className="text-sm text-ink-soft">Lecture seule : seuls les administrateurs modifient ces réglages.</p> : null}
      </form>
    </div>
  );
}
