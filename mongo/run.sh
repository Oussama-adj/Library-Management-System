#!/usr/bin/env bash
# Part B runner (MongoDB).  Usage:  ./mongo/run.sh [up|load|test|queries|consistency|all|down]
# Requires Docker. Works from any directory. Part A is not touched.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."          # project root
MONGO_C=advdb-mongo
mq() { docker exec "$MONGO_C" mongosh --quiet -u student -p student --authenticationDatabase admin "$@"; }

wait_mongo() {
  echo "waiting for MongoDB ..."
  for _ in $(seq 1 60); do
    if mq --eval 'db.adminCommand({ping:1}).ok' 2>/dev/null | grep -q '^1'; then echo "MongoDB is ready"; return 0; fi
    sleep 2
  done
  echo "MongoDB did not become ready" >&2; return 1
}
sync_scripts() { docker cp mongo/. "$MONGO_C:/tmp/partb" >/dev/null; }

cmd_up()    { docker compose --profile sql --profile doc up -d; wait_mongo; }
cmd_load()  { sync_scripts
              mq --file /tmp/partb/scripts/00_reset.js
              mq --file /tmp/partb/scripts/01_schema.js
              mq --file /tmp/partb/scripts/02_seed.js; }
cmd_test()  { sync_scripts; mq --file /tmp/partb/tests/check_mongo.js; }
cmd_queries() { sync_scripts
  for f in mongo/scripts/queries/q*.js; do
    b=$(basename "$f"); echo; echo "##### $b"; mq --file "/tmp/partb/scripts/queries/$b"
  done; }
cmd_consistency() { bash mongo/tests/check_consistency.sh; }
cmd_all() {
  cmd_up; cmd_load; cmd_test
  mkdir -p mongo/results
  cmd_queries | tee mongo/results/queries_output.txt
  cmd_consistency | tee mongo/results/consistency_output.txt
}
case "${1:-all}" in
  up) cmd_up;; load) cmd_load;; test) cmd_test;; queries) cmd_queries;; consistency) cmd_consistency;;
  all) cmd_all;; down) docker compose --profile sql --profile doc down -v;;
  *) echo "usage: $0 [up|load|test|queries|consistency|all|down]"; exit 2;;
esac
