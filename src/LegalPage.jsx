// Pages légales : conditions générales (utilisation et vente sur la
// marketplace), politique de confidentialité, mentions légales.
//
// À COMPLÉTER avant la mise en ligne : les valeurs entre crochets de EDITEUR
// ci-dessous (elles s'affichent surlignées tant qu'elles ne sont pas remplies),
// puis faire relire l'ensemble par un juriste.

export const MAJ = '10 décembre 2026'

const EDITEUR = {
  nom: 'AR Digital Consulting',
  forme: 'SAS à associé unique au capital de 1 000 €',
  siret: '900 192 774 00017',
  rcs: 'Paris 900 192 774',
  tva: 'FR73900192774',
  adresse: '365 rue de Vaugirard, 75015 Paris',
  email: '[Adresse e-mail de contact]',
  directeur: 'Rony Boukhris, Président',
  hebergeur: 'Hostinger International Ltd, 61 Lordou Vironos Street, 6023 Larnaca, Chypre (www.hostinger.fr)',
  mediateur: '[Nom, site web et adresse du médiateur de la consommation]',
  fraisEnvoiCentre: '[Qui paie l\'envoi du vendeur vers le centre : vendeur, ou PokeStars via une étiquette prépayée]',
}

// Valeur encore à remplir : visible tout de suite sur la page.
function V({ k }) {
  const val = EDITEUR[k]
  return val.startsWith('[') ? <mark className="bg-yellow-200 text-black px-1 rounded">{val}</mark> : <>{val}</>
}

function Section({ titre, children }) {
  return (
    <section className="mt-8">
      <h2 className="text-xl font-display font-extrabold mb-3">{titre}</h2>
      <div className="flex flex-col gap-3 leading-relaxed text-[15px]">{children}</div>
    </section>
  )
}

const DOCS = {
  cgu: { titre: 'Conditions générales d\'utilisation et de vente', Corps: CGU },
  confidentialite: { titre: 'Politique de confidentialité', Corps: Confidentialite },
  mentions: { titre: 'Mentions légales', Corps: Mentions },
}

export default function LegalPage({ doc }) {
  const d = DOCS[doc] || DOCS.cgu
  return (
    <article className="max-w-3xl mx-auto py-10 px-1">
      <nav className="flex flex-wrap gap-2 mb-6 text-sm" aria-label="Documents légaux">
        {Object.entries(DOCS).map(([id, x]) => (
          <a key={id} href={`/legal/${id}`} aria-current={x === d ? 'page' : undefined}
            className={`px-3 py-1.5 rounded-full border ${x === d ? 'border-ink bg-ink text-surface' : 'border-line hover:border-ink'}`}>{x.titre}</a>
        ))}
      </nav>
      <h1 className="text-3xl sm:text-4xl">{d.titre}</h1>
      <p className="text-sm text-ink-soft mt-2">Dernière mise à jour : {MAJ}</p>
      <d.Corps />
    </article>
  )
}

function CGU() {
  return (
    <>
      <Section titre="1. Objet">
        <p>PokeStars est un site édité par <V k="nom" /> (voir les <a className="underline" href="/legal/mentions">mentions légales</a>). Il permet de suivre une collection de cartes et produits Pokémon, d'en consulter les cotes, et de les acheter et vendre entre membres sur la marketplace.</p>
        <p>Ces conditions s'appliquent à toute utilisation du site. Créer un compte vaut acceptation de ces conditions et de la <a className="underline" href="/legal/confidentialite">politique de confidentialité</a>.</p>
      </Section>

      <Section titre="2. Rôle de PokeStars">
        <p>Sur la marketplace, la vente est conclue <strong>directement entre le vendeur et l'acheteur</strong>. PokeStars n'est ni le vendeur ni l'acheteur des articles : le site met les membres en relation, encaisse le paiement pour le compte du vendeur, fait vérifier l'article par son centre de vérification et ne verse l'argent au vendeur qu'une fois l'article reçu par l'acheteur.</p>
        <p>Les vendeurs sont des particuliers, sauf mention contraire sur leur profil. Entre particuliers, le droit de la consommation (notamment le droit de rétractation et la garantie légale de conformité) ne s'applique pas à la vente elle-même. Les protections offertes à l'acheteur sont celles décrites dans ces conditions.</p>
        <p>Les annonces sont classées par date de publication, sauf tri choisi par l'utilisateur (prix, pertinence). Aucun vendeur ne paie pour être mieux placé.</p>
      </Section>

      <Section titre="3. Compte">
        <p>Il faut avoir au moins 18 ans, ou l'accord de ses parents, pour créer un compte et acheter ou vendre. Un seul compte par personne. Tu es responsable de la confidentialité de ton mot de passe et de ce qui est fait avec ton compte.</p>
        <p>Tu peux supprimer ton compte à tout moment depuis « Mon compte », une fois tes commandes en cours terminées.</p>
      </Section>

      <Section titre="4. Vendre">
        <ul className="list-disc pl-5 flex flex-col gap-1.5">
          <li>Tu ne vends que des articles que tu possèdes, authentiques, décrits honnêtement (état, langue, défauts) et avec des photos de l'article réel.</li>
          <li>Sont interdits : contrefaçons et proxys, articles volés, annonces trompeuses, et tout paiement ou contact proposé hors de PokeStars pour contourner le site.</li>
          <li>Un nouveau vendeur est plafonné en montant par vente jusqu'à ses premières ventes finalisées.</li>
          <li>Une commande payée doit être <strong>confirmée sous 3 jours</strong>, puis l'article <strong>envoyé au centre de vérification sous 5 jours</strong>. Passé ces délais, la commande est annulée et l'acheteur remboursé automatiquement.</li>
          <li>Tu filmes l'emballage de l'article en une seule prise, jusqu'à l'étiquette de suivi, et tu envoies la vidéo sur la commande. Les frais d'envoi vers le centre : <V k="fraisEnvoiCentre" />.</li>
          <li>Tu reçois le prix affiché, sans commission. Le paiement t'est versé quand l'acheteur confirme la réception, ou 7 jours après l'expédition par le centre sans litige.</li>
          <li>Les revenus de tes ventes peuvent être imposables. Au-delà de 30 ventes ou 2 000 € par an, PokeStars est tenu de transmettre tes informations à l'administration fiscale (directive européenne DAC7).</li>
        </ul>
      </Section>

      <Section titre="5. Acheter">
        <ul className="list-disc pl-5 flex flex-col gap-1.5">
          <li>Le prix total est affiché avant la commande : prix de l'article, livraison choisie et frais de protection acheteur (0,70 € + 5 % du prix de l'article).</li>
          <li>Le paiement se fait par carte via notre prestataire Stripe, dans les 35 minutes suivant la commande. Il reste bloqué jusqu'à la fin de la transaction.</li>
          <li>Tu filmes l'ouverture du colis en une seule prise et tu envoies la vidéo sur la commande avant de confirmer la réception ou de signaler un problème.</li>
          <li>Tu peux annuler une commande tant que le vendeur ne l'a pas confirmée.</li>
        </ul>
      </Section>

      <Section titre="6. Centre de vérification">
        <p>Tout article expédié passe par le centre PokeStars : un expert contrôle son authenticité et sa conformité à l'annonce, sous caméra, puis l'expédie à l'acheteur. Un article refusé est renvoyé au vendeur et l'acheteur est remboursé intégralement. La vérification porte sur l'authenticité et l'état visible ; elle ne constitue pas une gradation officielle.</p>
        <p>En remise en main propre, l'article ne passe pas par le centre : acheteur et vendeur le vérifient ensemble sur place.</p>
      </Section>

      <Section titre="7. Problèmes et litiges">
        <p>Un article non reçu, abîmé ou différent de l'annonce se signale depuis la commande, avant de confirmer la réception. PokeStars examine les vidéos et les échanges, puis décide du remboursement de l'acheteur ou du versement au vendeur. Le paiement reste bloqué pendant l'examen.</p>
        <p>Tout membre peut signaler une annonce qui enfreint ces règles. PokeStars l'examine et peut la retirer, et suspendre le compte en cas de manquements répétés ou graves.</p>
        <p>En cas de désaccord persistant, un consommateur peut recourir gratuitement au médiateur de la consommation : <V k="mediateur" />, ou à la plateforme européenne de règlement en ligne des litiges.</p>
      </Section>

      <Section titre="8. Cotes et Bourse">
        <p>Les cotes affichées sont établies à partir de ventes conclues (sur PokeStars et ailleurs) et données à titre indicatif. Elles ne constituent ni une estimation officielle ni un conseil d'investissement : la valeur d'une collection peut baisser.</p>
      </Section>

      <Section titre="9. Responsabilité">
        <p>PokeStars met en œuvre les moyens raisonnables pour faire fonctionner le site et vérifier les articles, sans garantir une disponibilité permanente. Chaque membre est responsable de ses annonces, de ses messages et du respect de la loi.</p>
      </Section>

      <Section titre="10. Modification et droit applicable">
        <p>Ces conditions peuvent évoluer ; la version en vigueur est celle publiée sur cette page, et les membres sont prévenus des changements importants. Elles sont soumises au droit français.</p>
      </Section>
    </>
  )
}

function Confidentialite() {
  return (
    <>
      <Section titre="Responsable du traitement">
        <p><V k="nom" />, <V k="adresse" />. Contact pour toute question sur tes données : <V k="email" />.</p>
      </Section>

      <Section titre="Données collectées et pourquoi">
        <ul className="list-disc pl-5 flex flex-col gap-1.5">
          <li><strong>Compte</strong> (e-mail, pseudo, mot de passe chiffré) : te connecter et gérer ton compte. Base : exécution du contrat.</li>
          <li><strong>Collection et portefeuille</strong> : suivre tes cartes et leur valeur. Base : exécution du contrat.</li>
          <li><strong>Annonces, messages, avis, vidéos d'emballage et d'ouverture</strong> : faire fonctionner la marketplace et régler les litiges. Base : exécution du contrat et intérêt légitime (prévention de la fraude).</li>
          <li><strong>Adresse de livraison et téléphone</strong> : expédier l'article depuis le centre de vérification. Le vendeur ne la voit pas. Base : exécution du contrat.</li>
          <li><strong>Paiement</strong> : traité par Stripe ; PokeStars ne voit ni ne conserve ton numéro de carte. Pour les vendeurs, Stripe vérifie l'identité et les coordonnées bancaires. Base : exécution du contrat et obligation légale.</li>
          <li><strong>Déclarations fiscales des vendeurs</strong> (DAC7) au-delà des seuils légaux. Base : obligation légale.</li>
          <li><strong>Journaux techniques</strong> (adresse IP, date) : sécurité du site. Base : intérêt légitime.</li>
        </ul>
      </Section>

      <Section titre="Destinataires">
        <p>Tes données ne sont jamais vendues. Elles sont transmises uniquement à : l'autre membre d'une transaction (pseudo, messages, et pour le vendeur rien de ton adresse), Stripe (paiement), le transporteur (adresse de livraison), notre hébergeur, notre prestataire d'envoi d'e-mails, Google si tu choisis la connexion Google, et l'administration lorsque la loi l'exige.</p>
      </Section>

      <Section titre="Durée de conservation">
        <ul className="list-disc pl-5 flex flex-col gap-1.5">
          <li>Compte et collection : jusqu'à la suppression du compte.</li>
          <li>Vidéos de colis : 30 jours après la fin de la transaction, plus longtemps en cas de litige.</li>
          <li>Ventes et achats : 10 ans (obligations comptables), sans lien avec ton identité une fois le compte supprimé.</li>
          <li>Liens de changement de mot de passe : une heure.</li>
        </ul>
      </Section>

      <Section titre="Cookies">
        <p>PokeStars n'utilise que ce qui est nécessaire au fonctionnement du site : un cookie et un enregistrement dans ton navigateur pour garder ta session ouverte. Aucun cookie publicitaire ni de mesure d'audience. La connexion avec Google charge un script de Google sur la page de connexion uniquement.</p>
      </Section>

      <Section titre="Tes droits">
        <p>Tu peux accéder à tes données, les corriger, les supprimer, t'opposer à un traitement ou en demander la portabilité. Depuis « Mon compte », tu peux <strong>télécharger toutes tes données</strong> et <strong>supprimer ton compte</strong>. Pour le reste, écris à <V k="email" />.</p>
        <p>Tu peux aussi adresser une réclamation à la CNIL (cnil.fr).</p>
      </Section>
    </>
  )
}

function Mentions() {
  return (
    <>
      <Section titre="Éditeur">
        <p><V k="nom" />, <V k="forme" /><br />Siège : <V k="adresse" /><br />SIRET : <V k="siret" />. RCS : <V k="rcs" /><br />TVA : <V k="tva" /><br />Contact : <V k="email" /></p>
        <p>Directeur de la publication : <V k="directeur" /></p>
      </Section>
      <Section titre="Hébergement">
        <p><V k="hebergeur" /></p>
      </Section>
      <Section titre="Propriété intellectuelle">
        <p>Pokémon, les noms et images des Pokémon et des cartes appartiennent à Nintendo, Creatures Inc., GAME FREAK inc. et The Pokémon Company. PokeStars est un site indépendant, ni affilié ni approuvé par ces sociétés. Les images de cartes servent uniquement à identifier les articles.</p>
        <p>Le reste du site (textes, logo, code, cotes calculées) appartient à son éditeur. Les photos et textes des annonces restent la propriété de leurs auteurs, qui autorisent PokeStars à les afficher sur le site.</p>
      </Section>
      <Section titre="Signaler un contenu">
        <p>Un contenu illicite se signale avec le bouton « Signaler l'annonce » de chaque annonce, ou à <V k="email" />.</p>
      </Section>
    </>
  )
}
