# Component A — PostgreSQL object-relational core
**Project:** Library management (branches, titles, copies, members, loans)
**Engine:** PostgreSQL (docker image `postgres:18`, scripts in `postgres/initdb/`, run in order 01 → 06)

---

## 1. Domain description

A public library network has several **branches**. A **title** (a book: ISBN, name, authors, year) belongs to a **category**. A branch holds physical **copies** of titles. A **member** borrows a copy through a **loan**; a copy can be lent to only one member at a time. Finished loans are moved to a **loan_archive**. Every important event is written to an **audit_log**.

```mermaid
erDiagram
    CATEGORY ||--o{ TITLE : classifies
    TITLE    ||--o{ COPY  : "has copies"
    BRANCH   ||--o{ COPY  : holds
    MEMBER   ||--o{ LOAN  : borrows
    COPY     ||--o{ LOAN  : "is lent in"
    LOAN     ||..o{ LOAN_ARCHIVE : "inherited by (INHERITS)"
    BRANCH { int branch_id PK  text name  address_t address }
    CATEGORY { int category_id PK  text name }
    TITLE { int title_id PK  text isbn  text name  text_array authors  int published_year  int category_id FK }
    MEMBER { int member_id PK  text full_name  text email  address_t address  text status  text db_user }
    COPY { int copy_id PK  int title_id FK  int branch_id FK  text status }
    LOAN { int loan_id PK  int member_id FK  int copy_id FK  date borrowed_on  date due_on  date returned_on }
    LOAN_ARCHIVE { date archived_on "+ all columns of LOAN" }
    AUDIT_LOG { int log_id PK  timestamp event_time  text actor  text action  text details }
```

## 2. Schema and design justifications (`01_types.sql`, `02_schema.sql`)

| # | Table | Role | Key constraints |
|---|-------|------|-----------------|
| 1 | `branch` | library branch | PK, `UNIQUE(name)` |
| 2 | `category` | book category | PK, `UNIQUE(name)` |
| 3 | `title` | book (not a physical copy) | PK, `UNIQUE(isbn)`, FK → category, `CHECK published_year BETWEEN 1400 AND 2100` |
| 4 | `member` | borrower | PK, `UNIQUE(email)`, `UNIQUE(db_user)`, `CHECK status IN ('active','suspended')` |
| 5 | `copy` | physical copy in one branch | PK, FK → title, FK → branch, `CHECK status IN ('available','borrowed','lost')` |
| 6 | `loan` | member borrows a copy | PK, FK → member, FK → copy, `CHECK due_on >= borrowed_on`, `CHECK returned_on IS NULL OR returned_on >= borrowed_on`, **partial unique index** `(copy_id) WHERE returned_on IS NULL` |
| 7 | `loan_archive` | old loans (inherits `loan`) | + `archived_on` |
| 8 | `audit_log` | event history | PK, `actor`, `action`, `details` |

**3NF.** Every non-key attribute depends on the key, the whole key and nothing but the key. The title's data lives in `title` (not repeated per copy); the branch name is not copied into `copy`; the category is referenced by id; loan data depends only on `loan_id`. `copy.status` is a deliberate *state* column maintained by a trigger (see §3) — it is not derived redundantly in a way that can drift, because only the trigger writes it.

**Object-relational features (Chapter 3).**
- **Composite type** `address_t(street, city, postal_code)` used by `branch.address` and `member.address`: one reusable, typed value instead of three loose columns in two tables. Access: `(address).city`.
- **Array column** `title.authors TEXT[]`: a title has 1..n authors and we never need to attach attributes to an author, so a collection column avoids a join table and an extra entity. Queries use `'Hugo' = ANY(authors)`. (Trade-off we accept knowingly: the array is not atomic, so strictly it is outside 1NF; it is the object-relational choice the course asks us to illustrate. If authors needed their own data — birth year, biography — we would normalise to `author` + `title_author`.)
- **Table inheritance** `loan_archive INHERITS (loan)`: archived loans have exactly the columns of `loan` (+ `archived_on`) and are queried together with live loans by selecting from `loan`; `SELECT ... FROM ONLY loan` restricts to live rows. This keeps the hot table small while history stays queryable. **Limits we document:** PostgreSQL does not inherit PRIMARY KEY, UNIQUE or FOREIGN KEY constraints (CHECKs and NOT NULL are inherited), so `loan_archive` has no FKs and no unique index; this is acceptable because rows are only written there by the `archive_returned_loans` procedure, copied from valid rows. We chose inheritance for `loan` rather than e.g. for `member`, because a *lifecycle* split (live / archived) fits the domain, whereas members have no natural sub-types.

## 3. Business logic (`04_logic.sql`)

| Object | Kind | What it does |
|--------|------|--------------|
| `fn_late_fee(loan_id, rate)` | function | derived value: `max(returned_on or today − due_on, 0) × 0.50 DA`; works for live and archived loans |
| `fn_member_open_loans(member_id)` | function | number of open loans of a member (used for the limit rule) |
| `borrow_book(member, copy, days)` | function | **critical operation** (§4): validates, locks, checks limit (5 open loans), inserts the loan, returns `loan_id` |
| `trg_loan_before_ins` / `loan_before_ins` | trigger (BEFORE INSERT) | fills `due_on` (borrowed_on + 14 days) when absent. For an **open** loan (`returned_on IS NULL`) it validates on *every* insert path: member active, copy available (rows locked). An **already-returned** loan (historic import / bulk load) is accepted as is: it does not occupy a copy, and `returned_on` is never overwritten |
| `trg_loan_after` / `loan_after` | trigger (AFTER INSERT OR UPDATE) | sets `copy.status` to `borrowed` when an **open** loan is inserted, back to `available` when `returned_on` is set (a `lost` copy stays lost); **audits** both events with actor (`session_user`) and late fee. Inserting a historic returned loan changes nothing and is not audited |
| `return_book(loan_id, date, INOUT fee)` | procedure | locks the loan, rejects unknown / already returned loans, sets `returned_on`, returns the fee (`CALL return_book(1, DATE '2026-12-10', NULL)` → `3.00`) |
| `archive_returned_loans(days, INOUT moved)` | procedure | atomically `DELETE ... RETURNING` from live `loan` and `INSERT` into `loan_archive`, audits the count |

Errors use meaningful SQLSTATEs (`object_not_in_prerequisite_state`, `program_limit_exceeded`, `insufficient_privilege`…). Routines that write on behalf of the application are `SECURITY DEFINER` with a fixed `search_path`, and `EXECUTE` is revoked from `PUBLIC` on every routine (the two helper functions included) then granted explicitly in `06_security.sql`.

**Bulk loading (needed by Component C).** Large volumes are loaded as *returned* loans (`returned_on` given, e.g. `returned_on = borrowed_on + random()*20`) plus a few open loans through `borrow_book`: the partial unique index allows only one open loan per copy, so random *open* loans on a small set of copies are rightly rejected. Tested: 100,000 returned loans loaded with `generate_series` in ≈ 2 s, with no side effect on `copy.status` or `audit_log`.

## 4. Transaction-safety argument — `borrow_book`

**Problem (anomalies).** Without protection, two transactions T1 and T2 borrowing the same copy both read `status = 'available'`, both pass the check, both insert a loan: a **lost update** on the `copy` row (read-modify-write), i.e. a *double booking*. The 5-loan limit suffers from a **write skew / phantom** anomaly: T1 and T2 (same member, two different copies) both count 4 open loans, neither sees the other's uncommitted insert, both insert, and the member ends with 6. Row locks prevent the first; locking the *member* row (a mutex row) prevents the second, because the count and the insert then run one transaction at a time per member.

**Solution: pessimistic row locking under `READ COMMITTED`.**
1. `SELECT … FROM member WHERE member_id = $1 FOR UPDATE` — serialises concurrent borrows by the same member (protects the limit rule).
2. `SELECT … FROM copy WHERE copy_id = $2 FOR UPDATE` — serialises concurrent borrows of the same copy.
3. Check status / limit, `INSERT INTO loan`; the trigger flips the copy to `borrowed`; commit releases the locks.

When T2 reaches step 2 it **blocks** until T1 commits; PostgreSQL then re-reads the *latest committed version* of the row (`borrowed`) and T2's check fails with a clean error. Locks are always taken in the same order (member → copy), so no deadlock between two `borrow_book` calls. Only the rows involved are locked, so borrows of different copies by different members stay fully parallel.

**Defence in depth.** (a) the BEFORE INSERT trigger re-locks and re-checks for any code path that inserts directly; (b) the partial unique index `uq_loan_one_open_per_copy` makes a second open loan on the same copy *impossible* even if both of the above were bypassed (the loser gets `unique_violation`).

**Alternative considered.** `SERIALIZABLE` (SSI) would also prevent the anomaly without explicit locks but may abort transactions with SQLSTATE 40001 that the application must retry; locking gives a deterministic outcome with no retry loop for this hot-spot.

**Experimental proof** (`tests/concurrency_test.sh`, results in `tests/concurrency_test.md`): two sessions on one copy → one wins, the other waits then is rejected; 20 simultaneous clients on one copy → exactly 1 success, 19 rejections; 8 parallel borrows by one member → exactly 5 succeed.

## 5. Views (`05_views.sql`)
- **`v_current_loans`** (view, `security_invoker = true`): open loans joined with member, title, authors, branch, days overdue and fee so far. `security_invoker` is essential: a normal view runs with its owner's rights and would bypass row-level security.
- **`mv_title_popularity`** (materialized view): per title — copies, loans (live + archived), distinct borrowers, last borrow date, `rank()` inside its category. A heavy aggregate that changes slowly, hence precomputed; unique index on `title_id` allows `REFRESH MATERIALIZED VIEW CONCURRENTLY` without blocking readers.

## 6. Security model (`06_security.sql`)

| Role | Inherits | Rights |
|------|----------|--------|
| `app_read` | — | `SELECT` on catalogue tables, `copy`, views; on `loan`, `loan_archive`, `member` **only through RLS** (own rows) |
| `app_write` (staff) | `app_read` | sees all loans/members (RLS policies), may register/suspend members, `EXECUTE` on `borrow_book` and `return_book`; **no direct DML on `loan` / `copy`** |
| `app_admin` | `app_write` | all tables, `archive_returned_loans`, **reads** `audit_log`; **all other rights on `audit_log` revoked** (no INSERT/UPDATE/DELETE/TRUNCATE): audit rows are written only by the `SECURITY DEFINER` routines, so even an admin cannot forge or erase them |

Demo logins: `ali` (member 1), `sara` (member 2) in `app_read`; `staff1` in `app_write`; `admin1` in `app_admin`.

**Row-level security** is enabled on `loan`, `loan_archive` and `member`. A member is identified by `member.db_user = current_user`; policy `loan_own` lets `app_read` see only loans of that member. Staff/admin policies are permissive (`USING (true)`) and OR-ed with it. Verified in `tests/smoke_test.sql`: `ali` sees loans {1, 4} and only his own member row, the same filter applies through `v_current_loans`; `ali` gets *permission denied* on `INSERT`, on `borrow_book` and on `audit_log`; `staff1` cannot `DELETE FROM loan`; `admin1` cannot delete or insert audit rows; a role with no membership cannot execute the helper functions. The table owner bypasses RLS (needed by the `SECURITY DEFINER` routines), so application logins never own tables.

## 7. How to run / test
```
docker compose --profile sql up -d          # scripts 01..06 run on first start
docker exec -i advdb-postgres psql -U student -d advdb < tests/smoke_test.sql
docker exec -i advdb-postgres bash -s < tests/concurrency_test.sh
```
If the volume already exists, run `docker compose down -v` first so the init scripts execute again.

`tests/concurrency_test.sh` is non-destructive: it uses only copies 11–20 and members 1, 2, 8, and removes every loan / audit row / status change it created, so it can be run several times. Validated on PostgreSQL 16; the course image is `postgres:18` (no feature used here is version-specific, but the exact run on 18 must be done in the lab).
