import type { Metadata } from "next";
import LegalPage from "@/components/landing/LegalPage";

export const metadata: Metadata = {
  title: "Conditions d'utilisation | SafeLinkHub",
  description: "Les règles d'utilisation de la plateforme SafeLinkHub : compte, service, paiements, retraits, données et responsabilités.",
};

export default function TermsPage() {
  return (
    <LegalPage
      eyebrow="Conditions"
      heading="Conditions générales d'utilisation"
      lead="Les règles qui encadrent l'utilisation de SafeLinkHub. En créant un compte, vous les acceptez."
    >
      <section>
        <h2>1. Objet</h2>
        <p>
          SafeLinkHub met à disposition des opérateurs Wi-Fi, fournisseurs d&apos;accès et revendeurs une plateforme en
          ligne pour piloter leurs routeurs MikroTik, vendre des accès Internet par tickets, encaisser par Mobile Money,
          retirer leurs gains et accéder à leurs équipements à distance.
        </p>
      </section>

      <section>
        <h2>2. Compte</h2>
        <ul>
          <li>Le compte est réservé aux professionnels et aux personnes majeures. Les informations fournies doivent être exactes et tenues à jour.</li>
          <li>Vous êtes responsable de la confidentialité de vos identifiants et des actions réalisées depuis votre compte et ceux des membres que vous invitez.</li>
          <li>Prévenez-nous sans délai de toute utilisation non autorisée.</li>
        </ul>
      </section>

      <section>
        <h2>3. Utilisation du service</h2>
        <ul>
          <li>Vous exercez votre activité dans le respect de la réglementation qui s&apos;y applique, notamment en matière de télécommunications, de commerce et de protection des données de vos clients.</li>
          <li>Il est interdit d&apos;utiliser la plateforme à des fins illicites, frauduleuses, ou pour porter atteinte à sa sécurité ou à celle de tiers.</li>
          <li>Vous restez responsable du contenu de vos portails captifs, de vos tarifs et de la relation avec vos clients Wi-Fi.</li>
        </ul>
      </section>

      <section>
        <h2>4. Disponibilité</h2>
        <p>
          Nous faisons nos meilleurs efforts pour que le service soit accessible en permanence, sans pouvoir le garantir :
          maintenances, pannes des opérateurs Internet, de l&apos;électricité, des passerelles de paiement ou de vos
          équipements peuvent l&apos;interrompre. Les routeurs continuent de servir les clients déjà connectés même lorsque
          la plateforme est momentanément injoignable.
        </p>
      </section>

      <section>
        <h2>5. Prix et paiement</h2>
        <p>
          Les services payants (abonnements, installations, accès distant, options) sont facturés aux tarifs affichés sur
          le site ou dans le tableau de bord au moment de la commande, en francs CFA. Ils sont réglés depuis le
          portefeuille SafeLinkHub ou par Mobile Money. Sauf mention contraire, une somme payée pour un service fourni
          n&apos;est pas remboursable.
        </p>
      </section>

      <section>
        <h2>6. Encaissements et retraits</h2>
        <ul>
          <li>Les paiements de vos clients Wi-Fi transitent par les passerelles que vous avez configurées (GeniusPay, SasPay, SebPay, FeexPay, PayDunya, PawaPay, Paystack…), selon leurs propres conditions et frais.</li>
          <li>Les retraits de gains exigent la double authentification et peuvent être soumis à vérification, à une vérification d&apos;identité et à un délai de réserve avant exécution, pour protéger vos fonds contre la fraude.</li>
          <li>SafeLinkHub peut suspendre un retrait en cas de soupçon de fraude, le temps de la vérification.</li>
        </ul>
      </section>

      <section>
        <h2>7. Données</h2>
        <p>
          Le traitement des données personnelles est décrit dans la <a href="/legal/privacy">politique de
          confidentialité</a>. Pour les données de vos clients Wi-Fi, vous êtes responsable du traitement et SafeLinkHub
          agit en sous-traitant, sur vos instructions.
        </p>
      </section>

      <section>
        <h2>8. Propriété intellectuelle</h2>
        <p>
          La plateforme, ses logiciels, modèles de portails, marques et contenus appartiennent à SafeLinkHub ou à ses
          partenaires. Vous bénéficiez d&apos;un droit d&apos;utilisation personnel, non exclusif et non transférable pour la
          durée de votre compte. Vos propres contenus (logos, textes de portail) restent les vôtres.
        </p>
      </section>

      <section>
        <h2>9. Responsabilité</h2>
        <p>
          SafeLinkHub n&apos;est pas responsable des dommages indirects (perte de chiffre d&apos;affaires, de clientèle), ni des
          défaillances des opérateurs Internet, des passerelles de paiement ou de vos équipements. Notre responsabilité
          est, en tout état de cause, limitée aux sommes que vous nous avez payées au cours des 12 derniers mois.
        </p>
      </section>

      <section>
        <h2>10. Suspension et résiliation</h2>
        <p>
          Vous pouvez cesser d&apos;utiliser le service et demander la clôture de votre compte à tout moment. Nous pouvons
          suspendre ou clôturer un compte en cas de manquement grave à ces conditions, de fraude ou d&apos;impayé, après
          vous avoir prévenu sauf urgence.
        </p>
      </section>

      <section>
        <h2>11. Droit applicable</h2>
        <p>
          Ces conditions sont régies par le droit ivoirien. À défaut d&apos;accord amiable, tout litige relève des tribunaux
          compétents d&apos;Abidjan. Nous pouvons les faire évoluer ; la version en vigueur est celle publiée sur cette page.
        </p>
      </section>
    </LegalPage>
  );
}
