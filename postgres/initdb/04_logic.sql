-- 04_logic.sql : PL/pgSQL business logic
-- Functions : fn_late_fee, fn_member_open_loans, borrow_book (critical operation)
-- Triggers  : trg_loan_before_ins (validation), trg_loan_after (derived state + audit)
-- Procedures: return_book, archive_returned_loans

-- ---------------------------------------------------------------------------
-- Function 1: derived value = late fee of a loan (0.50 DA per late day)
--   works for open loans (late "so far") and returned loans.
--   Queries `loan` WITHOUT ONLY, so archived loans are found too.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_late_fee(p_loan_id INT, p_rate NUMERIC DEFAULT 0.50)
RETURNS NUMERIC
LANGUAGE plpgsql STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
    v_due      DATE;
    v_returned DATE;
BEGIN
    SELECT due_on, returned_on INTO v_due, v_returned
    FROM loan WHERE loan_id = p_loan_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Loan % does not exist', p_loan_id USING ERRCODE = 'no_data_found';
    END IF;

    RETURN GREATEST(COALESCE(v_returned, CURRENT_DATE) - v_due, 0) * p_rate;
END;
$$;

-- ---------------------------------------------------------------------------
-- Function 2: number of open (not yet returned) loans of a member
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_member_open_loans(p_member_id INT)
RETURNS INT
LANGUAGE plpgsql STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
    v_n INT;
BEGIN
    SELECT count(*) INTO v_n
    FROM ONLY loan
    WHERE member_id = p_member_id AND returned_on IS NULL;
    RETURN v_n;
END;
$$;

-- ---------------------------------------------------------------------------
-- Function 3 (CRITICAL OPERATION): borrow_book
--
-- Anomaly prevented : "double booking" = lost update / check-then-act race.
--   T1 and T2 both read copy.status = 'available', both insert a loan, and the
--   same physical copy is lent twice. The same race exists on the per-member
--   limit (2 concurrent borrows by one member could both see 4 open loans).
-- How               : pessimistic row locking (SELECT ... FOR UPDATE) under
--   READ COMMITTED. Locks are always taken in the same order (member, then
--   copy) => no deadlock. The second transaction BLOCKS on the copy row; when
--   the first commits, PostgreSQL re-reads the *new* version of the row
--   (status = 'borrowed') and the check fails cleanly.
-- Safety nets       : uq_loan_one_open_per_copy (partial unique index) and the
--   BEFORE INSERT trigger enforce the same rule for any other code path.
-- SECURITY DEFINER  : the app role only needs EXECUTE, not write access to tables.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION borrow_book(p_member_id INT, p_copy_id INT, p_days INT DEFAULT 14)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    c_max_loans CONSTANT INT := 5;
    v_member_status TEXT;
    v_copy_status   TEXT;
    v_loan_id       INT;
BEGIN
    IF p_days IS NULL OR p_days NOT BETWEEN 1 AND 60 THEN
        RAISE EXCEPTION 'Loan duration must be between 1 and 60 days (got %)', p_days
            USING ERRCODE = 'invalid_parameter_value';
    END IF;

    -- 1) lock the member row (serialises concurrent borrows of the same member)
    SELECT status INTO v_member_status
    FROM member WHERE member_id = p_member_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Member % does not exist', p_member_id USING ERRCODE = 'no_data_found';
    END IF;
    IF v_member_status <> 'active' THEN
        RAISE EXCEPTION 'Member % is % and cannot borrow', p_member_id, v_member_status
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    -- 2) lock the copy row (serialises concurrent borrows of the same copy)
    SELECT status INTO v_copy_status
    FROM copy WHERE copy_id = p_copy_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Copy % does not exist', p_copy_id USING ERRCODE = 'no_data_found';
    END IF;
    IF v_copy_status <> 'available' THEN
        RAISE EXCEPTION 'Copy % is not available (status: %)', p_copy_id, v_copy_status
            USING ERRCODE = 'object_not_in_prerequisite_state';
    END IF;

    -- 3) business rule: max open loans per member (safe: member row is locked)
    IF fn_member_open_loans(p_member_id) >= c_max_loans THEN
        RAISE EXCEPTION 'Member % already has % open loans (maximum)', p_member_id, c_max_loans
            USING ERRCODE = 'program_limit_exceeded';
    END IF;

    -- 4) create the loan; the AFTER trigger flips copy.status and writes the audit row
    INSERT INTO loan (member_id, copy_id, due_on)
    VALUES (p_member_id, p_copy_id, CURRENT_DATE + p_days)
    RETURNING loan_id INTO v_loan_id;

    RETURN v_loan_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- Trigger function 1 (BEFORE INSERT on loan): validation + default derived value
--   Protects every code path, even a direct INSERT INTO loan.
--   * OPEN loan (returned_on IS NULL): member must be active and the copy available
--     (both rows are locked, same order as borrow_book: member -> copy).
--   * Already-RETURNED loan (returned_on given): this is history (data import, bulk load
--     with generate_series). It does not occupy a copy, so no availability check and no
--     lock; the CHECK constraints (returned_on >= borrowed_on) still apply.
--     The value of returned_on is NEVER overwritten.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_loan_before_ins()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_member_status TEXT;
    v_copy_status   TEXT;
BEGIN
    -- derived values when the caller does not provide them
    NEW.borrowed_on := COALESCE(NEW.borrowed_on, CURRENT_DATE);
    IF NEW.due_on IS NULL THEN
        NEW.due_on := NEW.borrowed_on + 14;
    END IF;

    IF NEW.returned_on IS NULL THEN          -- open loan => business rules apply
        SELECT status INTO v_member_status FROM member WHERE member_id = NEW.member_id FOR UPDATE;
        IF v_member_status IS DISTINCT FROM 'active' THEN
            RAISE EXCEPTION 'Member % is not active (%)', NEW.member_id, COALESCE(v_member_status, 'unknown')
                USING ERRCODE = 'insufficient_privilege';
        END IF;

        SELECT status INTO v_copy_status FROM copy WHERE copy_id = NEW.copy_id FOR UPDATE;
        IF v_copy_status IS DISTINCT FROM 'available' THEN
            RAISE EXCEPTION 'Copy % is not available (%)', NEW.copy_id, COALESCE(v_copy_status, 'unknown')
                USING ERRCODE = 'object_not_in_prerequisite_state';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER loan_before_ins
    BEFORE INSERT ON loan
    FOR EACH ROW EXECUTE FUNCTION trg_loan_before_ins();

-- ---------------------------------------------------------------------------
-- Trigger function 2 (AFTER INSERT/UPDATE on loan): keep copy.status in sync + audit
--   (an INSERT of an already-returned historical loan changes nothing and is not audited)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_loan_after()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.returned_on IS NOT NULL THEN
            RETURN NULL;
        END IF;
        UPDATE copy SET status = 'borrowed' WHERE copy_id = NEW.copy_id;
        INSERT INTO audit_log (action, details)
        VALUES ('LOAN_CREATED',
                format('loan=%s member=%s copy=%s due=%s', NEW.loan_id, NEW.member_id, NEW.copy_id, NEW.due_on));

    ELSIF TG_OP = 'UPDATE'
          AND OLD.returned_on IS NULL AND NEW.returned_on IS NOT NULL THEN
        UPDATE copy SET status = 'available'
        WHERE copy_id = NEW.copy_id AND status = 'borrowed';
        INSERT INTO audit_log (action, details)
        VALUES ('LOAN_RETURNED',
                format('loan=%s copy=%s returned=%s late_fee=%s DA',
                       NEW.loan_id, NEW.copy_id, NEW.returned_on, fn_late_fee(NEW.loan_id)));

    ELSIF TG_OP = 'DELETE' THEN
        IF OLD.returned_on IS NULL THEN
            UPDATE copy SET status = 'available'
            WHERE copy_id = OLD.copy_id AND status = 'borrowed';
            INSERT INTO audit_log (action, details)
            VALUES ('LOAN_DELETED_OPEN', format('loan=%s copy=%s', OLD.loan_id, OLD.copy_id));
        END IF;
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER loan_after
    AFTER INSERT OR UPDATE OR DELETE ON loan
    FOR EACH ROW EXECUTE FUNCTION trg_loan_after();

-- ---------------------------------------------------------------------------
-- Procedure 1: return_book — business operation, returns the late fee
--   CALL return_book(1);   or   CALL return_book(1, DATE '2026-12-10', NULL);
-- ---------------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE return_book(
    p_loan_id     INT,
    p_returned_on DATE    DEFAULT CURRENT_DATE,
    INOUT o_fee   NUMERIC DEFAULT NULL)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_returned DATE;
BEGIN
    -- lock the loan: two simultaneous returns of the same loan cannot both succeed
    SELECT returned_on INTO v_returned FROM ONLY loan WHERE loan_id = p_loan_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Loan % does not exist (or is archived)', p_loan_id
            USING ERRCODE = 'no_data_found';
    END IF;
    IF v_returned IS NOT NULL THEN
        RAISE EXCEPTION 'Loan % was already returned on %', p_loan_id, v_returned
            USING ERRCODE = 'object_not_in_prerequisite_state';
    END IF;

    UPDATE loan SET returned_on = p_returned_on WHERE loan_id = p_loan_id;  -- CHECK rejects dates < borrowed_on
    o_fee := fn_late_fee(p_loan_id);
END;
$$;

-- ---------------------------------------------------------------------------
-- Procedure 2: archive_returned_loans — moves old returned loans to loan_archive
--   (uses the inheritance hierarchy: loan_archive INHERITS loan)
--   CALL archive_returned_loans(90, NULL);
-- ---------------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE archive_returned_loans(
    p_older_than_days INT DEFAULT 90,
    INOUT o_moved     INT DEFAULT NULL)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF p_older_than_days IS NULL OR p_older_than_days < 0 THEN
        RAISE EXCEPTION 'p_older_than_days must be >= 0' USING ERRCODE = 'invalid_parameter_value';
    END IF;

    WITH moved AS (
        DELETE FROM ONLY loan
        WHERE returned_on IS NOT NULL
          AND returned_on < CURRENT_DATE - p_older_than_days
        RETURNING loan_id, member_id, copy_id, borrowed_on, due_on, returned_on
    )
    INSERT INTO loan_archive (loan_id, member_id, copy_id, borrowed_on, due_on, returned_on)
    SELECT loan_id, member_id, copy_id, borrowed_on, due_on, returned_on FROM moved;

    GET DIAGNOSTICS o_moved = ROW_COUNT;

    INSERT INTO audit_log (action, details)
    VALUES ('LOANS_ARCHIVED', format('%s loan(s) older than %s days', o_moved, p_older_than_days));
END;
$$;

-- default PUBLIC execute right is removed here; grants are given in 06_security.sql
REVOKE ALL ON FUNCTION borrow_book(INT, INT, INT)          FROM PUBLIC;
REVOKE ALL ON FUNCTION fn_late_fee(INT, NUMERIC)           FROM PUBLIC;
REVOKE ALL ON FUNCTION fn_member_open_loans(INT)           FROM PUBLIC;
REVOKE ALL ON PROCEDURE return_book(INT, DATE, NUMERIC)   FROM PUBLIC;
REVOKE ALL ON PROCEDURE archive_returned_loans(INT, INT)  FROM PUBLIC;
REVOKE ALL ON FUNCTION trg_loan_before_ins()               FROM PUBLIC;
REVOKE ALL ON FUNCTION trg_loan_after()                    FROM PUBLIC;
