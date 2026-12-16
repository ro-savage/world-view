#!/bin/sh
set -eu
if [ -n "${DATABASE_URL:-}" ]; then exec gosu postgres world-view "$@"; fi
# Single-container mode. PostgreSQL is reachable only on a private Unix socket.
dir=/var/run/postgresql/wv
install -d -o postgres -g postgres -m 700 "$dir" "$PGDATA"
if [ ! -s "$PGDATA/PG_VERSION" ]; then
  gosu postgres initdb --locale=C -E UTF8 -D "$PGDATA" --auth-local=trust --auth-host=reject
fi
gosu postgres pg_ctl -D "$PGDATA" -o "-k $dir -h '' -c max_connections=25 -c shared_buffers=64MB -c log_min_error_statement=panic -c log_parameter_max_length_on_error=0" -w start
shutdown(){
 if [ -n "${child:-}" ]; then kill -INT "$child" 2>/dev/null || true; wait "$child" || true; fi
 gosu postgres pg_ctl -D "$PGDATA" -m fast -w stop
}
trap shutdown EXIT
trap 'exit 0' INT TERM
if ! gosu postgres psql -h "$dir" -Atc "select 1 from pg_roles where rolname='worldview'" | grep -q 1; then
 gosu postgres createuser -h "$dir" worldview
fi
if ! gosu postgres psql -h "$dir" -Atc "select 1 from pg_database where datname='worldview'" | grep -q 1; then
 gosu postgres createdb -h "$dir" -O worldview worldview
fi
export DATABASE_URL="postgres://worldview@localhost/worldview?host=$dir"
gosu postgres world-view "$@" &
child=$!
wait "$child"
child=
