-- 02_schema.sql

-- 1) branch: a library branch
CREATE TABLE branch (
    branch_id  INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name       TEXT NOT NULL UNIQUE,
    address    address_t
);

-- 2) category: a book category
CREATE TABLE category (
    category_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name        TEXT NOT NULL UNIQUE
);

-- 3) title: a book (not a physical copy)
CREATE TABLE title (
    title_id       INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    isbn           TEXT NOT NULL UNIQUE,
    name           TEXT NOT NULL,
    authors        TEXT[] NOT NULL,
    published_year INT CHECK (published_year BETWEEN 1400 AND 2100),
    category_id    INT NOT NULL REFERENCES category(category_id)
);

-- 4) member: a person who borrows books
CREATE TABLE member (
    member_id  INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    full_name  TEXT NOT NULL,
    email      TEXT NOT NULL UNIQUE,
    address    address_t,
    joined_on  DATE NOT NULL DEFAULT CURRENT_DATE,
    status     TEXT NOT NULL DEFAULT 'active'
               CHECK (status IN ('active', 'suspended')),
    db_user    TEXT UNIQUE   -- PostgreSQL login of the member (used by row-level security)
);

-- 5) copy: a physical copy of a title, held in one branch
CREATE TABLE copy (
    copy_id    INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title_id   INT NOT NULL REFERENCES title(title_id),
    branch_id  INT NOT NULL REFERENCES branch(branch_id),
    status     TEXT NOT NULL DEFAULT 'available'
               CHECK (status IN ('available', 'borrowed', 'lost'))
);

-- 6) loan: a member borrows a copy
CREATE TABLE loan (
    loan_id      INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    member_id    INT NOT NULL REFERENCES member(member_id),
    copy_id      INT NOT NULL REFERENCES copy(copy_id),
    borrowed_on  DATE NOT NULL DEFAULT CURRENT_DATE,
    due_on       DATE NOT NULL,
    returned_on  DATE,
    CHECK (due_on >= borrowed_on),
    CHECK (returned_on IS NULL OR returned_on >= borrowed_on)
);

-- Last line of defence against double booking: a copy can have at most ONE open loan.
CREATE UNIQUE INDEX uq_loan_one_open_per_copy ON loan (copy_id) WHERE returned_on IS NULL;
CREATE INDEX idx_loan_member ON loan (member_id);

-- 7) loan_archive: old finished loans (INHERITS loan = same columns)
CREATE TABLE loan_archive (
    archived_on DATE NOT NULL DEFAULT CURRENT_DATE
) INHERITS (loan);

-- 8) audit_log: history of what happened
CREATE TABLE audit_log (
    log_id      INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event_time  TIMESTAMP NOT NULL DEFAULT now(),
    actor       TEXT NOT NULL DEFAULT session_user,
    action      TEXT NOT NULL,
    details     TEXT
);
