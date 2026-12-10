// Navigation par vraies adresses (/marketplace, /annonce/12) : chaque page a sa
// propre URL, que Google peut lire et indexer. Les anciens liens en « #/… »
// (e-mails envoyés, favoris, liens partagés) restent valables : ils sont
// convertis au chargement et au clic.
export const EVT_NAVIGATION = 'pokestars:navigation'

// « /?paiement=ok#/vendeur/achats » devient « /vendeur/achats?paiement=ok ».
export function convertirAncienneAdresse() {
  const h = window.location.hash
  if (!h.startsWith('#/')) return
  const [chemin, q] = h.slice(1).split('?')
  const recherche = [window.location.search.replace(/^\?/, ''), q].filter(Boolean).join('&')
  window.history.replaceState(null, '', (chemin || '/') + (recherche ? `?${recherche}` : ''))
}

// Morceaux du chemin : « /annonce/12 » donne ['annonce', '12'].
export const segments = () => window.location.pathname.replace(/^\/+/, '').split('/').map(decodeURIComponent)

export function naviguer(chemin, { remplacer = false } = {}) {
  let url = chemin.startsWith('#') ? chemin.slice(1) : chemin
  if (!url.startsWith('/')) url = `/${url}`
  if (url === '/pokedex') url = '/'
  const meme = url === window.location.pathname + window.location.search
  if (!meme) window.history[remplacer ? 'replaceState' : 'pushState'](null, '', url)
  window.dispatchEvent(new CustomEvent(EVT_NAVIGATION, { detail: { meme } }))
}

const FICHIER = /\.[a-z0-9]{2,5}$/i
const HORS_SITE = /^\/(api|uploads|images|logos|film3d|assets)\//

// Les liens internes changent de page sans recharger le site.
export function intercepterLiens() {
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    const a = e.target.closest?.('a[href]')
    if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return
    const href = a.getAttribute('href')
    let url
    if (href.startsWith('#/')) url = href.slice(1)
    else if (href.startsWith('/') && !href.startsWith('//')) url = href
    else if (href.startsWith(window.location.origin + '/')) url = href.slice(window.location.origin.length)
    else return
    if (HORS_SITE.test(url) || FICHIER.test(url.split(/[?#]/)[0])) return
    e.preventDefault()
    naviguer(url)
  })
  // Filet de sécurité : un ancien « location.hash = '/…' » resté quelque part.
  window.addEventListener('hashchange', () => {
    if (!window.location.hash.startsWith('#/')) return
    convertirAncienneAdresse()
    window.dispatchEvent(new CustomEvent(EVT_NAVIGATION, { detail: { meme: false } }))
  })
}
