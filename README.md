# Library project — Advanced Databases (UEF11)

## Structure
```
postgres/initdb/   01_types · 02_schema · 03_seed · 04_logic · 05_views · 06_security   (run in order at first start)
tests/             smoke_test.sql (functions, triggers, procedures, views, RLS) · concurrency_test.sh (+ results in concurrency_test.md)
report/            report_partA.md · report_partB.md
mongo/             Part B (MongoDB): scripts, 7 queries, tests, results — see mongo/README_partB.md
```

## Run
```
docker compose --profile sql up -d
docker exec -i advdb-postgres psql -U student -d advdb < tests/smoke_test.sql
docker exec -i advdb-postgres bash -s < tests/concurrency_test.sh
```
Reset everything: `docker compose down -v`.
`concurrency_test.sh` cleans up after itself (re-runnable). Bulk data for Component C: insert *returned* loans (`returned_on` set) with `generate_series`; see report §3.

## Part A checklist
| Requirement | Where |
|---|---|
| ≥ 6 tables, 3NF, PK/FK/CHECK/UNIQUE | `02_schema.sql` (8 tables) |
| Composite type / array / inheritance | `address_t` · `title.authors TEXT[]` · `loan_archive INHERITS (loan)` |
| ≥ 2 functions, 1 trigger, 1 procedure | `04_logic.sql` (3 functions, 2 triggers, 2 procedures) |
| Critical concurrent operation | `borrow_book` — `SELECT … FOR UPDATE`, READ COMMITTED; prevents double booking / lost update |
| View + materialized view | `v_current_loans`, `mv_title_popularity` |
| Security: ≥ 3 roles, GRANT/REVOKE, RLS | `06_security.sql` — `app_read`, `app_write`, `app_admin`; RLS on `loan`, `loan_archive`, `member`; `audit_log` append-only via routines |

Demo logins (lab only): `ali/ali` (member), `staff1/staff1`, `admin1/admin1`.

## Part B (MongoDB)
```
./mongo/run.sh all      # up -> load -> test -> 7 queries -> consistency with PostgreSQL (needs Docker)
./mongo/run.sh down     # docker compose down -v
```
Details: `mongo/README_partB.md` (English) and `mongo/GUIDE_DARIJA.md` (Darija study guide).
عندنا 8 Tables، وفيها بيانات تجريبية (Seed Data)، منها:
- 10 Titles
- 8 Members
- 20 Copies
- 5 Loans
2. MongoDB – Part B
عندنا:
- 10,010 Books
- 813 Authors
- 51 Reviews

