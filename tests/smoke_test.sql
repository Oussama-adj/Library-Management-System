-- smoke_test.sql : functional tests of Part A. Run as superuser on a fresh DB; everything is rolled back.
--   psql -U student -d advdb -f tests/smoke_test.sql
\set ON_ERROR_STOP off
\set ON_ERROR_ROLLBACK on
\echo '--- 0. object-relational features'
SELECT name, (address).city, (address).postal_code FROM branch ORDER BY branch_id;      -- composite type address_t
SELECT name, authors FROM title WHERE 'Hugo' = ANY(authors);                              -- array column: Les Miserables
SELECT count(*) AS live_loans FROM ONLY loan;                                            -- 5 (parent only)
SELECT count(*) AS live_plus_archive FROM loan;                                          -- 5 (parent + loan_archive children)

BEGIN;

\echo '--- 1. borrow_book OK (member 4, copy 4) -> new loan id'
SELECT borrow_book(4, 4) AS loan_id;
SELECT copy_id, status FROM copy WHERE copy_id = 4;                 -- borrowed (set by trigger)

\echo '--- 2. borrow the same copy again -> must FAIL (not available)'
SELECT borrow_book(5, 4);

\echo '--- 3. suspended member -> must FAIL'
UPDATE member SET status = 'suspended' WHERE member_id = 6;
SELECT borrow_book(6, 6);

\echo '--- 4. 5-loan limit: member 7 takes 5 copies, 6th must FAIL'
SELECT borrow_book(7, c) FROM unnest(ARRAY[6,7,8,9,10]) c;
SELECT borrow_book(7, 11);

\echo '--- 5. direct INSERT on an unavailable copy -> trigger FAILS'
INSERT INTO loan (member_id, copy_id, due_on) VALUES (5, 1, CURRENT_DATE + 7);

\echo '--- 5b. historic (already returned) loan: returned_on is KEPT, copy stays available, no audit row'
INSERT INTO loan (member_id, copy_id, borrowed_on, due_on, returned_on)
VALUES (5, 12, DATE '2025-01-01', DATE '2025-01-15', DATE '2025-01-10') RETURNING loan_id, returned_on;   -- returned_on = 2025-01-10
SELECT status FROM copy WHERE copy_id = 12;                                                              -- available

\echo '--- 6. return_book: loan 1 returned 6 days after due date -> fee 3.00'
CALL return_book(1, DATE '2026-12-10', NULL);
SELECT status FROM copy WHERE copy_id = 1;                           -- available
\echo '--- 6b. returning twice -> must FAIL'
CALL return_book(1);

\echo '--- 7. late fee function on a historic loan (loan 5 returned 6 days late)'
SELECT fn_late_fee(5);

\echo '--- 8. archive procedure (loans returned > 30 days ago)'
CALL archive_returned_loans(30, NULL);
SELECT 'loan' AS t, count(*) FROM ONLY loan UNION ALL SELECT 'archive', count(*) FROM loan_archive
UNION ALL SELECT 'parent+children', count(*) FROM loan;

\echo '--- 9. audit log'
SELECT action, actor, details FROM audit_log ORDER BY log_id;

\echo '--- 10. views'
SELECT loan_id, member, title, branch, due_on, days_overdue, fee_so_far FROM v_current_loans ORDER BY loan_id;
REFRESH MATERIALIZED VIEW mv_title_popularity;
SELECT title, category, nb_copies, nb_loans, rank_in_category FROM mv_title_popularity ORDER BY nb_loans DESC, title LIMIT 5;
ROLLBACK;

-- ----------------------------------------------------------------- security
\echo '=== SECURITY (each block runs as a different login) ==='
SET ROLE ali;
\echo '--- ali (member 1, app_read): sees only his own loans'
SELECT loan_id, member_id FROM loan ORDER BY 1;
SELECT member_id, full_name FROM member;
SELECT loan_id, member FROM v_current_loans;       -- view respects RLS (security_invoker)
\echo '--- ali: cannot write, cannot borrow, cannot read audit_log'
INSERT INTO loan (member_id, copy_id, due_on) VALUES (1, 4, CURRENT_DATE + 7);
SELECT borrow_book(1, 4);
SELECT * FROM audit_log;
RESET ROLE;

SET ROLE staff1;
\echo '--- staff1 (app_write): sees all loans, can borrow via the function, no direct DML on loan'
SELECT count(*) AS visible_loans FROM loan;
BEGIN; SELECT borrow_book(8, 4) AS loan_id; ROLLBACK;
DELETE FROM loan;
CALL archive_returned_loans(30, NULL);
RESET ROLE;

SET ROLE admin1;
\echo '--- admin1 (app_admin): sees all, reads audit log, cannot tamper with it'
SELECT count(*) AS visible_loans FROM loan;
SELECT count(*) AS audit_rows FROM audit_log;
DELETE FROM audit_log;
RESET ROLE;

\echo '--- extra: no-membership role cannot call the helper functions (EXECUTE revoked from PUBLIC)'
CREATE ROLE zz_nobody NOLOGIN;
SET ROLE zz_nobody;
SELECT fn_late_fee(1);                 -- permission denied for function
SELECT fn_member_open_loans(1);        -- permission denied for function
RESET ROLE;
DROP ROLE zz_nobody;

\echo '--- extra: admin1 can archive, but cannot forge audit rows'
BEGIN;
SET ROLE admin1;
CALL archive_returned_loans(30, NULL);                                -- o_moved = 2
INSERT INTO audit_log (action) VALUES ('FORGED');                     -- permission denied
RESET ROLE;
\echo '--- extra: after archiving, ali still sees HIS archived loan through the parent table (RLS on the child)'
SET ROLE ali;
SELECT loan_id, member_id FROM loan ORDER BY 1;                       -- loans 1 (open) and 4 (archived)
RESET ROLE;
ROLLBACK;

\echo '--- extra: staff1 registers a member; audit actor = real login (SET SESSION AUTHORIZATION changes session_user too)'
BEGIN;
SET SESSION AUTHORIZATION staff1;
INSERT INTO member (full_name, email) VALUES ('New Member', 'new@mail.dz') RETURNING member_id;   -- 9
SELECT borrow_book(8, 4);
RESET SESSION AUTHORIZATION;
SELECT action, actor FROM audit_log;                                  -- LOAN_CREATED | staff1
ROLLBACK;
