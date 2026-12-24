import { ArrowRight } from "lucide-react";
import Badge, { type BadgeTone } from "@/components/ui/Badge";
import RouterThumb from "@/components/RouterThumb";

/*
 * Ce qui va passer d'un routeur à l'autre : l'ancien (par sa copie) à gauche,
 * le rechange à droite, puis les quatre canaux — identité, WiFi, données,
 * portail — chacun avec son état.
 *
 * C'était un schéma SVG de 640 px : réduit à un téléphone, son texte tombait à
 * 6 px. Le même contenu en HTML se lit partout et se copie.
 */

export type ChannelState = "idle" | "planned" | "done" | "blocked" | "failed" | "skipped";

export type TopologyChannel = {
  key: string;
  label: string;
  detail: string;
  state: ChannelState;
};

export type TopologyNode = {
  title: string;
  subtitle: string;
  meta: string;
};

const STATES: Record<ChannelState, { tone: BadgeTone; label: string }> = {
  idle: { tone: "neutral", label: "À vérifier" },
  planned: { tone: "info", label: "Prévu" },
  done: { tone: "ok", label: "Repris" },
  blocked: { tone: "err", label: "Bloqué" },
  failed: { tone: "err", label: "À corriger" },
  skipped: { tone: "neutral", label: "Sans objet" },
};

function Device({ role, node }: { role: string; node: TopologyNode }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-1 text-center">
      <RouterThumb model={node.subtitle} size={64} />
      <p className="mt-1 text-xs text-ink-soft">{role}</p>
      <p className="w-full truncate text-sm font-semibold text-ink">{node.title}</p>
      <p className="text-xs leading-4 text-ink-soft">{node.meta}</p>
    </div>
  );
}

export default function RestoreTopology({
  source,
  target,
  channels,
}: {
  source: TopologyNode;
  target: TopologyNode;
  channels: TopologyChannel[];
}) {
  return (
    <figure aria-label={`Reprise de ${source.title} vers ${target.title}`} className="rounded-xl border border-line">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 p-4 sm:gap-6">
        <Device role="Copie de" node={source} />
        <span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-full bg-brand text-ink">
          <ArrowRight className="h-5 w-5" />
        </span>
        <Device role="Vers" node={target} />
      </div>
      <ul role="list" className="divide-y divide-line-soft border-t border-line">
        {channels.map((channel) => (
          <li key={channel.key} className="flex items-center justify-between gap-3 px-4 py-2.5">
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink">{channel.label}</p>
              <p className="text-xs leading-5 text-ink-soft [overflow-wrap:anywhere]">{channel.detail}</p>
            </div>
            <Badge tone={STATES[channel.state].tone}>{STATES[channel.state].label}</Badge>
          </li>
        ))}
      </ul>
    </figure>
  );
}
