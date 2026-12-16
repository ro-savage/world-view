#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ -d /Applications/Postgres.app/Contents/Versions/latest/bin ]; then
 export PATH="/Applications/Postgres.app/Contents/Versions/latest/bin:$PATH"
fi
export PGHOST="$PWD/.pgsocket" PGPORT=5478 PGUSER=wv
mkdir -p -m700 .pgsocket
if [ ! -s .pgdata/PG_VERSION ]; then
 initdb -D .pgdata -U wv --auth-local=trust --auth-host=reject -E UTF8 --locale=C
fi
if ! pg_ctl -D .pgdata status >/dev/null; then
 pg_ctl -D .pgdata -l "$PWD/.pglog" -o "-k '$PGHOST' -p $PGPORT -h ''" -w start
fi
if ! psql -d postgres -Atc "select 1 from pg_database where datname='wv_preview'" | grep -q 1; then createdb wv_preview; fi
export DATABASE_URL="postgres://wv@localhost:$PGPORT/wv_preview?host=$PGHOST" WV_DEMO=1 WV_BIND=127.0.0.1:7340
if [ -f .env.login ]; then
 while IFS='=' read -r key value || [ -n "$key" ]; do
  case "$key" in
   WV_PUBLIC_URL|WV_LOGIN_CLIENT_ID|WV_LOGIN_CLIENT_SECRET|WV_FIRST_ADMIN_EMAIL) export "$key=$value" ;;
  esac
 done <.env.login
fi
export WV_PUBLIC_URL="${WV_PUBLIC_URL:-http://127.0.0.1:7340}"
exec target/debug/world-view
