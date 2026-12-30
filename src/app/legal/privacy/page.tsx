import type { Metadata } from "next";
import LegalPage from "@/components/landing/LegalPage";
import { SITE_CITY, SITE_PHONE_DISPLAY, SITE_STREET } from "@/lib/site/contact";

export const metadata: Metadata = {
  title: "Politique de confidentialité | SafeLinkHub",
  description: "Quelles données SafeLinkHub collecte, pourquoi, combien de temps, avec qui elles sont partagées et comment exercer vos droits.",
};

export default function PrivacyPage() {
  return (
    <LegalPage
      eyebrow="Confidentialité"
      heading="Politique de confidentialité"
      lead="Ce que SafeLinkHub fait de vos données personnelles et de celles de vos clients Wi-Fi, et les droits dont vous disposez."
    >
      <section>
        <h2>1. Qui est responsable de vos données</h2>
        <p>
          SafeLinkHub édite une plateforme en ligne (SaaS) de gestion de hotspots Wi-Fi, de routeurs MikroTik,
          d&apos;encaissement Mobile Money et d&apos;accès distant, depuis {SITE_STREET}, {SITE_CITY}.
        </p>
        <p>
          SafeLinkHub est <strong>responsable du traitement</strong> des données des comptes de la plateforme
          (opérateurs, revendeurs, membres de leurs équipes). Pour les données des <strong>clients Wi-Fi</strong>{" "}
          d&apos;un opérateur (personnes qui se connectent à son hotspot), l&apos;opérateur est responsable du traitement
          et SafeLinkHub agit comme <strong>sous-traitant</strong>, sur ses instructions.
        </p>
        <p>
          Ces traitements sont soumis à la loi ivoirienne n° 2013-450 du 19 juin 2013 relative à la protection des
          données à caractère personnel.
        </p>
      </section>

      <section>
        <h2>2. Les données que nous traitons</h2>
        <ul>
          <li><strong>Compte</strong> : nom, adresse e-mail, téléphone, WhatsApp, pays, mot de passe (stocké sous forme hachée), réglages de double authentification.</li>
          <li><strong>Organisation et réseau</strong> : nom de l&apos;organisation, routeurs, identifiants d&apos;accès aux routeurs et clés des passerelles de paiement (chiffrés), réglages du portail captif.</li>
          <li><strong>Paiements et retraits</strong> : commandes, transactions, numéros Mobile Money de destination des retraits, historique du portefeuille. Une vérification d&apos;identité peut être demandée avant un retrait ; aucune pièce d&apos;identité n&apos;est conservée sur la plateforme.</li>
          <li><strong>Clients Wi-Fi des opérateurs</strong> : adresse MAC et adresse IP de l&apos;appareil, numéro de téléphone saisi pour recevoir un code ou payer, tickets achetés, durée et volume de connexion.</li>
          <li><strong>Données techniques</strong> : journaux de connexion et d&apos;erreurs, adresse IP, type de navigateur, actions sensibles réalisées dans le tableau de bord.</li>
          <li><strong>Échanges</strong> : messages envoyés par le formulaire de contact, le support ou l&apos;assistant de discussion. Dans l&apos;espace client, l&apos;assistante Noura garde vos échanges 90 jours pour pouvoir y revenir, et ce que vous lui demandez de retenir jusqu&apos;à ce que vous le lui fassiez oublier ; « Effacer sa mémoire », en bas de la conversation, supprime le tout aussitôt.</li>
          <li><strong>Cookies et traceurs</strong> : voir la <a href="/legal/cookies">politique cookies</a>.</li>
        </ul>
      </section>

      <section>
        <h2>3. Pourquoi nous les utilisons</h2>
        <ul>
          <li><strong>Fournir le service</strong> (exécution du contrat) : créer et sécuriser votre compte, piloter vos routeurs, vendre des tickets, encaisser les paiements, effectuer vos retraits, vous envoyer les alertes que vous avez choisies.</li>
          <li><strong>Respecter nos obligations légales</strong> : comptabilité, lutte contre la fraude et le blanchiment, réponses aux autorités compétentes.</li>
          <li><strong>Intérêt légitime</strong> : sécurité de la plateforme, détection d&apos;abus (score antifraude des retraits), amélioration du service, support.</li>
          <li><strong>Votre consentement</strong> : cookies de mesure d&apos;audience et de publicité, que vous pouvez retirer à tout moment.</li>
        </ul>
        <p>Nous ne vendons ni ne louons vos données.</p>
      </section>

      <section>
        <h2>4. Avec qui elles sont partagées</h2>
        <p>Uniquement avec les prestataires nécessaires au service, chacun pour sa seule mission :</p>
        <ul>
          <li>hébergement des serveurs et de la base de données (Hostinger) ; DNS et protection contre les attaques (Cloudflare) ;</li>
          <li>envoi des e-mails (Resend) ; envoi des SMS (Wassoya, via votre passerelle) ; WhatsApp (Meta), lorsque ce canal est activé ;</li>
          <li>passerelles de paiement et de retrait choisies par l&apos;opérateur (par exemple GeniusPay, SasPay/PayDunya, SebPay, FeexPay, PayDunya, PawaPay, Paystack, CinetPay) et opérateurs Mobile Money ; Stripe ou Binance Pay si vous réglez SafeLinkHub par carte ou en crypto depuis l&apos;étranger ;</li>
          <li>assistant de discussion et lecture des étiquettes de routeur photographiées (Mistral AI) : messages que vous lui adressez, état de vos routeurs et de vos ventes lorsque vous interrogez l&apos;agent de l&apos;espace client (sans numéro de client ni mot de passe), photo envoyée pour lecture, non conservée par SafeLinkHub ; sur ce site, questions écrites ou dites à Noura par les visiteurs ; sur le portail Wi-Fi, questions écrites ou dites à Noura par les clients, où les codes et les numéros écrits sont masqués, sans que l&apos;enregistrement de la voix soit gardé, ici comme sur le site ;</li>
          <li>Google, Meta et TikTok, uniquement si vous acceptez les cookies correspondants.</li>
        </ul>
        <p>
          Certains de ces prestataires traitent les données hors de Côte d&apos;Ivoire. Nous ne leur confions que ce qui est
          nécessaire et retenons des prestataires qui s&apos;engagent contractuellement à protéger les données.
        </p>
      </section>

      <section>
        <h2>5. Combien de temps nous les gardons</h2>
        <ul>
          <li>Données de compte et d&apos;organisation : pendant toute la durée du compte, puis supprimées dans les 12 mois suivant sa clôture, sauf obligation légale.</li>
          <li>Pièces et écritures comptables (transactions, retraits, factures) : 10 ans, durée imposée par le droit comptable OHADA.</li>
          <li>Données des clients Wi-Fi : selon les réglages et la durée de service de l&apos;opérateur.</li>
          <li>Journaux techniques : 12 mois au plus.</li>
          <li>Cookies : 13 mois au plus ; votre choix sur les cookies est redemandé tous les 6 mois.</li>
        </ul>
      </section>

      <section>
        <h2>6. Sécurité</h2>
        <p>
          Connexions chiffrées (HTTPS), secrets (mots de passe de routeurs, clés d&apos;API) chiffrés en base, mots de passe
          de compte hachés, double authentification exigée pour les retraits, accès internes limités aux personnes qui en
          ont besoin. Aucune mesure n&apos;étant infaillible, nous vous prévenons sans délai en cas d&apos;incident affectant vos données.
        </p>
      </section>

      <section>
        <h2>7. Vos droits</h2>
        <p>
          Vous pouvez demander l&apos;accès à vos données, leur rectification, leur suppression, ou vous opposer à un
          traitement pour un motif légitime. Écrivez-nous depuis la <a href="/contact">page Contact</a> ou appelez le{" "}
          {SITE_PHONE_DISPLAY}. Nous répondons dans un délai d&apos;un mois. Les clients Wi-Fi d&apos;un opérateur exercent
          leurs droits auprès de cet opérateur ; nous l&apos;aidons à y répondre.
        </p>
        <p>
          Vous pouvez aussi saisir l&apos;Autorité de Régulation des Télécommunications/TIC de Côte d&apos;Ivoire (ARTCI),
          autorité de protection des données personnelles.
        </p>
      </section>

      <section>
        <h2>8. Modifications</h2>
        <p>
          Cette politique peut évoluer avec le service. La date de dernière mise à jour figure en haut de page ; en cas
          de changement important, nous vous prévenons par e-mail ou dans votre tableau de bord.
        </p>
      </section>
    </LegalPage>
  );
}
