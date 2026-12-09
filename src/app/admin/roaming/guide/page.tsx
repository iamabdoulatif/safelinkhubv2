import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Table, Td, Th, Tr } from "@/components/ui/Table";

export const metadata = { title: "Guide du roaming" };

/**
 * Tutoriel de A à Z de /admin/roaming, rédigé d'après le code (libellés,
 * limites et messages d'erreur réels). Page statique : à tenir à jour quand
 * la console ou les messages de src/lib/roaming changent.
 */

const B = ({ children }: { children: ReactNode }) => (
  <strong className="font-semibold text-ink">{children}</strong>
);
const P = ({ children }: { children: ReactNode }) => (
  <p className="mt-3 text-sm leading-6 text-ink-soft">{children}</p>
);
const H3 = ({ children }: { children: ReactNode }) => (
  <h3 className="mt-6 text-base font-semibold text-ink">{children}</h3>
);
const Ol = ({ items }: { items: ReactNode[] }) => (
  <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm leading-6 text-ink-soft">
    {items.map((item, i) => (
      <li key={i}>{item}</li>
    ))}
  </ol>
);
const Ul = ({ items }: { items: ReactNode[] }) => (
  <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-6 text-ink-soft">
    {items.map((item, i) => (
      <li key={i}>{item}</li>
    ))}
  </ul>
);
function Grid({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <Table className="mt-4">
      <thead>
        <tr>
          {head.map((h) => (
            <Th key={h}>{h}</Th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <Tr key={i}>
            {row.map((cell, j) => (
              <Td key={j}>
                {cell}
              </Td>
            ))}
          </Tr>
        ))}
      </tbody>
    </Table>
  );
}

const SECTIONS = [
  ["bref", "Le roaming en bref"],
  ["avant", "Avant de commencer"],
  ["etape-1", "Étape 1 — Organiser les zones"],
  ["etape-2", "Étape 2 — Définir les forfaits"],
  ["etape-3", "Étape 3 — Créer et gérer les accès"],
  ["carte", "Suivre le réseau sur la carte"],
  ["modifier", "Modifier, mettre en pause, supprimer"],
  ["depannage", "Dépannage"],
] as const;

function Section({ id, children }: { id: (typeof SECTIONS)[number][0]; children: ReactNode }) {
  const title = SECTIONS.find(([key]) => key === id)?.[1];
  return (
    <section id={id} className="scroll-mt-20 border-t border-line pt-8">
      <h2 className="text-lg font-semibold text-ink">{title}</h2>
      {children}
    </section>
  );
}

export default function RoamingGuidePage() {
  return (
    <div className="mx-auto max-w-3xl space-y-8 pb-12">
      <header>
        <Link
          href="/admin/roaming"
          className="inline-flex min-h-10 items-center gap-1.5 text-sm text-ink-soft hover:text-ink"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Retour au roaming
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
          Guide du roaming, de A à Z
        </h1>
        <nav aria-label="Sommaire" className="mt-4 rounded-xl border border-line bg-paper p-4">
          <ol className="grid gap-1 text-sm sm:grid-cols-2">
            {SECTIONS.map(([id, title]) => (
              <li key={id}>
                <a href={`#${id}`} className="inline-flex min-h-8 items-center text-ink-soft hover:text-ink">
                  {title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      </header>

      <Section id="bref">
        <P>
          Le roaming permet à un client de payer une seule fois et de se connecter sur toutes les
          zones Wi-Fi d&apos;un même groupe, avec le même code. Un ticket d&apos;un jour acheté au
          marché fonctionne aussi à la gare, si les deux MikroTik sont dans le même groupe.
        </P>
        <P>Cinq mots suffisent pour tout comprendre :</P>
        <Grid
          head={["Terme", "Ce que c'est", "Exemple"]}
          rows={[
            ["Zone", "Un MikroTik lié à SafeLinkHub, qui diffuse un hotspot", "HSPT-MOSQUEE-ADJA"],
            ["Groupe", "Un ensemble de zones qui acceptent les mêmes accès", "Quartier Nord"],
            ["Profil", "Une vitesse et une durée, communes à tous vos groupes", "01-JOUR, 5 Mbit/s"],
            ["Offre", "Un profil vendu dans un groupe, à un prix donné", "01-JOUR à 200 XOF dans Quartier Nord"],
            [
              "Accès",
              "Ce que reçoit l'utilisateur : un ticket (code tiré au hasard, vendu en lot) ou un compte nominatif (identifiant choisi, pour une personne)",
              "k3f9zq · aroune",
            ],
          ]}
        />
        <P>
          La page est une console par groupe. Vos groupes sont listés à gauche (au-dessus sur
          téléphone) ; le groupe choisi s&apos;ouvre à droite avec quatre onglets, <B>Offres</B>,{" "}
          <B>Zones</B>, <B>Comptes</B> et <B>Carte</B>, et le bouton <B>Créer des accès</B> dans son
          en-tête. Le parcours tient en trois temps : créer le groupe, mettre des offres en vente,
          créer les accès.
        </P>
      </Section>

      <Section id="avant">
        <P>
          Il faut au moins deux MikroTik liés à SafeLinkHub et en ligne pour que le roaming ait un
          sens ; un seul suffit techniquement pour créer un groupe.
        </P>
        <Ul
          items={[
            <>
              Vos routeurs apparaissent dans <B>Réseau › Routeurs</B> avec le statut « En ligne ».
            </>,
            "Le hotspot est actif sur chacun d'eux (portail captif installé ou configuration d'origine).",
            "Vous avez un rôle d'administrateur dans l'organisation : les autres rôles ne voient pas les boutons de création.",
          ]}
        />
        <P>
          Une règle guide tout le module : un accès est posé à l&apos;identique sur toutes les zones
          du groupe, ou nulle part. Si un seul MikroTik du groupe ne répond pas pendant une
          création, l&apos;opération est annulée et nettoyée plutôt que de laisser un code qui
          marcherait ici mais pas là.
        </P>
      </Section>

      <Section id="etape-1">
        <P>
          Un groupe rassemble les MikroTik dont les clients pourront passer de l&apos;un à
          l&apos;autre sans repayer.
        </P>
        <Ol
          items={[
            <>
              Cliquez sur <B>Nouveau groupe</B> (ou <B>Créer mon premier groupe</B> si la page est
              vide).
            </>,
            "Donnez-lui un nom parlant, par exemple « Quartier Nord ». Le code du groupe (QUARTIER-NORD) est déduit du nom ; il doit être unique dans votre organisation.",
            "Cochez les MikroTik couverts. Il en faut au moins un.",
            <>
              Cliquez sur <B>Créer le groupe</B>.
            </>,
          ]}
        />
        <P>
          Le groupe apparaît dans la liste avec ses zones en ligne (« 3/4 en ligne »), ses offres
          en vente et ses comptes. Cliquez dessus pour l&apos;ouvrir :
        </P>
        <Ul
          items={[
            <>
              <B>Onglet Zones › Ajouter une zone</B> : les comptes déjà créés sont d&apos;abord
              recopiés sur le nouveau MikroTik, puis la zone rejoint le groupe. L&apos;ajout est
              refusé si aucune zone actuelle ne répond.
            </>,
            <>
              <B>Retirer la zone</B> : les comptes du groupe sont d&apos;abord effacés de ce
              MikroTik. Le retrait est refusé si le routeur ne répond pas, ou s&apos;il s&apos;agit
              de la dernière zone d&apos;un groupe qui porte des comptes.
            </>,
            <>
              <B>Mettre en pause / Reprendre</B>, dans l&apos;en-tête du groupe : un groupe en
              pause n&apos;accepte plus de nouvelles créations d&apos;accès.
            </>,
          ]}
        />
        <P>
          Le groupe est prêt : passez à son onglet <B>Offres</B>.
        </P>
      </Section>

      <Section id="etape-2">
        <P>
          Un forfait roaming se construit en deux temps : un profil commun (ce que le client
          obtient), puis une offre par groupe (où et à quel prix on le vend).
        </P>
        <H3>Créer un profil commun</H3>
        <Ol
          items={[
            <>
              Dans l&apos;onglet <B>Offres</B> du groupe, sous <B>Profils communs</B>, cliquez sur{" "}
              <B>+ Profil</B>.
            </>,
            <>
              Saisissez la durée : une valeur et une unité (Minutes, Heures, Jours, Semaines, Mois)
              ou <B>Illimité</B> pour un accès sans échéance.
            </>,
            "Saisissez le débit montant et le débit descendant, en Mbit/s.",
            "Saisissez le tarif catalogue, en XOF.",
            <>
              Cliquez sur <B>Ajouter le profil</B>.
            </>,
          ]}
        />
        <P>
          Le nom du profil est tiré de la durée (01-JOUR, 05-HEURES…). Seules les durées que
          SafeLinkHub sait poser sur un MikroTik sont acceptées.
        </P>
        <H3>Activer une offre dans un groupe</H3>
        <Ol
          items={[
            <>
              Dans l&apos;onglet <B>Offres</B>, cliquez sur <B>+ Offre</B>, ou sur <B>Vendre ici</B>{" "}
              en face d&apos;un profil commun : le profil est alors déjà choisi.
            </>,
            "Vérifiez le groupe (celui qui est ouvert est présélectionné) et le profil.",
            "Laissez le tarif spécifique vide pour reprendre le prix catalogue, ou saisissez un prix propre à ce groupe (0 est accepté).",
            <>
              Cliquez sur <B>Activer l&apos;offre</B>.
            </>,
          ]}
        />
        <P>Un même profil peut être vendu dans plusieurs groupes à des prix différents :</P>
        <Grid
          head={["Profil", "Tarif catalogue", "Groupe", "Prix de vente", "Source du prix"]}
          rows={[
            ["01-JOUR", "200 XOF", "Quartier Nord", "200 XOF", "Prix catalogue"],
            ["01-JOUR", "200 XOF", "Centre-ville", "250 XOF", "Tarif spécifique au groupe"],
          ]}
        />
        <P>
          L&apos;onglet <B>Offres</B> liste ce que le groupe vend : prix, origine du prix
          (catalogue ou spécifique au groupe) et état, <B>En vente</B> ou <B>En pause</B>. Chaque
          offre peut être mise en pause puis reprise. Sous la liste, un profil commun déjà proposé
          porte la mention « Vendu dans ce groupe ».
        </P>
      </Section>

      <Section id="etape-3">
        <P>
          Il existe deux sortes d&apos;accès : les tickets en lot, pour la vente, et les comptes
          nominatifs, pour des personnes. Dans les deux cas, l&apos;accès est créé sur toutes les
          zones du groupe en une seule opération.
        </P>
        <Grid
          head={["", "Tickets en lot", "Compte nominatif"]}
          rows={[
            ["Pour qui", "Clients de passage", "Technicien, gérant, abonné"],
            ["Identifiant", "Code tiré au hasard, qui sert aussi de mot de passe", "Choisi par vous (« aroune »)"],
            ["Quantité", "1 à 200 par lot", "Un à la fois"],
            [
              "Bouton",
              <>
                <B>Créer des accès</B> (en-tête du groupe)
              </>,
              <>
                <B>Nouveau compte</B> (onglet Comptes)
              </>,
            ],
          ]}
        />
        <H3>Créer un lot de tickets</H3>
        <P>
          Le bouton <B>Créer des accès</B> se trouve dans l&apos;en-tête du groupe ouvert ; il
          n&apos;apparaît pas sur un groupe en pause. Si le groupe ne vend encore rien, le panneau
          le signale et propose <B>Activer une offre</B>.
        </P>
        <Ol
          items={[
            <>
              Cliquez sur <B>Créer des accès</B>.
            </>,
            "Vérifiez le groupe : celui qui est ouvert est présélectionné, et la liste indique combien de zones sont en ligne (« 3/4 en ligne »).",
            "Choisissez l'offre.",
            "Indiquez la quantité (10 par défaut, 200 au plus), un préfixe facultatif de 10 caractères au plus (« nord » donne nordk3f9zq) et une note (« lot juillet »).",
            <>
              Cliquez sur <B>Créer les tickets</B>.
            </>,
          ]}
        />
        <P>
          La note devient le commentaire des tickets sur le MikroTik : MikHmon l&apos;affiche, ce
          qui permet d&apos;y filtrer et d&apos;imprimer le lot.
        </P>
        <H3>Créer un compte nominatif</H3>
        <Ol
          items={[
            <>
              Dans l&apos;onglet <B>Comptes</B> du groupe, cliquez sur <B>Nouveau compte</B>.
            </>,
            <>
              Vérifiez le groupe (celui qui est ouvert est présélectionné) et choisissez
              l&apos;offre. Avec une offre <B>Illimité</B>, le compte n&apos;expire jamais :
              c&apos;est l&apos;usage type d&apos;un compte de technicien.
            </>,
            "Saisissez l'identifiant : 2 à 32 caractères, lettres, chiffres, point, tiret, souligné ou arobase, sans espace ni accent.",
            "Saisissez un mot de passe, ou laissez le champ vide pour reprendre l'identifiant.",
            <>
              Cliquez sur <B>Créer l&apos;utilisateur</B>.
            </>,
          ]}
        />
        <H3>Gérer les comptes existants</H3>
        <Ul
          items={[
            <>
              L&apos;onglet <B>Comptes</B> ne montre que les comptes du groupe ouvert ;{" "}
              <B>Rechercher un compte</B> les filtre par identifiant, offre ou note.
            </>,
            "Le mot de passe n'est pas conservé par SafeLinkHub : il est relu à la demande sur le MikroTik, qui reste la source de vérité.",
            <>
              <B>Modifier</B> change l&apos;identifiant, l&apos;offre ou le mot de passe sur toutes
              les zones joignables.
            </>,
            <>
              <B>Supprimer</B> retire le compte de toutes les zones.
            </>,
          ]}
        />
        <H3>L&apos;appareil mémorisé</H3>
        <P>
          La première connexion réussie d&apos;un compte enregistre son téléphone pour toutes les
          zones du groupe : l&apos;utilisateur passe ensuite d&apos;une zone à l&apos;autre sans
          ressaisir son code. Le code reste valable partout ; si le téléphone change
          d&apos;adresse privée, la liaison suit après une nouvelle connexion réussie.
        </P>
        <Ul
          items={[
            <>
              <B>Resynchroniser</B> recopie la liaison sur les zones qui ne l&apos;ont pas encore.
            </>,
            <>
              <B>Changer d&apos;appareil</B> retire les sessions et cookies de l&apos;ancien
              téléphone de toutes les zones, puis laisse le suivant être mémorisé à sa première
              connexion.
            </>,
          ]}
        />
      </Section>

      <Section id="carte">
        <P>
          L&apos;onglet <B>Carte</B> du groupe montre où sont ses zones et où chaque compte
          nominatif est reconnu.
        </P>
        <Ul
          items={[
            "Chaque MikroTik est placé selon la latitude et la longitude de sa fiche routeur : vert s'il est en ligne, orange s'il est hors ligne.",
            "Les zones d'un même groupe sont reliées : trait plein si les deux sont en ligne, pointillé sinon.",
            <>
              Le panneau de la carte liste les zones du groupe et ses <B>Appareils suivis</B>{" "}
              (compte, adresse MAC, zones où la liaison est posée).
            </>,
            "Une zone sans coordonnées n'est pas placée : renseignez sa localisation dans la fiche du routeur pour la voir sur la carte.",
          ]}
        />
        <P>
          Côté client, rien ne change : il se connecte au portail de n&apos;importe quelle zone du
          groupe avec son code, puis passe d&apos;une zone à l&apos;autre sans le ressaisir une
          fois son appareil mémorisé.
        </P>
      </Section>

      <Section id="modifier">
        <P>
          Toute modification de prix ne vaut que pour les accès créés ensuite : les tickets déjà
          émis gardent le tarif et le profil qu&apos;ils ont reçus.
        </P>
        <Grid
          head={["Élément", "Modifier", "Mettre en pause", "Supprimer"]}
          rows={[
            [
              "Groupe",
              <>
                Nom, par <B>Modifier</B> dans l&apos;en-tête du groupe
              </>,
              <>
                <B>Mettre en pause</B> : plus aucune création d&apos;accès
              </>,
              "Refusé tant qu'il porte des comptes nominatifs : supprimez-les d'abord. Les tickets déjà vendus gardent leur code mais perdent le lien avec le groupe.",
            ],
            [
              "Zone",
              "—",
              "—",
              <>
                <B>Retirer la zone</B> : les comptes du groupe sont d&apos;abord effacés de ce
                MikroTik
              </>,
            ],
            ["Profil", "Durée, débits, tarif catalogue", "—", "Refusé tant qu'une offre ou un accès l'utilise"],
            [
              "Offre",
              "Tarif spécifique, ou retour au prix catalogue",
              <>
                Oui, puis <B>Reprendre</B>
              </>,
              "Oui",
            ],
            ["Compte nominatif", "Identifiant, offre, mot de passe", "—", "Retiré de toutes les zones"],
          ]}
        />
        <P>
          La suppression d&apos;un groupe ou le retrait d&apos;une zone ne retire pas les profils
          déjà posés sur les MikroTik : ils restent inutilisés sur le routeur.
        </P>
      </Section>

      <Section id="depannage">
        <P>
          La plupart des refus viennent d&apos;un MikroTik hors ligne ou d&apos;une étape sautée ;
          le message affiché dit laquelle.
        </P>
        <Grid
          head={["Message ou symptôme", "Cause", "Que faire"]}
          rows={[
            [
              "« Ce groupe ne vend aucune offre pour l’instant » à la création d'accès",
              "Aucune offre active dans ce groupe",
              <>
                Cliquez sur <B>Activer une offre</B>, ou sur <B>Vendre ici</B> dans l&apos;onglet
                Offres
              </>,
            ],
            [
              "« Aucune offre active » dans la liste",
              "Le groupe choisi n'a pas d'offre, ou elles sont en pause",
              "Activez ou reprenez une offre pour ce groupe",
            ],
            [
              "« Ce groupe roaming est introuvable ou désactivé »",
              "Le groupe est en pause",
              <>
                Cliquez sur <B>Reprendre</B> dans l&apos;en-tête du groupe
              </>,
            ],
            [
              "« Ce groupe n'a aucun MikroTik actif »",
              "Aucune zone du groupe n'est disponible",
              <>
                Vérifiez les routeurs dans <B>Réseau › Routeurs</B>
              </>,
            ],
            [
              "Opération annulée, « un MikroTik a refusé l'opération »",
              "Une zone n'a pas répondu ; rien n'a été laissé à moitié",
              "Attendez que toutes les zones soient en ligne, puis relancez",
            ],
            [
              "« La création a dépassé son délai »",
              "Zones lentes à répondre",
              "Relancez l'opération, ou réduisez la quantité du lot",
            ],
            [
              "« Création interrompue » sur un compte",
              "La création s'est arrêtée en cours de route",
              "Supprimez ce compte pour terminer son nettoyage, puis recréez-le",
            ],
            [
              "« Aucune zone actuelle ne répond » à l'ajout d'une zone",
              "Les comptes ne peuvent pas être recopiés sans une zone joignable",
              "Remettez au moins une zone du groupe en ligne",
            ],
            [
              "« Des comptes sont en cours de création »",
              "Une création tourne encore sur ce groupe",
              "Attendez sa fin avant d'ajouter une zone",
            ],
            [
              "« L'identifiant … est déjà utilisé »",
              "Un ticket ou un compte porte déjà ce nom",
              "Choisissez un autre identifiant",
            ],
            [
              "« Le code de groupe … existe déjà »",
              "Deux groupes ont un nom trop proche",
              "Changez le nom ou le code du groupe",
            ],
            [
              "« Durée non reconnue »",
              "Durée que le MikroTik ne sait pas appliquer",
              "Choisissez une des durées proposées dans le message",
            ],
            [
              "Le client doit ressaisir son code dans une autre zone",
              "La liaison de l'appareil n'est pas encore sur cette zone",
              <>
                <B>Resynchroniser</B> le compte, et vérifier que la zone est dans le groupe et en
                ligne
              </>,
            ],
          ]}
        />
      </Section>
    </div>
  );
}
