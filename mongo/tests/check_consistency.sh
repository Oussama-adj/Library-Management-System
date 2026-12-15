#!/usr/bin/env bash
# check_consistency.sh : PostgreSQL (Part A) <-> MongoDB (Part B) must describe the same titles and members.
# Needs both containers running:  docker compose --profile sql --profile doc up -d
set -uo pipefail
PGC=advdb-postgres; MGC=advdb-mongo
pg() { docker exec "$PGC" psql -U student -d advdb -X -q -At -F '|' -c "$1"; }
mg() { docker exec "$MGC" mongosh --quiet -u student -p student --authenticationDatabase admin --eval "$1"; }
fail=0

PG_T=$(pg "SELECT t.title_id, t.isbn, t.name, c.name, t.published_year, array_to_string(t.authors, ',')
           FROM title t JOIN category c USING (category_id) ORDER BY t.title_id")
MG_T=$(mg 'db.getSiblingDB("library_catalog").books.find({pg_title_id:{$exists:true}}).sort({pg_title_id:1}).forEach(b => print([b.pg_title_id, b.isbn, b.title, b.category.name, b.published_year, b.authors.map(a => a.name).join(",")].join("|")))')
if diff <(echo "$PG_T") <(echo "$MG_T") >/dev/null; then echo "PASS  title / isbn / name / category / year / authors identical in PostgreSQL and MongoDB ($(echo "$PG_T" | wc -l) rows)";
else echo "FAIL  titles differ:"; diff <(echo "$PG_T") <(echo "$MG_T"); fail=1; fi

PG_M=$(pg "SELECT member_id FROM member" | sort)
MG_M=$(mg 'db.getSiblingDB("library_catalog").reviews.distinct("member_id").forEach(x => print(x))' | sort)
BAD=$(comm -13 <(echo "$PG_M") <(echo "$MG_M"))
if [ -z "$BAD" ]; then echo "PASS  every reviews.member_id exists in PostgreSQL member";
else echo "FAIL  reviews refer to unknown members: $BAD"; fail=1; fi

# Part A must still be intact: same number of objects as before Part B
NT=$(pg "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'")
NL=$(pg "SELECT count(*) FROM loan")
echo "INFO  PostgreSQL still answers: $NT base tables, $NL rows visible in loan (parent + archive)"
[ "$NT" = "8" ] && echo "PASS  Part A still has its 8 tables" || { echo "FAIL  expected 8 tables, found $NT"; fail=1; }
exit $fail
