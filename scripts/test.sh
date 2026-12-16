#!/bin/sh
set -eu
name=wv_test_$$
export PGHOST="${PGHOST:-$PWD/.pgsocket}" PGPORT="${PGPORT:-5478}" PGUSER="${PGUSER:-wv}"
export DATABASE_URL="postgres://$PGUSER@localhost:$PGPORT/$name?host=$PGHOST"
export WV_BIND=127.0.0.1:7342 WV_TEST=http://127.0.0.1:7342 WV_DEMO=1
createdb "$name"
cleanup(){
 if [ -n "${server:-}" ]; then kill -INT "$server" 2>/dev/null || true; wait "$server" || true; fi
 dropdb "$name"
}
trap cleanup EXIT
target/debug/world-view > .serverlog 2>&1 &
server=$!
for i in $(seq 1 100); do
 kill -0 "$server" || { cat .serverlog; exit 1; }
 if curl -sf "$WV_TEST/health"; then break; fi
 sleep .1
done
node --test tests/*.test.mjs
if [ "${WV_UI:-0}" = 1 ]; then CHECK_PLAY=1 node scripts/check-ui.mjs; fi
