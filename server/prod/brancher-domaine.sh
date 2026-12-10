#!/bin/bash
# Branche pokestars.fr sur le site PokeStars du VPS, via le Traefik existant
# (celui de /docker/n8n, qui détient les ports 80/443 et les certificats HTTPS).
#
# À lancer UNE fois en root (terminal du navigateur Hostinger) :
#   bash /home/hermes/pokestars/server/prod/brancher-domaine.sh
#
# Ajoute au docker-compose un petit relais « pokestars » (socat) qui transmet
# à l'API PokeStars (service systemd de hermes, sur 172.18.0.1:3010).
# n8n, open-webui et Traefik ne sont pas redémarrés. Une copie du compose est gardée.
set -euo pipefail

COMPOSE=/docker/n8n/docker-compose.yml
cd /docker/n8n

if ! grep -q '^  pokestars:' "$COMPOSE"; then
  cp "$COMPOSE" "$COMPOSE.avant-pokestars.$(date +%Y%m%d%H%M%S)"
  BLOC=$(cat <<'EOF'
  pokestars:
    image: alpine/socat:latest
    restart: always
    command: tcp-listen:3010,fork,reuseaddr tcp:172.18.0.1:3010
    labels:
      - traefik.enable=true
      - traefik.http.routers.pokestars.rule=Host(`pokestars.fr`) || Host(`www.pokestars.fr`)
      - traefik.http.routers.pokestars.entrypoints=web,websecure
      - traefik.http.routers.pokestars.tls=true
      - traefik.http.routers.pokestars.tls.certresolver=mytlschallenge
      - traefik.http.services.pokestars.loadbalancer.server.port=3010

EOF
)
  awk -v bloc="$BLOC" '/^volumes:/ && !fait { print bloc; fait=1 } { print }' "$COMPOSE" > "$COMPOSE.tmp"
  mv "$COMPOSE.tmp" "$COMPOSE"
  echo "Service pokestars ajouté à $COMPOSE"
fi

docker compose config -q
if ufw status 2>/dev/null | grep -q 'Status: active'; then
  ufw allow from 172.18.0.0/16 to 172.18.0.1 port 3010 proto tcp comment 'PokeStars via Traefik'
fi
docker compose up -d pokestars
docker compose ps pokestars
echo "OK : pokestars.fr est branché. Le certificat HTTPS arrive dès que le DNS pointe vers ce VPS."
