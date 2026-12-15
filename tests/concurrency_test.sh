#!/usr/bin/env bash
# concurrency_test.sh — proves borrow_book() is safe under concurrency (real parallel psql sessions).
# Usage (docker):  docker exec -i advdb-postgres bash -s < tests/concurrency_test.sh
# Env overrides:   PSQL="psql -U student -d advdb -X -q -t -A"
#
# Non-destructive: it only uses copies 11..20 and members 1,2,8 (free in the seed data),
# and it REMOVES everything it created (loans, audit rows, copy status) when it ends,
# so the seed data (open loans 1..3 on copies 1..3) is untouched and the test can be re-run.
PSQL=${PSQL:-"psql -U student -d advdb -X -q -t -A"}
TEST_COPIES="11,12,13,14,15,16,17,18,19,20"

START_LOAN=$($PSQL -c "SELECT COALESCE(max(loan_id),0) FROM loan")
START_LOG=$($PSQL -c "SELECT COALESCE(max(log_id),0) FROM audit_log")

cleanup() {
  $PSQL -c "DELETE FROM loan WHERE loan_id > $START_LOAN;
            UPDATE copy SET status='available' WHERE copy_id IN ($TEST_COPIES);
            DELETE FROM audit_log WHERE log_id > $START_LOG;" >/dev/null
  rm -f /tmp/s1.out /tmp/s2.out /tmp/race.* /tmp/lim.*
}
trap cleanup EXIT
rm -f /tmp/s1.out /tmp/s2.out /tmp/race.* /tmp/lim.*     # stale output of an earlier run would falsify the counters

BUSY=$($PSQL -c "SELECT count(*) FROM copy WHERE copy_id IN ($TEST_COPIES) AND status <> 'available'")
if [ "$BUSY" != "0" ]; then echo "ABORT: test copies $TEST_COPIES are not all available ($BUSY busy). Rebuild with: docker compose down -v"; exit 1; fi

echo "=== Test 1: two sessions, same copy (copy 12), deterministic interleaving"
( $PSQL <<'SQL' > /tmp/s1.out 2>&1 &
BEGIN;
SELECT 'S1 got loan ' || borrow_book(1, 12);
SELECT pg_sleep(4);          -- S1 holds the row lock for 4 s before committing
COMMIT;
SQL
)
sleep 1
START=$(date +%s)
$PSQL -c "SELECT 'S2 got loan ' || borrow_book(2, 12);" > /tmp/s2.out 2>&1
END=$(date +%s)
wait; sleep 1
echo "S1: $(head -1 /tmp/s1.out)"
echo "S2: $(head -1 /tmp/s2.out)   (S2 was blocked ~$((END-START)) s waiting for S1's lock)"
echo "open loans on copy 12 = $($PSQL -c "SELECT count(*) FROM loan WHERE copy_id=12 AND returned_on IS NULL")  (expected 1)"

echo
echo "=== Test 2: 20 parallel clients (members 1..8) race for the same copy (copy 13)"
for i in $(seq 1 20); do
  ( $PSQL -c "SELECT borrow_book($(( (i % 8) + 1 )), 13)" > /tmp/race.$i 2>&1 ) &
done
wait
OK=$(grep -lE '^[0-9]+$' /tmp/race.* 2>/dev/null | wc -l)
KO=$(grep -l 'not available' /tmp/race.* 2>/dev/null | wc -l)
echo "successes = $OK (expected 1) | rejected 'not available' = $KO (expected 19)"
echo "open loans on copy 13 = $($PSQL -c "SELECT count(*) FROM loan WHERE copy_id=13 AND returned_on IS NULL")  (expected 1)"

echo
echo "=== Test 3: one member (8), 8 parallel borrows of 8 different free copies -> limit of 5 must hold"
for c in 14 15 16 17 18 19 20 11; do
  ( $PSQL -c "SELECT borrow_book(8, $c)" > /tmp/lim.$c 2>&1 ) &
done
wait
echo "successes = $(grep -lE '^[0-9]+$' /tmp/lim.* | wc -l) (expected 5) | rejected 'maximum' = $(grep -l 'maximum' /tmp/lim.* | wc -l) (expected 3) | open loans of member 8 = $($PSQL -c "SELECT count(*) FROM ONLY loan WHERE member_id=8 AND returned_on IS NULL") (expected 5)"
echo
echo "(cleanup: test loans / audit rows removed, copies 11..20 reset to 'available')"
