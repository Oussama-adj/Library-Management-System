# Concurrency test — borrow_book()

Script: `tests/concurrency_test.sh` (real parallel psql sessions; non-destructive and self-cleaning: uses copies 11–20 and members 1, 2, 8 only, then removes what it created, so it can be re-run).
Last run: PostgreSQL 16, fresh database built from `postgres/initdb/01..06`.
Isolation level: READ COMMITTED + `SELECT … FOR UPDATE` (member, then copy).
Anomaly prevented: double booking / lost update (check-then-act race), and exceeding the loan limit.

## Test 1 — two sessions, same copy
S1 opens a transaction, borrows copy 12 and sleeps 4 s before COMMIT. One second later S2 tries the same copy.
```
S1: S1 got loan 16
S2: ERROR:  Copy 12 is not available (status: borrowed)   (S2 was blocked ~3 s waiting for S1's lock)
open loans on copy 12 = 1  (expected 1)
```
S2 did not fail immediately: it waited on the row lock, then saw S1's committed version.

## Test 2 — 20 clients race for one copy
```
successes = 1 (expected 1) | rejected 'not available' = 19 (expected 19)
open loans on copy 13 = 1  (expected 1)
```

## Test 3 — one member, 8 parallel borrows of 8 different free copies (limit = 5)
```
successes = 5 (expected 5) | rejected 'maximum' = 3 (expected 3) | open loans of member 8 = 5 (expected 5)
```

## What would happen without the lock
Both transactions read `available`, both insert → 2 open loans on one copy. In this schema the partial unique index
`uq_loan_one_open_per_copy` would still reject the second insert, but only at INSERT time with an obscure
`unique_violation`; the member-limit race would go undetected. The row locks give clear errors and a correct limit.

## State after the test
`loans=5 open=3 borrowed_copies=3 audit=0` — identical to the seed data (checked after every run).
