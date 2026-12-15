// Script à exécuter (javascript_tool) sur une page eBay.fr déjà ouverte et
// connectée. Il lit les ventes conclues de produits neufs, vendeurs situés en
// France (LH_PrefLoc=1), par pages de 240 résultats, puis les envoie au
// récepteur local (recepteur.cjs) : la page eBay part alors sur 127.0.0.1:3999.
// Retourne tout de suite « lancé » ; window.__etat suit l'avancement.
//
// Recherche : ETB par défaut. Pour d'autres produits, définir avant :
//   window.__releve = { recherche: 'pokemon ("ultra premium",upc)', pages: 2 }
// ou plusieurs recherches d'un coup :
//   window.__releve = { recherches: [{ recherche: 'pokemon tripack', pages: 2 }, …] }
(() => {
  const opt = window.__releve || {}
  const ETB = 'pokemon (etb,"coffret dresseur","elite trainer")'
  const recherches = opt.recherches || [{ recherche: opt.recherche || ETB, pages: opt.pages || 4 }]
  const url = (r) => 'https://www.ebay.fr/sch/i.html?_nkw=' + encodeURIComponent(r) + '&LH_ItemCondition=1000&LH_Sold=1&LH_Complete=1&LH_PrefLoc=1&_ipg=240'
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
      const m = li.textContent.replace(/\s+/g, ' ').match(/Vendu le (\d{1,2} \S+ \d{4})/)
      out.push({
        titre: t.textContent.split('\n')[0].replace(/Nouvelle annonce|La page s'ouvre dans une nouvelle fenêtre ou un nouvel onglet/g, '').trim(),
        prix: p.textContent.trim(),
        date: m ? 'Vendu le ' + m[1] : null,
      })
    }
    return out
  }
  window.__etat = 'en cours'
  ;(async () => {
    const vues = new Set(), all = []
    for (const { recherche, pages = 4 } of recherches) {
      for (let pg = 1; pg <= pages; pg++) {
        const html = await (await fetch(url(recherche) + '&_pgn=' + pg, { credentials: 'include' })).text()
        const v = lire(new DOMParser().parseFromString(html, 'text/html'))
        for (const x of v) { const k = x.titre + '|' + x.prix + '|' + x.date; if (!vues.has(k)) { vues.add(k); all.push(x) } }
        window.__etat = recherche + ' page ' + pg + ' : ' + all.length
        await new Promise((r) => setTimeout(r, 1200))
        if (v.length < 200) break
      }
    }
    window.__etat = 'envoi ' + all.length
    const f = document.createElement('form')
    f.method = 'POST'; f.action = 'http://127.0.0.1:3999/'; f.target = '_self'
    const t = document.createElement('input')
    t.type = 'hidden'; t.name = 'd'; t.value = JSON.stringify(all)
    f.appendChild(t); document.body.appendChild(f); f.submit()
  })()
  return 'lancé'
})()
