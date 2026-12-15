# À faire : suivi des colis et notification au premier scan

Préparé le 14 décembre 2026, pour faire demain.

## Le but

Quand le vendeur dépose son colis et que le transporteur le **scanne**, PokeStars
envoie automatiquement une notification « ✅ Colis pris en charge » au vendeur, à
l'acheteur et au centre PokeStars. Ensuite, une notification à chaque étape.

Aujourd'hui, le vendeur tape son numéro de suivi lui-même et **rien n'est vérifié**.

---

## 1. Choisir la méthode (décision à prendre)

### Option A, recommandée : PokeStars génère les étiquettes, comme Vinted
- À la vente, PokeStars crée l'étiquette prépayée ; le vendeur l'imprime ou
  montre un QR code au point relais.
- Le numéro de suivi est forcément vrai : impossible de tricher.
- La plateforme prévient PokeStars à chaque scan, automatiquement.
- Une seule intégration pour tous les transporteurs.
- Passe par **Boxtal** ou **Sendcloud**.

### Option B : le vendeur garde son numéro, PokeStars le vérifie
- On interroge chaque transporteur avec le numéro saisi.
- Moins fiable : un numéro peut être celui d'un autre colis.
- Plus de comptes à créer, une intégration par transporteur.

---

## 2. Ce que tu dois faire demain

### Si tu choisis l'option A (recommandée)
1. [ ] Créer un **compte professionnel Sendcloud** (sendcloud.fr) **ou Boxtal**
   (boxtal.com). Il faut le SIRET de ta société.
2. [ ] Activer les transporteurs : Colissimo, Mondial Relay, Relais Colis,
   Chronopost (Shop2Shop), InPost. Demander à Sendcloud si **Vinted Go** est
   ouvert à PokeStars : ils le proposent.
3. [ ] Pour Colissimo via Sendcloud, un contrat Colissimo peut être demandé :
   leur poser la question.
4. [ ] Récupérer la **clé d'accès (API)** dans les paramètres du compte.
5. [ ] Me la donner : je la mettrai dans le fichier de configuration du
   serveur (`.env`), jamais dans le code.

### Si tu choisis l'option B
1. [ ] Créer un compte gratuit sur **developer.laposte.fr** et demander une clé
   pour l'API **« Suivi v2 »** : elle couvre Lettre suivie, Colissimo et Chronopost.
2. [ ] Créer un **compte professionnel Mondial Relay** : il faut un identifiant
   d'enseigne et une clé privée.
3. [ ] Créer un compte sur un **agrégateur de suivi** pour Relais Colis et le
   reste : 17TRACK, Ship24, AfterShip ou TrackingMore. Il est payant au-delà de
   quelques colis.
4. [ ] Me donner les clés.

---

## 3. Transporteurs, un par un

| Transporteur | Sur PokeStars | Sur Vinted | Comment être prévenu au scan |
|---|---|---|---|
| Lettre suivie (La Poste) | Oui | Non | La Poste « Suivi v2 », clé gratuite. Le 1er scan = « pris en charge ». |
| Colissimo | Oui | Oui | « Suivi v2 », ou automatique via Sendcloud ou Boxtal. |
| Chronopost / Shop2Shop | À ajouter | Oui | « Suivi v2 », ou Sendcloud ou Boxtal. |
| Mondial Relay | Oui (point relais) | Oui | Compte pro Mondial Relay, ou Sendcloud ou Boxtal. |
| Relais Colis | Oui (point relais) | Oui | Pas de service public trouvé : Sendcloud, Boxtal ou un agrégateur. |
| InPost (casiers) | À ajouter | Parfois cité | Portail développeurs InPost (compte pro), ou Sendcloud. |
| Vinted Go | À ajouter ? | Oui | Possible via Sendcloud, à confirmer avec eux. |
| DHL / UPS | Non | Cités | Peu utile pour des cartes en France. |
| Remise en main propre | Oui | Non | Pas de scan : un code de confirmation donné par l'acheteur au vendeur. |

---

## 4. Ce que je coderai ensuite (en local d'abord)

1. Notification « ✅ Colis pris en charge » au premier scan.
2. Relance du vendeur si aucun scan après 48 h ; annulation et remboursement
   possibles après 5 jours.
3. Une notification à chaque étape : en transit, au relais, livré au centre,
   réexpédié, livré à l'acheteur.
4. Le suivi affiché dans la page de la commande.
5. Un code de confirmation pour la remise en main propre.

**À noter :** les e-mails ne partent pas encore sur le site en ligne, car il
manque la configuration d'envoi d'e-mails (SMTP) sur le serveur. Il faudra la
faire pour que les notifications arrivent aussi par e-mail.

---

## 5. Autre chose en attente

- [ ] **Tester le mode « Gradée »** sur localhost (http://localhost:5173) :
  ouvrir une carte, cliquer sur « Gradée », choisir PSA 10, relever les ventes
  eBay avec le favori installé **depuis localhost**. Ensuite, me dire si je le
  mets en ligne.
