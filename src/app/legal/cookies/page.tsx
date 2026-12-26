import type { Metadata } from "next";
import LegalPage from "@/components/landing/LegalPage";
import CookieSettingsButton from "@/components/consent/CookieSettingsButton";
import { Table, Td, Th, Tr } from "@/components/ui/Table";

export const metadata: Metadata = {
  title: "Politique cookies | SafeLinkHub",
  description: "Les cookies et traceurs utilisés par SafeLinkHub, à quoi ils servent, combien de temps ils durent et comment les refuser.",
};

const COOKIES = [
  { name: "safelinkhub_session", who: "SafeLinkHub", purpose: "Vous garder connecté au tableau de bord.", life: "7 jours", cat: "Nécessaire" },
  { name: "safelinkhub_authed", who: "SafeLinkHub", purpose: "Savoir, sans lire la session, qu'il faut afficher « Tableau de bord » au lieu de « Connexion ».", life: "7 jours", cat: "Nécessaire" },
  { name: "safelinkhub_mfa_pending", who: "SafeLinkHub", purpose: "Étape de double authentification en cours.", life: "Quelques minutes", cat: "Nécessaire" },
  { name: "slh_lang", who: "SafeLinkHub", purpose: "Langue choisie.", life: "1 an", cat: "Nécessaire" },
  { name: "slh_consent (stockage local)", who: "SafeLinkHub", purpose: "Mémoriser vos choix sur les cookies.", life: "6 mois", cat: "Nécessaire" },
  { name: "_ga, _ga_*", who: "Google Analytics", purpose: "Compter les visites et les pages vues.", life: "13 mois", cat: "Mesure d'audience" },
  { name: "Google Tag Manager", who: "Google", purpose: "Charger les outils de mesure.", life: "Session", cat: "Mesure d'audience" },
  { name: "_fbp", who: "Meta", purpose: "Mesurer l'efficacité de nos publicités Facebook et Instagram.", life: "3 mois", cat: "Publicité" },
  { name: "_ttp", who: "TikTok", purpose: "Mesurer l'efficacité de nos publicités TikTok.", life: "13 mois", cat: "Publicité" },
  { name: "Cookies AdSense (__gads, __gpi…)", who: "Google", purpose: "Afficher et mesurer les annonces du blog.", life: "13 mois", cat: "Publicité" },
];

export default function CookiesPage() {
  return (
    <LegalPage
      eyebrow="Cookies"
      heading="Politique cookies"
      lead="Ce que nous déposons sur votre appareil, pourquoi, et comment garder la main dessus."
    >
      <section>
        <h2>1. Ce qu&apos;est un cookie</h2>
        <p>
          Un cookie est un petit fichier déposé par un site dans votre navigateur. D&apos;autres traceurs (stockage
          local, pixels) fonctionnent de la même manière ; cette politique les couvre tous.
        </p>
      </section>

      <section>
        <h2>2. Vos choix</h2>
        <p>
          Les cookies <strong>nécessaires</strong> font fonctionner le service et ne demandent pas votre accord. Les
          cookies de <strong>mesure d&apos;audience</strong> et de <strong>publicité</strong> ne sont déposés qu&apos;après
          votre accord, donné dans le bandeau qui s&apos;affiche à votre première visite. Fermer ce bandeau revient à
          refuser. Votre choix est gardé 6 mois, puis redemandé.
        </p>
        <p>
          <CookieSettingsButton className="slate-btn slate-btn-dark mt-2 min-h-11 px-5 text-sm" />
        </p>
        <p>
          Vous pouvez aussi effacer ou bloquer les cookies dans les réglages de votre navigateur ; le tableau de bord ne
          fonctionnera plus sans les cookies nécessaires.
        </p>
      </section>

      <section>
        <h2>3. Liste des cookies</h2>
        <Table className="mt-3" caption="Cookies utilisés" scrollLabel="Cookies utilisés">
          <thead>
            <tr>
              <Th>Nom</Th>
              <Th>Déposé par</Th>
              <Th>À quoi il sert</Th>
              <Th>Durée</Th>
              <Th>Catégorie</Th>
            </tr>
          </thead>
          <tbody>
            {COOKIES.map((c) => (
              <Tr key={c.name}>
                <Td className="font-mono text-xs">{c.name}</Td>
                <Td>{c.who}</Td>
                <Td>{c.purpose}</Td>
                <Td>{c.life}</Td>
                <Td>{c.cat}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
        <p className="mt-3 text-sm text-ink-soft">
          Les outils tiers ne sont actifs que si nous les avons configurés ; leurs durées sont celles annoncées par
          Google, Meta et TikTok.
        </p>
      </section>

      <section>
        <h2>4. Contenus de tiers</h2>
        <p>
          La carte de la page Contact vient d&apos;OpenStreetMap : elle ne se charge que lorsque vous cliquez dessus, et
          OpenStreetMap peut alors déposer ses propres cookies. Le portail captif Wi-Fi de nos opérateurs n&apos;utilise aucun
          traceur publicitaire.
        </p>
        <p>
          Pour le reste du traitement de vos données, voir la <a href="/legal/privacy">politique de confidentialité</a>.
        </p>
      </section>
    </LegalPage>
  );
}
