import { useEffect, useRef, useState } from 'react'
import { api, euro, Variation, Empty, confettis } from './ui.jsx'
import { ArticleImage } from './market.jsx'

// Relevé des ventes conclues eBay.
//
// Le serveur ne peut pas lire la page eBay des ventes conclues (connexion
// requise, requêtes automatiques bloquées). Le membre installe donc un favori
// « bouton » : cliqué sur cette page, il lit les ventes affichées dans SON
// navigateur et les transmet à PokeStars, qui trie et calcule la médiane.
//
// Pour savoir de quelle carte il s'agit, la fiche mémorise la recherche eBay
// au moment où l'on clique sur son lien « eBay, ventes conclues ».

const CLE = 'releves-ebay'

export function memoriserRecherche(lienEbay, carte) {
  try {
    const q = new URL(lienEbay).searchParams.get('_nkw')
    if (!q) return
    const memo = JSON.parse(localStorage.getItem(CLE) || '{}')
    memo[q] = { ...carte, type: carte.type || 'carte', at: Date.now() }
    // Les 50 dernières suffisent.
    const garde = Object.entries(memo).sort((a, b) => b[1].at - a[1].at).slice(0, 50)
    localStorage.setItem(CLE, JSON.stringify(Object.fromEntries(garde)))
  } catch {}
}

// Cardmarket : la page produit ne dit pas de quelle carte PokeStars il s'agit.
// On retient la dernière carte dont on a ouvert le lien Cardmarket (2 h).
const CLE_CM = 'releve-cardmarket'
export function memoriserCardmarket(carte) {
  try { localStorage.setItem(CLE_CM, JSON.stringify({ type: 'carte', ...carte, at: Date.now() })) } catch {}
}
function carteCardmarket() {
  try {
    const c = JSON.parse(localStorage.getItem(CLE_CM) || 'null')
    return c && Date.now() - c.at < 2 * 3600 * 1000 ? c : null
  } catch { return null }
}

function carteDeRecherche(q) {
  try { return JSON.parse(localStorage.getItem(CLE) || '{}')[q] || null } catch { return null }
}

// Code exécuté sur la page eBay. Autonome : aucune variable extérieure hormis
// l'adresse du site, injectée à la génération.
function script() {
  var O = '__ORIGINE__'
  if (/(^|\.)cardmarket\.com$/.test(location.hostname)) {
    // Offres en français seulement : language=2 (code Cardmarket du français).
    var u = new URL(location.href)
    // Liste des cartes d'une extension (pas une page produit) : prix « à partir
    // de » de chaque carte, en français Near Mint (minCondition=2).
    var liensCartes = document.querySelectorAll('a[href*="/Products/Singles/"]')
    if (!document.querySelector('.article-row') && liensCartes.length >= 3) {
      if (u.searchParams.get('language') !== '2' || u.searchParams.get('minCondition') !== '2') {
        u.searchParams.set('language', '2')
        u.searchParams.set('minCondition', '2')
        alert('La liste va se recharger avec les cartes en français Near Mint uniquement. Clique de nouveau sur le favori ensuite.')
        location.href = u.toString()
        return
      }
      var PRIX = /\d{1,3}(?:[. \u00a0\u202f]\d{3})*,\d{2}[ \u00a0\u202f]*€/g
      var cle = function (href) { var mm = (href || '').match(/\/Products\/Singles\/([^/?#]+)\/([^/?#]+)/); return mm ? mm[1] + '/' + mm[2] : null }
      var vus = {}
      var items = []
      for (var a = 0; a < liensCartes.length; a++) {
        var c = cle(liensCartes[a].getAttribute('href'))
        if (!c || vus[c]) continue
        // On remonte jusqu'à la ligne de la carte : le plus petit bloc qui
        // contient un prix et aucune autre carte.
        var el = liensCartes[a]
        var prixLigne = null
        for (var n = 0; n < 8 && el.parentElement && !prixLigne; n++) {
          el = el.parentElement
          var dedans = el.querySelectorAll('a[href*="/Products/Singles/"]')
          var autre = false
          for (var b = 0; b < dedans.length && !autre; b++) if (cle(dedans[b].getAttribute('href')) !== c) autre = true
          if (autre) break
          var trouves = el.innerText.match(PRIX)
          if (trouves) prixLigne = trouves
        }
        if (!prixLigne) continue
        // Le prix « à partir de » est le plus bas de la ligne.
        var bas = prixLigne.map(function (p) { return { t: p, v: parseFloat(p.replace(/[^\d,]/g, '').replace(',', '.')) } })
          .sort(function (x, y) { return x.v - y.v })[0]
        vus[c] = true
        // Nom : le plus long texte des liens vers cette carte (le premier lien
        // est souvent l'image).
        var nom = ''
        for (var d = 0; d < liensCartes.length; d++) {
          var td = (liensCartes[d].innerText || '').trim()
          if (cle(liensCartes[d].getAttribute('href')) === c && td.length > nom.length) nom = td
        }
        items.push({ chemin: c, nom: nom.slice(0, 80), prix: bas.t })
      }
      if (!items.length) { alert('Aucune carte avec un prix trouvée sur cette liste Cardmarket.'); return }
      var dl = encodeURIComponent(JSON.stringify({ source: 'cardmarket-liste', url: location.href, titre: document.title, items: items.slice(0, 200) }))
      window.open(O + '/releve-ebay?d=' + dl, '_blank')
      return
    }
    if (u.searchParams.get('language') !== '2') {
      u.searchParams.set('language', '2')
      alert('La page va se recharger avec les offres en français uniquement. Clique de nouveau sur le favori ensuite.')
      location.href = u.toString()
      return
    }
    var LANGUES = /Français|Anglais|Allemand|Espagnol|Italien|Japonais|Portugais|Coréen|Chinois|Russe|English|French|German|Spanish|Italian|Japanese/
    var lignes = document.querySelectorAll('.article-row')
    var offres = []
    for (var j = 0; j < lignes.length; j++) {
      var l = lignes[j]
      var prix = (l.innerText.match(/\d{1,3}(?:[.\s\u00a0]\d{3})*,\d{2}\s*€/) || [null])[0]
      if (!prix) continue
      var etatEl = l.querySelector('.article-condition, [class*="condition"]')
      var langue = ''
      var titres = l.querySelectorAll('[data-bs-original-title], [data-original-title], [aria-label], [title]')
      for (var k = 0; k < titres.length && !langue; k++) {
        var t = titres[k].getAttribute('data-bs-original-title') || titres[k].getAttribute('data-original-title') || titres[k].getAttribute('aria-label') || titres[k].getAttribute('title') || ''
        var m = t.match(LANGUES)
        if (m) langue = m[0]
      }
      // Première édition (cartes Wizards : Set de Base, Jungle…) : icône dont le
      // titre le dit, dans la ligne de l'offre.
      var ed1 = false
      for (var q = 0; q < titres.length && !ed1; q++) {
        var tt = titres[q].getAttribute('data-bs-original-title') || titres[q].getAttribute('data-original-title') || titres[q].getAttribute('aria-label') || titres[q].getAttribute('title') || ''
        if (/premi[eè]re [ée]dition|first edition|1st edition|1re [ée]dition/i.test(tt)) ed1 = true
      }
      offres.push({ prix: prix, etat: etatEl ? etatEl.innerText.trim() : '', langue: langue, ed1: ed1 })
    }
    if (!offres.length) { alert('Aucune offre trouvée sur cette page. Ouvre la page d\'une carte précise sur Cardmarket (pas une liste de résultats).'); return }
    var h1 = document.querySelector('h1')
    var dc = encodeURIComponent(JSON.stringify({ source: 'cardmarket', url: location.href, titre: h1 ? h1.innerText.trim() : document.title, offres: offres.slice(0, 120) }))
    window.open(O + '/releve-ebay?d=' + dc, '_blank')
    return
  }
  if (!/(^|\.)ebay\.[a-z.]+$/.test(location.hostname)) {
    alert('Ce bouton s\'utilise sur une page eBay (ventes conclues) ou sur une page produit Cardmarket. Ouvre une carte sur PokeStars et clique sur l\'un de ses liens.')
    return
  }
  var url = new URL(location.href)
  if (url.searchParams.get('LH_Sold') !== '1' && !confirm('Cette page ne montre pas les ventes conclues. Relever quand même les prix affichés ?')) return
  var liste = document.querySelector('.srp-results')
  var ventes = []
  if (liste) {
    for (var i = 0; i < liste.children.length; i++) {
      var li = liste.children[i]
      // Seul le séparateur « moins de mots » clôt les vrais résultats ; les
      // encarts publicitaires (« Spécialement pour vous ») sont simplement sautés.
      if (/srp-river-answer/.test(li.className)) {
        if (/moins de mots|fewer words/i.test(li.textContent)) break
        continue
      }
      var t = li.querySelector('.s-card__title, .s-item__title')
      var p = li.querySelector('.s-card__price, .s-item__price')
      if (!t || !p) continue
      // Prix barré : offre acceptée, eBay montre le prix demandé et non le prix
      // payé (plus bas, inconnu). Vente ignorée.
      if (/strikethrough/.test(p.className) || p.querySelector('.strikethrough')) continue
      var date = (li.innerText.match(/Vendu le [^\n]+/) || [null])[0]
      ventes.push({ titre: t.innerText.split('\n')[0].trim(), prix: p.innerText.trim(), date: date })
    }
  }
  if (!ventes.length) { alert('Aucune vente trouvée sur cette page eBay.'); return }
  var d = encodeURIComponent(JSON.stringify({ q: url.searchParams.get('_nkw') || '', ventes: ventes.slice(0, 200) }))
  window.open(O + '/releve-ebay?d=' + d, '_blank')
}

// Encodé en entier : dans une adresse « javascript: », un # ou un % non encodé
// serait interprété par le navigateur et couperait le script.
export function codeBouton(origine = window.location.origin) {
  return 'javascript:' + encodeURIComponent('(' + script.toString().replace('__ORIGINE__', origine) + ')()')
}

// Lien à glisser dans la barre de favoris. React refuse les href en
// « javascript: » : on le pose directement sur l'élément.
export function InstallationBouton() {
  const lien = useRef(null)
  const [copie, setCopie] = useState(false)
  useEffect(() => { lien.current?.setAttribute('href', codeBouton()) }, [])
  return (
    <div className="flex flex-col gap-4">
      <ol className="list-decimal pl-5 space-y-2 text-sm">
        <li>Affiche la barre de favoris de ton navigateur (Ctrl+Maj+B).</li>
        <li>Glisse ce bouton dans la barre de favoris :</li>
      </ol>
      <div className="flex justify-center py-2">
        <a ref={lien} onClick={(e) => e.preventDefault()} draggable
          className="btn btn-primary cursor-grab active:cursor-grabbing select-none">
          Relever sur PokeStars
        </a>
      </div>
      <ol start={3} className="list-decimal pl-5 space-y-2 text-sm">
        <li>Sur la fiche d'une carte, clique sur « eBay, ventes conclues ».</li>
        <li>Sur la page eBay, clique sur le favori « Relever sur PokeStars ». Les ventes affichées sont envoyées au site, qui ne garde que les cartes françaises non gradées et calcule la médiane.</li>
        <li>Prix français de toute une extension : sur Cardmarket, ouvre la liste des cartes de l'extension et clique sur le favori. Il filtre la liste en français Near Mint, puis relève le prix « à partir de » de chaque carte de la page. Recommence sur chaque page de la liste.</li>
      </ol>
      <p className="text-xs text-ink-soft">
        Le glisser-déposer ne marche pas ? Crée un favori à la main et colle ce code comme adresse.
      </p>
      <button className="btn btn-sm self-start" onClick={async () => {
        try { await navigator.clipboard.writeText(codeBouton()); setCopie(true) } catch {}
      }}>{copie ? 'Code copié' : 'Copier le code du favori'}</button>
    </div>
  )
}

function lireCharge() {
  try {
    const d = new URLSearchParams(window.location.search).get('d')
    return d ? JSON.parse(d) : null
  } catch { return null }
}

// Page ouverte par le bouton : envoie les ventes au serveur et montre le résultat.
export function ReleveEbayPage({ token, onLogin, onOuvrirCarte }) {
  const [charge] = useState(lireCharge)
  if (charge?.source === 'cardmarket-liste') return <ReleveCardmarketListe charge={charge} token={token} onLogin={onLogin} />
  if (charge?.source === 'cardmarket') return <ReleveCardmarket charge={charge} token={token} onLogin={onLogin} onOuvrirCarte={onOuvrirCarte} />
  return <ReleveEbayContenu charge={charge} token={token} onLogin={onLogin} onOuvrirCarte={onOuvrirCarte} />
}

// Relevé d'une liste Cardmarket (cartes d'une extension, en français Near
// Mint) : aperçu des cartes reconnues et de leur prix, puis enregistrement.
function ReleveCardmarketListe({ charge, token, onLogin }) {
  const [apercu, setApercu] = useState(null)
  const [etat, setEtat] = useState({ statut: 'attente' })
  useEffect(() => {
    if (!token) return
    api('/api/cartes/releve-cardmarket-liste', { token, method: 'POST', body: { url: charge.url, items: charge.items, apercu: true } })
      .then(setApercu).catch((e) => setEtat({ statut: 'erreur', message: e.message }))
  }, [charge, token])
  if (!token) {
    return <Empty title="Connecte-toi pour enregistrer ce relevé" action={<button onClick={onLogin} className="btn btn-primary">Se connecter</button>}>{charge.items.length} cartes reçues. Après connexion, relance le favori depuis Cardmarket.</Empty>
  }
  const reconnues = apercu ? apercu.lignes.filter((l) => l.carteId && l.prix) : []
  const autres = apercu ? apercu.lignes.length - reconnues.length : 0
  const envoyer = () => {
    setEtat({ statut: 'envoi' })
    api('/api/cartes/releve-cardmarket-liste', { token, method: 'POST', body: { url: charge.url, items: charge.items } })
      .then((r) => { setEtat({ statut: 'ok', ...r }); confettis(window.innerWidth / 2, window.innerHeight / 3) })
      .catch((e) => setEtat({ statut: 'erreur', message: e.message }))
  }
  return (
    <div className="max-w-3xl mx-auto py-12">
      <div className="panel p-6 sm:p-8 rise">
        <p className="text-sm text-ink-soft">Liste Cardmarket, prix « à partir de » en français{apercu?.nm ? ' Near Mint' : ''}</p>
        <h1 className="text-3xl leading-tight mt-1">{charge.titre}</h1>
        {!apercu && etat.statut !== 'erreur' && <p className="text-ink-soft mt-4">Recherche des cartes…</p>}
        {apercu && !apercu.nm && <p className="text-down font-semibold mt-3">La liste n'est pas filtrée en Near Mint : les prix peuvent venir de cartes abîmées.</p>}
        {etat.statut === 'erreur' && <p className="text-down font-semibold mt-3">{etat.message}</p>}
        {etat.statut === 'ok' ? (
          <>
            <p className="font-display font-extrabold text-5xl leading-none pop mt-4">{etat.enregistres}</p>
            <p className="text-sm text-ink-soft mt-2">cartes ont maintenant leur prix français Cardmarket sur PokeStars. Passe à la page suivante de la liste et clique de nouveau sur le favori.</p>
            <button onClick={() => window.close()} className="btn mt-6">Fermer cet onglet</button>
          </>
        ) : apercu && (
          <>
            <p className="text-ink-soft mt-3">
              {reconnues.length} carte{reconnues.length > 1 ? 's' : ''} reconnue{reconnues.length > 1 ? 's' : ''}
              {autres > 0 && <>, {autres} ligne{autres > 1 ? 's' : ''} sans carte PokeStars correspondante (ignorée{autres > 1 ? 's' : ''})</>}.
              Vérifie les prix avant d'enregistrer.
            </p>
            <div className="overflow-x-auto mt-4">
              <table className="w-full text-sm tabular">
                <thead><tr className="text-left text-ink-soft"><th className="py-2">Carte</th><th className="num">Prix actuel</th><th className="num">Cardmarket FR</th></tr></thead>
                <tbody>
                  {reconnues.map((l) => (
                    <tr key={l.carteId} className="border-t border-white/10">
                      <td className="py-2"><span className="font-semibold">{l.carte?.nom || l.nom}</span> <span className="text-ink-soft">n° {l.carte?.numero || ''}</span></td>
                      <td className="num text-ink-soft">{l.actuel ? euro(l.actuel) : '—'}</td>
                      <td className="num font-semibold">{euro(l.prix)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap gap-3 mt-6">
              <button onClick={envoyer} disabled={!reconnues.length || etat.statut === 'envoi'} className="btn btn-primary">
                {etat.statut === 'envoi' ? 'Enregistrement…' : `Enregistrer ${reconnues.length} prix`}
              </button>
              <button onClick={() => window.close()} className="btn">Annuler</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

// Relevé Cardmarket : on montre la page lue et la carte visée avant d'enregistrer,
// car rien sur Cardmarket ne relie la page à une carte PokeStars.
function ReleveCardmarket({ charge, token, onLogin, onOuvrirCarte }) {
  const carte = carteCardmarket()
  const [etat, setEtat] = useState({ statut: 'attente' })
  const envoyer = () => {
    setEtat({ statut: 'envoi' })
    const produit = carte.type === 'produit'
    api(produit ? '/api/catalogue/releve-cardmarket' : `/api/cartes/${encodeURIComponent(carte.id)}/releve-cardmarket`,
      { token, method: 'POST', body: { nom: carte.name, url: charge.url, offres: charge.offres } })
      .then((r) => { setEtat({ statut: 'ok', ...r }); confettis(window.innerWidth / 2, window.innerHeight / 3) })
      .catch((e) => setEtat({ statut: 'erreur', message: e.message }))
  }
  if (!carte) {
    return (
      <Empty title="Quelle carte ?">
        Ouvre d'abord la carte sur PokeStars et clique sur son lien « Cardmarket, offres en français », puis relance le favori depuis la page Cardmarket.
        Page reçue : « {charge.titre} ».
      </Empty>
    )
  }
  if (!token) {
    return <Empty title="Connecte-toi pour enregistrer ce relevé" action={<button onClick={onLogin} className="btn btn-primary">Se connecter</button>}>{charge.offres.length} offres reçues.</Empty>
  }
  return (
    <div className="max-w-xl mx-auto py-12">
      <div className="panel p-6 sm:p-8 rise">
        <div className="flex items-center gap-4 mb-6">
          <ArticleImage src={carte.image} alt={carte.name} categorie={carte.type === 'produit' ? 'ETB' : 'Carte'} className="w-16 rounded-lg bg-screen" />
          <div>
            <p className="text-sm text-ink-soft">{carte.type === 'produit' ? 'Produit scellé' : `${carte.setName}, n° ${carte.number}`}</p>
            <h1 className="text-3xl leading-tight">{carte.name}</h1>
          </div>
        </div>
        {etat.statut === 'ok' ? (
          <>
            <p className="text-sm text-ink-soft">Offres Cardmarket en français</p>
            <p className="font-display font-extrabold text-5xl leading-none pop mt-1">{euro(etat.releve.prix)}</p>
            <p className="text-sm text-ink-soft mt-4">
              Médiane des {etat.releve.nb} offres les moins chères{carte.type === 'produit' ? '' : ' en bon état'}, sur {etat.releve.lues} offres en français lues.
              {etat.prix && <> Prix retenu pour la carte : <strong className="text-ink tabular">{euro(etat.prix.prix)}</strong>.</>}
              {etat.releve.parEdition && <> Édition 1 : <strong className="text-ink tabular">{etat.releve.parEdition.ed1 ? euro(etat.releve.parEdition.ed1) : '—'}</strong>, Édition 2 : <strong className="text-ink tabular">{etat.releve.parEdition.ed2 ? euro(etat.releve.parEdition.ed2) : '—'}</strong>.</>}
            </p>
            <div className="flex flex-wrap gap-3 mt-6">
              {carte.type === 'produit' && <p className="w-full text-sm text-ink-soft">C'est maintenant le prix français du produit sur PokeStars.</p>}
              {carte.type !== 'produit' && <button onClick={() => onOuvrirCarte(carte)} className="btn btn-primary">Voir la fiche de la carte</button>}
              <button onClick={() => window.close()} className="btn">Fermer cet onglet</button>
            </div>
          </>
        ) : (
          <>
            <p className="text-ink-soft">
              {charge.offres.length} offre{charge.offres.length > 1 ? 's' : ''} lue{charge.offres.length > 1 ? 's' : ''} sur la page Cardmarket
              {' '}« <strong className="text-ink">{charge.titre}</strong> ».
            </p>
            <p className="text-sm text-ink-soft mt-2">Vérifie que c'est bien {carte.type === 'produit' ? 'ce produit' : 'cette carte'} avant d'enregistrer le prix.</p>
            {etat.statut === 'erreur' && <p className="text-down font-semibold mt-3">{etat.message}</p>}
            <div className="flex flex-wrap gap-3 mt-6">
              <button onClick={envoyer} disabled={etat.statut === 'envoi'} className="btn btn-primary">{etat.statut === 'envoi' ? 'Enregistrement…' : 'Enregistrer ce prix'}</button>
              <button onClick={() => window.close()} className="btn">Ce n'est pas la bonne carte</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function ReleveEbayContenu({ charge, token, onLogin, onOuvrirCarte }) {
  const carte = charge ? carteDeRecherche(charge.q) : null
  const [etat, setEtat] = useState({ statut: 'attente' })
  const envoye = useRef(false)

  useEffect(() => {
    if (!charge || !carte || !token || envoye.current) return
    envoye.current = true
    setEtat({ statut: 'envoi' })
    // Produit scellé : relevé par nom de produit ; carte : par identifiant TCGdex.
    // Catégorie entière : les ventes sont réparties entre tous ses produits.
    const requete = carte.type === 'cartes'
      ? api('/api/cartes/releve-ebay-lot', { token, method: 'POST', body: { ids: carte.ids, ventes: charge.ventes } })
      : carte.type === 'categorie'
      ? api('/api/catalogue/releve-ebay-lot', { token, method: 'POST', body: { noms: carte.noms, ventes: charge.ventes } })
      : carte.type === 'produit'
      ? api('/api/catalogue/releve-ebay', { token, method: 'POST', body: { nom: carte.name, ventes: charge.ventes } })
      : api(`/api/cartes/${encodeURIComponent(carte.id)}/releve-ebay`, { token, method: 'POST', body: { ventes: charge.ventes, gradation: carte.gradation || undefined } })
    requete
      .then((r) => { setEtat({ statut: 'ok', ...r }); confettis(window.innerWidth / 2, window.innerHeight / 3) })
      .catch((e) => setEtat({ statut: 'erreur', message: e.message }))
  }, [charge, carte, token])

  if (!charge) {
    return <Empty title="Aucune donnée reçue">Cette page s'ouvre toute seule quand tu cliques sur le bouton « Relever sur PokeStars » depuis eBay.</Empty>
  }
  if (!carte) {
    return (
      <Empty title="Carte introuvable pour cette recherche eBay">
        Ouvre d'abord la carte sur PokeStars et clique sur son lien « eBay, ventes conclues », puis relance le bouton depuis la page eBay qui s'ouvre.
        Recherche reçue : « {charge.q || 'vide'} ».
      </Empty>
    )
  }
  if (!token) {
    return (
      <Empty title="Connecte-toi pour enregistrer ce relevé" action={<button onClick={onLogin} className="btn btn-primary">Se connecter</button>}>
        {charge.ventes.length} ventes reçues pour {carte.name}. Après connexion, relance le bouton depuis eBay.
      </Empty>
    )
  }

  const r = etat.releve
  return (
    <div className="max-w-xl mx-auto py-12">
      <div className="panel p-6 sm:p-8 rise">
        <div className="flex items-center gap-4 mb-6">
          <ArticleImage src={carte.image} alt={carte.name} categorie="Carte" className="w-16 rounded-lg bg-screen" />
          <div>
            <p className="text-sm text-ink-soft">{carte.type === 'categorie' || carte.type === 'cartes' ? 'Relevé groupé' : carte.type === 'produit' ? 'Produit scellé' : `${carte.setName}, n° ${carte.number}`}</p>
            <h1 className="text-3xl leading-tight">{carte.type === 'categorie' ? `Tous les ${carte.name}` : carte.type === 'cartes' ? `Cartes ${carte.name}` : carte.name}{carte.gradation ? ` — ${carte.gradation}` : ''}</h1>
          </div>
        </div>

        {etat.statut !== 'ok' && etat.statut !== 'erreur' && <div className="skeleton h-28" />}

        {etat.statut === 'erreur' && <p className="text-down font-semibold">{etat.message}</p>}

        {etat.statut === 'ok' && etat.lot && (
          <>
            <p className="text-ink-soft">
              {etat.attribuees} vente{etat.attribuees > 1 ? 's' : ''} sur {etat.lues} attribuée{etat.attribuees > 1 ? 's' : ''} {carte.type === 'cartes' ? 'à une carte précise, grâce à son numéro' : 'à un produit du catalogue'}.
              Les autres concernaient d'autres langues, des cartes gradées, des lots{carte.type === 'cartes' ? ' ou des titres sans numéro complet' : ' ou des produits hors catalogue'}.
            </p>
            <ul className="mt-4 divide-y divide-line">
              {etat.produits.map((p, i) => (
                <li key={p.nom} className="rise flex items-center justify-between gap-3 py-2.5" style={{ '--i': Math.min(i, 20) }}>
                  <span className="font-semibold truncate">{p.nom.replace(/^[^—]+— /, '')}</span>
                  {p.insuffisant
                    ? <span className="text-xs text-ink-soft whitespace-nowrap">{p.nb} vente{p.nb > 1 ? 's' : ''}, pas assez</span>
                    : <span className="text-right whitespace-nowrap"><strong className="font-display tabular">{euro(p.mediane)}</strong> <span className="text-xs text-ink-soft">sur {p.nb}</span></span>}
                </li>
              ))}
            </ul>
            {etat.produits.length === 0 && <p className="text-ink-soft mt-3">Aucune vente n'a pu être rattachée à un produit : vérifie que la page eBay montre bien des ventes conclues de cette catégorie.</p>}
            <div className="flex flex-wrap gap-3 mt-6">
              <a href={carte.type === 'cartes' ? (carte.retour || '/') : '/catalogue'} className="btn btn-primary">{carte.type === 'cartes' ? 'Retour aux cartes' : 'Retour au catalogue'}</a>
              <button onClick={() => window.close()} className="btn">Fermer cet onglet</button>
            </div>
          </>
        )}

        {etat.statut === 'ok' && !etat.lot && (
          <>
            <p className="text-sm text-ink-soft">Médiane des ventes eBay conclues, version française{carte.gradation ? ` gradée ${carte.gradation}` : ''}</p>
            <div className="flex items-end gap-4 mt-1">
              <p className="font-display font-extrabold text-5xl leading-none pop">{euro(r.mediane)}</p>
              {r.variation !== null && (
                <div className="pb-1"><Variation value={r.variation} /><p className="text-xs text-ink-soft">depuis le relevé précédent</p></div>
              )}
            </div>
            <p className="text-sm text-ink-soft mt-4">
              Prix : médiane des {r.nb} dernière{r.nb > 1 ? 's' : ''} vente{r.nb > 1 ? 's' : ''}, de {euro(r.min)} à {euro(r.max)}.
              {' '}{r.total} vente{r.total > 1 ? 's' : ''} française{r.total > 1 ? 's' : ''} relevée{r.total > 1 ? 's' : ''} au total pour cet article ; sur cette page, {carte.gradation ? `les autres langues, les autres notes ou sociétés, les cartes brutes` : 'les autres langues, gradées'}, lots, accessoires et mauvais numéros sont écartés.
            </p>
            <div className="flex flex-wrap gap-3 mt-6">
              {carte.type === 'produit'
                ? <a href="/catalogue" className="btn btn-primary">Retour au catalogue</a>
                : <button onClick={() => onOuvrirCarte(carte)} className="btn btn-primary">Voir la fiche de la carte</button>}
              <button onClick={() => window.close()} className="btn">Fermer cet onglet</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
