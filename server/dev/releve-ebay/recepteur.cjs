// Récepteur temporaire du relevé eBay : la page eBay (ouverte dans le
// navigateur intégré de Claude) lui envoie ses ventes par un formulaire, car
// elle n'a pas le droit d'appeler l'API locale directement. Il les écrit dans
// donnees/<fichier> puis s'arrête.
// Usage : node server/dev/releve-ebay/recepteur.cjs ventes.json
const http = require('http'), fs = require('fs'), path = require('path')
const dossier = path.join(__dirname, 'donnees')
fs.mkdirSync(dossier, { recursive: true })
const out = path.join(dossier, process.argv[2] || 'ventes.json')
http.createServer((req, res) => {
  if (req.method !== 'POST') { res.writeHead(204); return res.end() }
  let b = ''
  req.setEncoding('utf8')
  req.on('data', (c) => (b += c))
  req.on('end', () => {
    try {
      const brut = new URLSearchParams(b).get('d') || b
      const n = JSON.parse(brut).length
      fs.writeFileSync(out, brut)
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('Recu : ' + n + ' ventes. Vous pouvez fermer cet onglet.')
      console.log('recu', n, '->', out)
      setTimeout(() => process.exit(0), 300)
    } catch (e) {
      console.log('invalide', e.message)
      res.writeHead(400); res.end('invalide')
    }
  })
}).listen(3999, '127.0.0.1', () => console.log('pret'))
