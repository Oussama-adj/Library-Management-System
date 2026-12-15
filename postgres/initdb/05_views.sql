-- 05_views.sql

-- ---------------------------------------------------------------------------
-- View: open loans with who/what/where, days overdue and the fee accrued so far.
-- security_invoker = true  => the caller's privileges AND row-level security apply
-- (without it, a view runs with its owner's rights and would bypass RLS).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_current_loans
WITH (security_invoker = true) AS
SELECT  l.loan_id,
        m.member_id,
        m.full_name                       AS member,
        t.name                            AS title,
        array_to_string(t.authors, ', ')  AS authors,
        c.copy_id,
        b.name                            AS branch,
        l.borrowed_on,
        l.due_on,
        GREATEST(CURRENT_DATE - l.due_on, 0)          AS days_overdue,
        GREATEST(CURRENT_DATE - l.due_on, 0) * 0.50   AS fee_so_far
FROM ONLY loan l
JOIN member m ON m.member_id = l.member_id
JOIN copy   c ON c.copy_id   = l.copy_id
JOIN title  t ON t.title_id  = c.title_id
JOIN branch b ON b.branch_id = c.branch_id
WHERE l.returned_on IS NULL;

-- ---------------------------------------------------------------------------
-- Materialized view: popularity statistics per title (heavy aggregate, read often,
-- changes slowly => precomputed). Counts live loans AND archived loans
-- (loan without ONLY also scans loan_archive).
--   REFRESH MATERIALIZED VIEW CONCURRENTLY mv_title_popularity;  (needs the unique index)
-- ---------------------------------------------------------------------------
CREATE MATERIALIZED VIEW mv_title_popularity AS
SELECT  t.title_id,
        t.name                            AS title,
        cat.name                          AS category,
        count(DISTINCT c.copy_id)         AS nb_copies,
        count(l.loan_id)                  AS nb_loans,
        count(DISTINCT l.member_id)       AS nb_borrowers,
        max(l.borrowed_on)                AS last_borrowed_on,
        rank() OVER (PARTITION BY cat.name ORDER BY count(l.loan_id) DESC) AS rank_in_category
FROM title t
JOIN category cat   ON cat.category_id = t.category_id
LEFT JOIN copy c    ON c.title_id = t.title_id
LEFT JOIN loan l    ON l.copy_id  = c.copy_id
GROUP BY t.title_id, t.name, cat.name
WITH DATA;

CREATE UNIQUE INDEX uq_mv_title_popularity ON mv_title_popularity (title_id);
