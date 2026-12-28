import { and, desc, eq } from "drizzle-orm";
import { UserCog } from "lucide-react";
import { getDb } from "@/lib/db";
import { packages, routers } from "@/lib/db/schema";
import { getSession } from "@/lib/auth/session";
import { scopeRoutersClause } from "@/lib/org/member-sites";
import { listAgentsWithStats } from "@/lib/agents/actions";
import AgentList from "./AgentList";
import AddAgentModal from "./AddAgentModal";

export default async function AgentPage() {
  const session = await getSession();
  const db = getDb();

  const agents = await listAgentsWithStats();

  const orgPackages = session
    ? await db
        .select({
          id: packages.id,
          name: packages.name,
          priceCents: packages.priceCents,
          commissionCents: packages.commissionCents,
          active: packages.active,
          routerId: packages.routerId,
        })
        .from(packages)
        .where(eq(packages.orgId, session.orgId))
    : [];

  // Zones où ce membre peut vendre (périmètre par site), en ligne d'abord.
  const zones = session
    ? await db
        .select({ id: routers.id, name: routers.name, status: routers.status })
        .from(routers)
        .where(and(eq(routers.orgId, session.orgId), await scopeRoutersClause(session)))
        .orderBy(desc(routers.status), routers.name)
    : [];

  return (
    <div className="mx-auto max-w-5xl animate-fade-in-up">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <UserCog className="h-5 w-5 text-ink" />
            <h1 className="text-ink text-2xl font-semibold tracking-tight">Agent</h1>
          </div>
          <p className="mt-1 text-sm text-ink-soft">
            Vendez des forfaits internet en espèces via votre équipe — chaque vente
            crée un ticket sur le routeur de la zone et crédite automatiquement le solde flottant.
          </p>
        </div>
        <AddAgentModal />
      </div>

      <AgentList agents={agents} packages={orgPackages} zones={zones} />
    </div>
  );
}
