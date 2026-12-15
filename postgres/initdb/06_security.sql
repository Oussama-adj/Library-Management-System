-- 06_security.sql : roles, GRANT/REVOKE, row-level security

-- ---------------------------------------------------------------------------
-- 1) Group roles (NOLOGIN) — privileges are granted to these, never to people
--      app_read  : catalogue + (RLS-restricted) own data   -> members / read-only apps
--      app_write : staff; read everything, operate through borrow_book / return_book
--      app_admin : everything, incl. audit log and archiving
-- ---------------------------------------------------------------------------
-- (DO block: re-runnable even if the roles already exist; roles are cluster-wide, they
--  survive DROP DATABASE. With `docker compose down -v` everything is recreated anyway.)
DO $$
DECLARE r TEXT;
BEGIN
    FOREACH r IN ARRAY ARRAY['app_read','app_write','app_admin','ali','sara','staff1','admin1'] LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('CREATE ROLE %I', r);
        END IF;
    END LOOP;
END $$;

ALTER ROLE app_read  NOLOGIN;
ALTER ROLE app_write NOLOGIN;
ALTER ROLE app_admin NOLOGIN;
GRANT app_read  TO app_write;      -- staff  inherit the read rights
GRANT app_write TO app_admin;      -- admins inherit the staff rights

-- demo login roles (passwords are for the lab only)
ALTER ROLE ali    LOGIN PASSWORD 'ali';      GRANT app_read  TO ali;      -- member 1
ALTER ROLE sara   LOGIN PASSWORD 'sara';     GRANT app_read  TO sara;     -- member 2
ALTER ROLE staff1 LOGIN PASSWORD 'staff1';   GRANT app_write TO staff1;
ALTER ROLE admin1 LOGIN PASSWORD 'admin1';   GRANT app_admin TO admin1;

UPDATE member SET db_user = 'ali'  WHERE member_id = 1;
UPDATE member SET db_user = 'sara' WHERE member_id = 2;

-- ---------------------------------------------------------------------------
-- 2) GRANT / REVOKE (least privilege)
-- ---------------------------------------------------------------------------
REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;

-- app_read: read-only
GRANT SELECT ON branch, category, title, copy,
                member, loan, loan_archive,            -- the last three are filtered by RLS
                v_current_loans, mv_title_popularity
      TO app_read;

-- app_write: no direct DML on loan/copy; all changes go through the API routines
GRANT EXECUTE ON FUNCTION  borrow_book(INT, INT, INT)         TO app_write;
GRANT EXECUTE ON PROCEDURE return_book(INT, DATE, NUMERIC)    TO app_write;
GRANT EXECUTE ON FUNCTION  fn_late_fee(INT, NUMERIC)          TO app_read;
GRANT EXECUTE ON FUNCTION  fn_member_open_loans(INT)          TO app_write;
GRANT INSERT, UPDATE ON member TO app_write;                  -- register / suspend members
GRANT USAGE ON SEQUENCE member_member_id_seq TO app_write;

-- app_admin: full control of data + audit log + archiving
GRANT ALL ON ALL TABLES IN SCHEMA public TO app_admin;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO app_admin;
GRANT EXECUTE ON PROCEDURE archive_returned_loans(INT, INT)   TO app_admin;
-- audit_log: append-only. Rows are written ONLY by the SECURITY DEFINER routines/triggers
-- (they run as the owner). No application role may INSERT/UPDATE/DELETE/TRUNCATE it
-- directly, otherwise an admin could forge or erase audit evidence. Admin may read it.
REVOKE ALL ON audit_log FROM app_admin;
GRANT SELECT ON audit_log TO app_admin;

-- ---------------------------------------------------------------------------
-- 3) Row-level security
--    A member is identified by member.db_user = current_user. The loan policies look the
--    member up with a sub-select; that sub-select is itself filtered by member_own
--    (which does not refer to loan), so there is no recursion.
-- ---------------------------------------------------------------------------
ALTER TABLE loan         ENABLE ROW LEVEL SECURITY;
ALTER TABLE loan_archive ENABLE ROW LEVEL SECURITY;
ALTER TABLE member       ENABLE ROW LEVEL SECURITY;

-- a member sees only his own loans / his own member row
CREATE POLICY member_own       ON member       FOR SELECT TO app_read USING (db_user = current_user);
CREATE POLICY loan_own         ON loan         FOR SELECT TO app_read
       USING (member_id IN (SELECT member_id FROM member WHERE db_user = current_user));
CREATE POLICY loan_archive_own ON loan_archive FOR SELECT TO app_read
       USING (member_id IN (SELECT member_id FROM member WHERE db_user = current_user));

-- staff and admins see every row (permissive policies are OR-ed together)
CREATE POLICY loan_staff         ON loan         FOR SELECT TO app_write USING (true);
CREATE POLICY loan_archive_staff ON loan_archive FOR SELECT TO app_write USING (true);
CREATE POLICY member_staff       ON member       FOR ALL    TO app_write USING (true) WITH CHECK (true);
CREATE POLICY loan_admin         ON loan         FOR ALL    TO app_admin USING (true) WITH CHECK (true);
CREATE POLICY loan_archive_admin ON loan_archive FOR ALL    TO app_admin USING (true) WITH CHECK (true);

-- NB: the table owner (the superuser that ran the init scripts) bypasses RLS, which is
-- why SECURITY DEFINER routines can do their work. Application logins never own tables.
