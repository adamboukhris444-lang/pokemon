// ── Règles de sécurité des échanges ──────────────────────────────────────────
// Aucun colis ne va directement du vendeur à l'acheteur : il passe par le
// centre de vérification PokeStars. Un expert l'ouvre, contrôle l'authenticité
// et l'état de l'article, puis le réexpédie, le tout sous caméra. Le vendeur
// filme son emballage, l'acheteur filme l'ouverture : chaque maillon est filmé.

export const DUREE_CONSERVATION = '30 jours'
export const DELAI_SIGNALEMENT = '48 h'

// Engagement court, affiché à côté de la case à cocher.
export const ENGAGEMENTS = {
  publier: 'J\'enverrai chaque article vendu au centre de vérification PokeStars, en filmant l\'emballage en une seule prise.',
  confirmer: 'J\'envoie cet article au centre de vérification PokeStars, je filme son emballage jusqu\'à l\'étiquette de suivi et j\'envoie la vidéo sur PokeStars.',
  acheter: 'Je filmerai l\'ouverture du colis en une seule prise, du colis fermé jusqu\'à l\'article, et j\'enverrai la vidéo sur PokeStars avant de confirmer la réception.',
}

const CIRCUIT = [
  ['Le vendeur', 'Emballe l\'article sous caméra et l\'envoie au centre PokeStars, jamais directement à l\'acheteur.'],
  ['Le centre PokeStars', 'Un expert ouvre le colis, contrôle l\'authenticité et l\'état de l\'article, puis le remballe. Tout est filmé.'],
  ['L\'acheteur', 'Reçoit un article vérifié, avec le numéro de suivi dans la messagerie, et filme l\'ouverture.'],
]

const VENDEUR = [
  ['Envoie au centre PokeStars', 'L\'adresse apparaît sur la commande, dans ton espace vendeur. N\'envoie jamais l\'article directement à l\'acheteur.'],
  ['Filme tout l\'emballage, sans couper', 'Une seule prise : l\'article recto et verso (état, coins, numéro), sa mise en sleeve et toploader, puis le colis qu\'on ferme.'],
  ['Termine sur l\'étiquette', 'Le numéro de suivi doit être lisible à l\'image. Saisis-le ensuite sur la commande.'],
  ['Envoie la vidéo sur la commande', 'Obligatoire : le bouton « Colis envoyé » ne s\'active qu\'une fois la vidéo envoyée.'],
]
const ACHETEUR = [
  ['Suis le colis', 'Chaque étape s\'affiche sur ta commande : envoi au centre, vérification, expédition.'],
  ['Démarre la vidéo colis fermé', 'L\'étiquette et le numéro de suivi visibles, le colis intact sous tous ses côtés.'],
  ['Ouvre sans couper', 'Une seule prise, jusqu\'à l\'article sorti de sa protection et montré recto et verso.'],
  ['Envoie la vidéo, puis confirme', 'Obligatoire : sans la vidéo de l\'ouverture, impossible de confirmer la réception ou de signaler un problème.'],
]

function Etapes({ titre, sousTitre, etapes }) {
  return (
    <section className="panel p-6 sm:p-8">
      <h2 className="text-3xl">{titre}</h2>
      <p className="text-ink-soft mt-1">{sousTitre}</p>
      <ol className="mt-6 flex flex-col gap-5">
        {etapes.map(([t, d], i) => (
          <li key={t} className="flex gap-4">
            <span className="shrink-0 w-9 h-9 rounded-full bg-poke-yellow text-[#1a1028] font-display font-extrabold grid place-items-center tabular">{i + 1}</span>
            <div>
              <p className="font-bold">{t}</p>
              <p className="text-ink-soft text-sm mt-0.5">{d}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

export default function SecuritePage() {
  return (
    <div className="max-w-5xl mx-auto py-8 pb-16 page-in">
      <h1 className="text-4xl sm:text-5xl">Règles de sécurité</h1>
      <p className="text-ink-soft mt-3 max-w-2xl text-lg">
        Chaque article vendu passe par le centre de vérification PokeStars avant d'arriver chez l'acheteur.
        Un expert contrôle son authenticité et son état, et chaque étape est filmée, du colis du vendeur jusqu'à l'ouverture chez l'acheteur.
      </p>

      <section className="panel p-6 sm:p-8 mt-8">
        <h2 className="text-3xl">Le trajet d'un article</h2>
        <ol className="grid md:grid-cols-3 gap-5 mt-6">
          {CIRCUIT.map(([t, d], i) => (
            <li key={t} className="rounded-2xl bg-screen p-5">
              <span className="font-display font-extrabold text-poke-yellow text-2xl tabular">{i + 1}</span>
              <p className="font-bold mt-1">{t}</p>
              <p className="text-ink-soft text-sm mt-1">{d}</p>
            </li>
          ))}
        </ol>
      </section>

      <div className="grid md:grid-cols-2 gap-5 mt-5">
        <Etapes titre="Tu vends" sousTitre="Avant de fermer le colis, lance la vidéo." etapes={VENDEUR} />
        <Etapes titre="Tu achètes" sousTitre="Avant d'ouvrir le colis, lance la vidéo." etapes={ACHETEUR} />
      </div>

      <section className="panel p-6 sm:p-8 mt-5">
        <h2 className="text-3xl">Vérification et litiges</h2>
        <ul className="mt-4 flex flex-col gap-3 text-ink-soft">
          <li><strong className="text-ink">Article refusé par l'expert</strong> (contrefaçon, état non conforme à l'annonce) : la vente est annulée, l'acheteur est remboursé et l'article est renvoyé au vendeur.</li>
          <li><strong className="text-ink">Les vidéos font foi.</strong> Celles du centre montrent l'article à son arrivée et à son départ ; une réclamation sans vidéo d'ouverture, ou avec une vidéo coupée, ne peut pas être examinée.</li>
          <li><strong className="text-ink">Reste sur PokeStars</strong> pour discuter et commander : un échange conclu ailleurs n'est ni vérifié ni couvert.</li>
          <li><strong className="text-ink">Remise en main propre :</strong> l'article ne passe pas par le centre. Vérifiez-le ensemble sur place, avant de vous séparer.</li>
        </ul>
      </section>
    </div>
  )
}

// Case d'engagement à cocher avant d'agir (publier, commander, confirmer).
export function EngagementVideo({ action, checked, onChange, id = `engagement-${action}` }) {
  return (
    <label htmlFor={id} className={`flex gap-3 items-start text-sm rounded-xl border-2 px-3 py-2.5 cursor-pointer transition-colors ${checked ? 'border-ink bg-screen' : 'border-line hover:border-ink-soft'}`}>
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 w-4 h-4 accent-ink shrink-0" required />
      <span>
        <span className="block font-semibold">{ENGAGEMENTS[action]}</span>
        <a href="/securite" target="_blank" rel="noreferrer" className="text-xs text-ink-soft underline hover:text-ink">Lire les règles de sécurité</a>
      </span>
    </label>
  )
}
