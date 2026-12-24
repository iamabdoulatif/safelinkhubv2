import { LifeBuoy, PlayCircle, Send, MessageCircle } from "lucide-react";
import { listSupportTickets } from "@/lib/support/actions";
import { getMarketingSettings } from "@/lib/marketing/queries";
import { getSession, isSuperAdmin } from "@/lib/auth/session";
import NewTicketForm from "./NewTicketForm";
import TicketStatusButton from "./TicketStatusButton";

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export default async function SupportPage() {
  const [tickets, marketing, session] = await Promise.all([
    listSupportTickets(),
    getMarketingSettings(),
    getSession(),
  ]);
  const team = isSuperAdmin(session?.role);

  // Liens communautaires gérés par le superadmin (marketing settings) — on
  // n'affiche que ceux qui sont renseignés, et rien si aucun ne l'est.
  const community = [
    {
      key: "youtube",
      label: "Chaîne YouTube",
      url: marketing.communityYoutubeUrl,
      Icon: PlayCircle,
    },
    {
      key: "telegram",
      label: "Groupe Telegram",
      url: marketing.communityTelegramUrl,
      Icon: Send,
    },
    {
      key: "whatsapp",
      label: "Groupe WhatsApp",
      url: marketing.communityWhatsappUrl,
      Icon: MessageCircle,
    },
  ].filter((c) => c.url);

  return (
    <div className="mx-auto max-w-3xl animate-fade-in-up">
      <div className="flex items-center gap-2">
        <LifeBuoy className="h-5 w-5 text-ink" />
        <h1 className="text-ink text-2xl font-semibold tracking-tight">Support</h1>
      </div>
      <p className="mt-1 text-sm text-ink-soft">
        Envoyez une demande à l&apos;équipe SafeLinkHub et suivez son statut.
      </p>

      {community.length > 0 && (
        <div className="mt-6 border border-line bg-paper p-4 rounded-xl">
          <h2 className="text-sm font-semibold text-ink">Rejoignez la communauté</h2>
          <p className="mt-1 text-xs text-ink-soft">
            Actualités, entraide et astuces avec les autres opérateurs SafeLinkHub.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {community.map(({ key, label, url, Icon }) => (
              <a
                key={key}
                href={url as string}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm btn-outline inline-flex items-center gap-1.5"
              >
                <Icon className="h-4 w-4" />
                {label}
              </a>
            ))}
          </div>
        </div>
      )}

      <div className="mt-6">
        <NewTicketForm />
      </div>

      <div className="mt-6 overflow-hidden border border-line bg-paper">
        <div className="border-b border-line-soft bg-clay px-4 py-3">
          <h2 className="text-sm font-medium text-ink-soft">{team ? "Demandes de toutes les organisations" : "Vos demandes"}</h2>
        </div>
        <div className="divide-y divide-line-soft">
          {tickets.length === 0 && (
            <p className="px-4 py-8 text-center text-sm text-ink-soft">
              Aucune demande envoyée pour le moment.
            </p>
          )}
          {tickets.map((t) => (
            <div key={t.id} className="px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <p className="font-medium text-ink">{t.subject}</p>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    t.status === "resolved"
                      ? "bg-clay text-ok"
                      : "bg-clay text-warn"
                  }`}
                >
                  {t.status === "resolved" ? "Résolu" : "Ouvert"}
                </span>
              </div>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink-soft">{t.message}</p>
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-soft">
                <span>
                  {team && <strong className="font-medium text-ink">{t.orgName} · </strong>}
                  {formatDate(t.createdAt)}
                </span>
                {team && <TicketStatusButton id={t.id} resolved={t.status === "resolved"} />}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
