# Part B — MongoDB (Library catalogue)

Add-on to the existing project. **No Part A file is modified**; `docker-compose.yml` already contains the `mongo` service
(`mongo:8`, profile `doc`).

## Folder
```
mongo/
  run.sh                       one entry point: up | load | test | queries | consistency | all | down
  scripts/00_reset.js          drop database library_catalog
  scripts/01_schema.js         collections + $jsonSchema validators + indexes
  scripts/02_seed.js           authors, books (10 linked to PostgreSQL + 10,000 generated), reviews
  scripts/queries/q1..q7.js    the seven queries
  tests/check_mongo.js         tests run inside MongoDB
  tests/check_consistency.sh   PostgreSQL <-> MongoDB comparison
  tests/check_part_a_untouched.sh  checksums of the corrected Part A files
  tests/node_verify.js         offline check of the generator (no Docker needed)
  tests/expected_from_node.txt expected values computed in Node (NOT Mongo output)
  results/                     real output (queries + consistency); regenerate with ./mongo/run.sh all
report/report_partB.md         documentation + half-page justification
```

## Run (Git Bash / WSL / Linux / macOS, from the project root)
```bash
./mongo/run.sh all        # up -> load -> test -> 7 queries -> consistency ; saves mongo/results/*.txt
```
Step by step:
```bash
./mongo/run.sh up         # starts postgres + mongo, waits until MongoDB answers
./mongo/run.sh load       # reset + schema + seed
./mongo/run.sh test       # validation / unique index / integrity checks
./mongo/run.sh queries    # runs q1..q7
./mongo/run.sh consistency
```
Rebuild from zero: `./mongo/run.sh down && ./mongo/run.sh all`  (`down` = `docker compose … down -v`).

## Same thing without the script (PowerShell / cmd)
```
docker compose --profile sql --profile doc up -d
docker cp mongo/. advdb-mongo:/tmp/partb
docker exec advdb-mongo mongosh --quiet -u student -p student --authenticationDatabase admin --file /tmp/partb/scripts/00_reset.js
docker exec advdb-mongo mongosh --quiet -u student -p student --authenticationDatabase admin --file /tmp/partb/scripts/01_schema.js
docker exec advdb-mongo mongosh --quiet -u student -p student --authenticationDatabase admin --file /tmp/partb/scripts/02_seed.js
docker exec advdb-mongo mongosh --quiet -u student -p student --authenticationDatabase admin --file /tmp/partb/tests/check_mongo.js
docker exec advdb-mongo mongosh --quiet -u student -p student --authenticationDatabase admin --file /tmp/partb/scripts/queries/q1_basic_find.js
```
Interactive: `docker exec -it advdb-mongo mongosh -u student -p student --authenticationDatabase admin` then `use library_catalog`.

## Offline check (no Docker): `node mongo/tests/node_verify.js`
