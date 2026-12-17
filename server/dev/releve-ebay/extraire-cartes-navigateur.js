// Script à exécuter (javascript_tool) sur une page eBay.fr déjà ouverte et
// connectée (les ventes conclues demandent une connexion). Il lit les ventes
// conclues de cartes à l'unité (catégorie 183454), en français, non gradées,
// vendeurs situés en France, pour une ou plusieurs recherches, puis les envoie
// au récepteur local (recepteur.cjs, port 3999) : la page part sur 127.0.0.1.
// Avant de l'exécuter, définir les recherches, par exemple pour Règne Delta :
//   window.__releve = { recherches: ['pokemon "règne delta"', 'pokemon "regne delta"', 'pokemon me06'] }
// Cartes gradées (relever-gradees.mjs) : ajouter gradee: true, les ventes sont
// alors lues sans le filtre « Gradée » (beaucoup de vendeurs ne le renseignent
// pas : la note est lue dans le titre) et chacune garde sa recherche.
// Si eBay bloque les recherches (page d'erreur « robot », statut 403), le
// relevé s'arrête aussitôt, sans réessayer, et envoie les ventes déjà lues ;
// window.__faites donne le nombre de recherches terminées.
// Retourne tout de suite « lancé » ; window.__etat suit l'avancement.
(() => {
  const recherches = (window.__releve && window.__releve.recherches) || []
  const gradee = Boolean(window.__releve && window.__releve.gradee)
  if (!recherches.length) return 'aucune recherche : définir window.__releve.recherches'
  const base = 'https://www.ebay.fr/sch/183454/i.html?Langue=Fran%25C3%25A7ais' + (gradee ? '' : '&Grad%25C3%25A9e=Non') + '&LH_Sold=1&LH_Complete=1&LH_PrefLoc=1&_ipg=240&_nkw='
  const lire = (doc) => {
    const liste = doc.querySelector('.srp-results')
    const out = []
    if (liste) for (const li of liste.children) {
      if (/srp-river-answer/.test(li.className)) { if (/moins de mots|fewer words/i.test(li.textContent)) break; continue }
      const t = li.querySelector('.s-card__title, .s-item__title')
      const p = li.querySelector('.s-card__price, .s-item__price')
      if (!t || !p) continue
      // Prix barré : offre acceptée, eBay montre le prix demandé et non le prix
      // payé (plus bas, inconnu). Vente ignorée.
      if (/strikethrough/.test(p.className) || p.querySelector('.strikethrough')) continue
      const m =li.textContent.replace(/\s+/g, ' ').match(/Vendu le (\d{1,2} \S+ \d{4})/)
      out.push({
        titre: t.textContent.split('\n')[0].replace(/Nouvelle annonce|La page s'ouvre dans une nouvelle fenêtre ou un nouvel onglet/g, '').trim(),
        prix: p.textContent.trim(),
        date: m ? 'Vendu le ' + m[1] : null,
      })
    }
    return out
  }
  // Dernier élément envoyé : un repère (sans prix, ignoré à l'enregistrement)
  // qui dit combien de recherches ont été terminées et si eBay a bloqué.
  const envoyer = (all, bloque = false) => {
    all = [...all, { repere: 'fin', faites: window.__faites, total: recherches.length, bloque }]
    const f = document.createElement('form')
    f.method = 'POST'; f.action = 'http://127.0.0.1:3999/'; f.target = '_self'
    const t = document.createElement('input')
    t.type = 'hidden'; t.name = 'd'; t.value = JSON.stringify(all)
    f.appendChild(t); document.body.appendChild(f); f.submit()
  }
  window.__etat = 'en cours'
  window.__faites = 0
  ;(async () => {
    const vues = new Set(), all = []
    for (const q of recherches) {
      for (let pg = 1; pg <= 8; pg++) {
        const r = await fetch(base + encodeURIComponent(q) + '&_pgn=' + pg, { credentials: 'include' })
        const html = await r.text()
        if (/signin\.ebay/.test(html) && !/srp-results/.test(html)) { window.__etat = 'erreur : connexion eBay demandée'; return }
        const doc = new DOMParser().parseFromString(html, 'text/html')
        if (r.status === 403 || (!doc.querySelector('.srp-results') && /Error Page|robot/i.test(html))) {
          window.__etat = 'erreur : eBay bloque les recherches, envoi des ' + all.length + ' ventes déjà lues'
          envoyer(all, true)
          return
        }
        const v = lire(doc)
        for (const x of v) {
          const k = (gradee ? q + '|' : '') + x.titre + '|' + x.prix + '|' + x.date
          if (!vues.has(k)) { vues.add(k); all.push({ ...x, recherche: q }) }
        }
        window.__etat = q + ' page ' + pg + ' : ' + all.length
        await new Promise((r) => setTimeout(r, 2500))
        if (v.length < 200) break
      }
      window.__faites++
    }
    window.__etat = 'envoi ' + all.length
    envoyer(all)
  })()
  return 'lancé'
})()
