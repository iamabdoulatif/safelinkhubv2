import { and, asc, desc, eq, sql } from "drizzle-orm";
import { backupScope } from "@/lib/mikrotik/backup-scope";
import { scopeRoutersClause } from "@/lib/org/member-sites";
import { getDb } from "@/lib/db";
import { routerRestoreJobs, routers } from "@/lib/db/schema";
import { getSession } from "@/lib/auth/session";
import { BACKUP_RETENTION, listOrgBackups } from "@/lib/mikrotik/router-backup";
import { getOrgUploadedBackups } from "@/lib/mikrotik/backup-upload-actions";
import Disclosure from "@/components/ui/Disclosure";
import BackupsManager from "./BackupsManager";
import RestoreGuide from "./RestoreGuide";
import RscTransferCard from "./RscTransferCard";
import UploadedBackupsCard from "./UploadedBackupsCard";

// La restauration réelle recrée les tickets UN À UN (RouterOS n'a pas d'ajout en
// lot), soit plusieurs minutes pour un gros site comme RUE-NICOLAS. Elle tourne
// désormais en tâche de fond via after() (voir startRestoreJob) : le clic répond
// tout de suite et le navigateur sonde l'avancement, ce qui contourne la coupure
// à ~100 s de Cloudflare qui tuait l'ancienne requête synchrone.
//
// Ce plafond borne la durée du callback after() (et des autres Server Actions de
// la page : sauvegarde manuelle, scan, simulation). 800 s = même budget que la
// sauvegarde nocturne (cron router-backup), qui lit autant de tickets.
export const maxDuration = 800;

export default async function RouterBackupsPage() {
  const session = await getSession();
  const db = getDb();

  const [backups, orgRouters] = session
    ? await Promise.all([
        listOrgBackups(session),
        db
          .select({ id: routers.id, name: routers.name, status: routers.status, model: routers.model })
          .from(routers)
          .where(and(eq(routers.orgId, session.orgId), await scopeRoutersClause(session)))
          .orderBy(asc(routers.name)),
      ])
    : [[], []];

  // Job de restauration encore VIVANT : permet de reprendre le suivi si l'admin a
  // rafraîchi ou rouvert la page pendant une restauration longue. Le seuil de
  // fraîcheur du heartbeat (120 s, aligné sur RESTORE_JOB_STALE_MS) est évalué en
  // SQL (now()) pour ne pas dépendre de l'horloge du rendu — un job figé est
  // présumé mort et n'est pas rattaché.
  //
  // Requête ISOLÉE et tolérante : si la table n'existe pas encore (déploiement
  // arrivé avant la migration), on dégrade en « pas de reprise auto » au lieu de
  // faire planter toute la page — sans ce garde-fou, l'ordre migration/déploiement
  // deviendrait un piège capable de casser la page qu'on répare.
  const runningJobs = session
    ? await db
        .select({
          id: routerRestoreJobs.id,
          backupId: routerRestoreJobs.backupId,
          targetRouterId: routerRestoreJobs.targetRouterId,
        })
        .from(routerRestoreJobs)
        .where(
          and(
            eq(routerRestoreJobs.orgId, session.orgId), await backupScope(session, routerRestoreJobs.targetRouterId),
            eq(routerRestoreJobs.status, "running"),
            sql`${routerRestoreJobs.updatedAt} > now() - interval '120 seconds'`,
          ),
        )
        .orderBy(desc(routerRestoreJobs.updatedAt))
        .limit(1)
        .catch(() => [])
    : [];

  // Ne rattache l'UI qu'à un job dont la sauvegarde et la cible existent encore.
  const live = runningJobs[0];
  const initialJob =
    live && live.backupId && live.targetRouterId
      ? { jobId: live.id, backupId: live.backupId, targetRouterId: live.targetRouterId }
      : null;

  // Tolérant à l'ordre migration/déploiement : si la table n'existe pas encore,
  // on dégrade en liste vide au lieu de casser toute la page (même garde-fou que
  // la requête runningJobs ci-dessus).
  const uploadedBackups = session ? await getOrgUploadedBackups().catch(() => []) : [];

  return (
    /* Marge basse : la bulle d'assistance recouvrait le dernier bouton. */
    <div className="animate-fade-in-up space-y-6 pb-20">
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Sauvegardes</h1>
          <p className="mt-1 text-sm text-ink-soft">Une copie chaque nuit à 02:30, les {BACKUP_RETENTION} dernières sont gardées.</p>
        </div>
        <RestoreGuide />
      </header>

      <BackupsManager
        backups={backups.map((b) => ({
          id: b.id,
          routerId: b.routerId,
          routerName: b.routerName,
          model: b.model,
          rosVersion: b.rosVersion,
          trigger: b.trigger,
          sizeBytes: b.sizeBytes,
          counts: (b.counts ?? {}) as Record<string, number>,
          createdAt: b.createdAt.toISOString(),
          orphan: b.orphan,
        }))}
        routers={orgRouters}
        initialJob={initialJob}
        now={new Date().toISOString()}
      />

      {/* Outils ponctuels, repliés : on s'en sert lors d'une migration, pas au
          quotidien. */}
      <section className="space-y-3 pt-2">
        <h2 className="text-sm font-semibold text-ink">Restaurer depuis un fichier</h2>
        <Disclosure title="Export texte (.rsc)" hint="Reprendre les tickets d’un ancien routeur, même s’il n’a jamais été relié ici">
          <RscTransferCard routers={orgRouters} />
        </Disclosure>
        <Disclosure title="Sauvegarde MikroTik (.backup)" hint="Remettre toute la configuration, sur le même routeur physique uniquement">
          <UploadedBackupsCard
            routers={orgRouters}
            initialItems={uploadedBackups.map((b) => ({
              id: b.id,
              fileName: b.fileName,
              sizeBytes: b.sizeBytes,
              encrypted: b.encrypted,
              uploadedByName: b.uploadedByName,
              createdAt: b.createdAt.toISOString(),
            }))}
          />
        </Disclosure>
      </section>
    </div>
  );
}
