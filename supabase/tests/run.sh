#!/usr/bin/env bash
# Runs the booking-rules tests against a fresh local Postgres database.
# Usage: PGHOST=… PGPORT=… PGUSER=postgres supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=eh_test_$$
createdb "$DB"
trap 'dropdb --if-exists "$DB"' EXIT
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f supabase/tests/supabase_stub.sql
for f in supabase/migrations/*.sql; do psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$f"; done
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f supabase/seed.sql >/dev/null
if out=$(psql -q -At -v ON_ERROR_STOP=1 -d "$DB" -f supabase/tests/booking_test.sql 2>&1 >/dev/null); then
  sed -n "s/.*NOTICE:  ok  /  ✓ /p" <<<"$out"
  echo "All booking tests passed"
else
  sed -n "s/.*NOTICE:  ok  /  ✓ /p" <<<"$out"
  grep -v NOTICE <<<"$out" >&2
  exit 1
fi
