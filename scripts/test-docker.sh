#!/bin/sh
set -eu
prefix=wv-test-$$
export WV_ADMIN_KEY="$(openssl rand -hex 32)"
export WV_PROXY_KEY="$(openssl rand -hex 32)"
export WV_PUBLIC_URL=https://dashboard.example.test WV_FIRST_ADMIN_EMAIL=admin@example.test
export WV_LOGIN_CLIENT_ID=smoke-test.apps.googleusercontent.com WV_LOGIN_CLIENT_SECRET=placeholder
export POSTGRES_PASSWORD="$(openssl rand -hex 24)"
cleanup(){
 docker rm -fv "$prefix-local" "$prefix-app" "$prefix-db" >/dev/null 2>&1 || true
 docker network rm "$prefix" >/dev/null 2>&1 || true
}
trap cleanup EXIT
docker network create "$prefix"
docker run -d --name "$prefix-local" -p 127.0.0.1::7340 -e WV_LOGIN_CLIENT_ID -e WV_LOGIN_CLIENT_SECRET -e WV_PUBLIC_URL -e WV_FIRST_ADMIN_EMAIL -e WV_ADMIN_KEY -e WV_PROXY_KEY world-view:local
docker run -d --network "$prefix" --name "$prefix-db" -e POSTGRES_PASSWORD postgres:18-bookworm
check(){
 port=$(docker port "$1" 7340/tcp | head -1)
 for i in $(seq 1 80); do
  if curl -sf "http://$port/health"; then break; fi
  sleep .25
 done
 curl -fsS "http://$port/health" || { docker logs "$1"; exit 1; }
 curl -fsS -D - -o /dev/null "http://$port/auth/google" | grep -qi '^location: https://accounts.google.com/o/oauth2/v2/auth?'
 curl -fsS -D - -o /dev/null "http://$port/auth/google" | grep -qi '^set-cookie: __Host-wv_login=.*HttpOnly.*Secure'
 test "$(curl -s -o /dev/null -w '%{http_code}' "http://$port/api/v1/sites")" = 403
 curl -fsS -H "Authorization: Bearer $WV_ADMIN_KEY" "http://$port/api/v1/sites"
 for script in worldview worldview-rp record; do
  curl -fsS "http://$port/wv/$script.js" >/dev/null
 done
}
check "$prefix-local"
port=$(docker port "$prefix-local" 7340/tcp | head -1)
curl -fsS -H "Authorization: Bearer $WV_ADMIN_KEY" -H 'Content-Type: application/json' -d '{"site":"example","zone":"Pacific/Auckland","policy":{"host":"example.org","enabled":true,"routes":{"/":0}}}' "http://$port/api/v1/sites"
payload="{\"v\":1,\"version\":1,\"id\":\"0d8bd53b-52d7-4d32-a13d-d8100628bfc2\",\"at\":$(date +%s)000,\"route\":\"/\",\"nav\":\"document\",\"width\":390,\"lang\":\"en\"}"
test "$(curl -s -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -H 'Origin: https://example.org' -d "$payload" "http://$port/wv/example/collect")" = 403
curl -fsS -H "X-WV-Key: $WV_PROXY_KEY" -H 'Content-Type: application/json' -H 'Origin: https://example.org' -d "$payload" "http://$port/wv/example/collect"
docker restart "$prefix-local"
check "$prefix-local" | grep example
docker exec -u postgres "$prefix-local" pg_dump -h /var/run/postgresql/wv -Fc worldview | docker exec -i -u postgres "$prefix-db" pg_restore --exit-on-error --no-owner -d postgres
test "$(docker exec -u postgres "$prefix-db" psql -Atc 'select count(*) from traffic.views')" = 1
export WV_FIRST_ADMIN_EMAIL=second@example.test
export DATABASE_URL="postgres://postgres:$POSTGRES_PASSWORD@$prefix-db/postgres"
docker run -d --network "$prefix" --name "$prefix-app" -e WV_LOGIN_CLIENT_ID -e WV_LOGIN_CLIENT_SECRET -e WV_PUBLIC_URL -e WV_FIRST_ADMIN_EMAIL -e WV_ADMIN_KEY -e DATABASE_URL -p 127.0.0.1::7340 world-view:external
if ! docker inspect -f '{{.State.Running}}' "$prefix-app" | grep -q true; then docker start "$prefix-app"; fi
check "$prefix-app" | grep example
test "$(docker exec -u postgres "$prefix-db" psql -Atc 'select email from core.users')" = admin@example.test
echo ' Docker health and persistence passed'
