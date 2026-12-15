-- 03_seed.sql : small hand-written reference data

-- Categories (ids 1..5)
INSERT INTO category (name) VALUES
  ('Science'), ('History'), ('Literature'), ('Computer Science'), ('Children');

-- Branches (ids 1..3)
INSERT INTO branch (name, address) VALUES
  ('Main',  ROW('Rue 5 Novembre', 'Constantine', '25000')),
  ('East',  ROW('Cite Daksi',     'Constantine', '25001')),
  ('West',  ROW('El Khroub',      'Constantine', '25100'));

-- Titles (ids 1..10)
INSERT INTO title (isbn, name, authors, published_year, category_id) VALUES
  ('978-001', 'Physics 101',       ARRAY['Newton','Einstein'],        2020, 1),
  ('978-002', 'Chemistry Basics',  ARRAY['Lavoisier'],                2018, 1),
  ('978-003', 'World History',     ARRAY['Smith'],                    2015, 2),
  ('978-004', 'Ancient Rome',      ARRAY['Gibbon'],                   2010, 2),
  ('978-005', 'The Stranger',      ARRAY['Camus'],                    1942, 3),
  ('978-006', 'Les Miserables',    ARRAY['Hugo'],                     1862, 3),
  ('978-007', 'Database Systems',  ARRAY['Elmasri','Navathe'],        2016, 4),
  ('978-008', 'Learning SQL',      ARRAY['Beaulieu'],                 2020, 4),
  ('978-009', 'Fairy Tales',       ARRAY['Grimm','Andersen'],         1990, 5),
  ('978-010', 'The Little Prince', ARRAY['Saint-Exupery'],            1943, 5);

-- Members (ids 1..8)
INSERT INTO member (full_name, email, address) VALUES
  ('Ali Benali',     'ali@mail.dz',    ROW('Rue 1', 'Constantine', '25000')),
  ('Sara Haddad',    'sara@mail.dz',   ROW('Rue 2', 'Constantine', '25000')),
  ('Omar Khelifi',   'omar@mail.dz',   NULL),
  ('Lina Mansouri',  'lina@mail.dz',   ROW('Rue 4', 'El Khroub',   '25100')),
  ('Yacine Boudiaf', 'yacine@mail.dz', NULL),
  ('Nadia Cherif',   'nadia@mail.dz',  ROW('Rue 6', 'Constantine', '25001')),
  ('Karim Zerrouki', 'karim@mail.dz',  NULL),
  ('Amel Rahmani',   'amel@mail.dz',   NULL);

-- Copies (ids 1..20): (title_id, branch_id)
INSERT INTO copy (title_id, branch_id) VALUES
  (1,1),(1,2),(2,1),(3,1),(3,3),(4,2),(5,1),(5,2),(6,3),(7,1),
  (7,1),(7,2),(8,1),(8,3),(9,2),(9,3),(10,1),(10,2),(10,3),(2,3);

-- Loans: 3 open (returned_on is NULL) + 2 returned
INSERT INTO loan (member_id, copy_id, borrowed_on, due_on, returned_on) VALUES
  (1, 1, '2026-11-20', '2026-12-04', NULL),
  (2, 2, '2026-11-25', '2026-12-09', NULL),
  (3, 3, '2026-11-28', '2026-12-12', NULL),
  (1, 4, '2026-10-01', '2026-10-15', '2026-10-12'),
  (4, 5, '2026-10-05', '2026-10-19', '2026-10-25');

-- The 3 copies with open loans are marked borrowed
UPDATE copy SET status = 'borrowed' WHERE copy_id IN (1, 2, 3);