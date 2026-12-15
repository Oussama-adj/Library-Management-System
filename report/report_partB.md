# Component B — MongoDB catalogue (Library Management System)

**Engine:** MongoDB 8 (`mongo:8`, service `mongo`, profile `doc` of the course `docker-compose.yml`, unchanged)
**Database:** `library_catalog` · **Part A link:** PostgreSQL `advdb` (title, category, member)

> **Status of the evidence.** The *Expected* values in §4 were first computed in Node.js from the seed generator
> (`mongo/tests/node_verify.js`, saved in `mongo/tests/expected_from_node.txt`) and then **confirmed on a real MongoDB 8.0.23**:
> every number matched. The real output is in `mongo/results/queries_output.txt` and `consistency_output.txt`.
> It was produced *without Docker* (see §6); run `./mongo/run.sh all` in the lab to regenerate it with the course containers.

## 1. Architecture

```
            docker compose --profile sql --profile doc up -d
   ┌─────────────────────────┐                     ┌──────────────────────────────┐
   │ PostgreSQL 18 (Part A)  │   shared keys       │ MongoDB 8 (Part B)           │
   │ title, category, copy,  │ ◄─────────────────► │ books · authors · reviews    │
   │ member, loan (ACID)     │  title_id, isbn,    │ (flexible catalogue, nested) │
   │ borrow_book, RLS …      │  category, member_id│                              │
   └─────────────────────────┘                     └──────────────────────────────┘
        transactional truth                              descriptive / read-mostly truth
```

The two stores are **independent containers with independent volumes**; Part B adds files only
(`mongo/`, `report/report_partB.md`) and does not modify any Part A file.

**Division of responsibility.** PostgreSQL owns everything that must be *correct under concurrency*:
members, physical copies, loans, availability, late fees. MongoDB owns the *descriptive catalogue*:
what a book is, who wrote it, in which editions, formats, languages and publishers it exists, how it is
classified, and what readers think of it.

## 2. Document model

| Collection | Docs | Purpose |
|---|---|---|
| `books` | 10,010 | catalogue card, one document per title |
| `authors` | 813 | author profiles |
| `reviews` | 51 | reader reviews (members 1..8 of PostgreSQL) |

### `books` (example, abridged)
```json
{ "_id": "978-007", "isbn": "978-007", "pg_title_id": 7, "title": "Database Systems",
  "authors":  [ {"author_id": "AUT-0008", "name": "Elmasri"}, {"author_id": "AUT-0009", "name": "Navathe"} ],
  "category": { "pg_category_id": 4, "name": "Computer Science" },
  "published_year": 2016, "language": "en", "tags": ["databases","sql","relational","textbook"],
  "editions": [ { "edition_no": 1, "year": 2016, "format": "print", "language": "en", "pages": 1272,
                  "isbn13": "979-1000000017", "publisher": {"name": "Meridian House", "country": "United States", "city": "Boston"} } ],
  "metadata": { "dewey": "005.74", "subjects": ["Database design","Relational model"], "reading_level": "adult", "awards": [] },
  "in_network": true, "added_on": "2022-…" }
```

### Embedding vs referencing — decisions
| Data | Choice | Reason |
|---|---|---|
| `editions[]` (with embedded `publisher`) | **embedded** array | always read with the book; bounded (1–4 per book); never queried alone; one read returns the whole card |
| `category` | **embedded** (id + name) | tiny, read-only, same ids/names as PostgreSQL |
| `tags[]`, `metadata` | **embedded** | belong to one book; arrays are indexed (multikey) |
| `authors[]` | **extended reference** `{author_id, name}` | the profile (bio, nationality…) lives once in `authors`; the name snapshot avoids a lookup on every catalogue page |
| `reviews` | **referenced** (`book_id`, `member_id`) | unbounded growth, written independently, queried by member or by book |
| copies, loans, availability | **stay in PostgreSQL** | volatile, transactional, constrained by FKs, protected by `borrow_book` — duplicating them would create inconsistency |

The only deliberate duplication is the author name snapshot and the publisher sub-document in each edition
(rarely changing text, read on every card). Everything volatile is stored once, in PostgreSQL.

### Link with PostgreSQL
| MongoDB | PostgreSQL | Rule |
|---|---|---|
| `books.pg_title_id` | `title.title_id` | present **iff** `in_network = true`; unique partial index |
| `books.isbn` / `_id` | `title.isbn` | identical for the 10 owned titles |
| `books.title`, `published_year`, `authors[].name` (order), `category` | `title.name`, `published_year`, `authors[]`, `category` | identical (verified by `tests/check_consistency.sh`) |
| `reviews.member_id` | `member.member_id` | must exist in PostgreSQL (no FK in MongoDB → checked by script) |

The 10 titles that exist in PostgreSQL are hand-written to match `03_seed.sql`. The other 10,000 titles are a
*union catalogue* (books the library could acquire): `in_network = false`, no `pg_title_id`, so the two
databases never contradict each other.

### Validation and indexes
`$jsonSchema` validators (`validationAction: error`) reproduce the SQL rules (e.g. `published_year` 1400–2100) and add
document-specific ones (`rating` 1–5 integer, `isbn13` pattern, `format` enum, `uniqueItems` on tags). Indexes:
unique partial `pg_title_id`; `{category.name, published_year}`; multikey `tags`; multikey `authors.author_id`;
multikey `{editions.language, editions.publisher.country}`; unique `{book_id, member_id}` on reviews.

## 3. Access patterns
| # | Pattern | Frequency | Served by |
|---|---|---|---|
| P1 | open a catalogue card (title, authors, editions, subjects) | very high, read | one `findOne` on `_id` |
| P2 | browse by category / year | high | `{category.name, published_year}` index |
| P3 | search by tag / language / publisher country | high | multikey indexes, `$elemMatch` |
| P4 | collection-development statistics | low, heavy | aggregation pipeline |
| P5 | ratings per title / category | medium | `$lookup` + window function |

## 4. The seven queries
Run all: `./mongo/run.sh queries` · single file: `docker exec advdb-mongo mongosh --quiet -u student -p student --authenticationDatabase admin --file /tmp/partb/scripts/queries/q1_basic_find.js`
(after `docker cp mongo/. advdb-mongo:/tmp/partb`).

| Query | File | Type | Library use | *Expected* (from Node, not Mongo) |
|---|---|---|---|---|
| Q1 | `q1_basic_find.js` | basic find, projection, findOne | OPAC browse / open a card | 10 owned titles (ids 1–10); `_id 978-007` → *Database Systems* |
| Q2 | `q2_filtering.js` | `$gte`, sort, limit, explain | recent CS books; acquisition wish-list | owned CS ≥ 2015: *Database Systems* (2016), *Learning SQL* (2020); catalogue CS ≥ 2020 not owned: **235** |
| Q3 | `q3_nested_document.js` | dot notation vs `$elemMatch`, positional projection | Arabic editions from Algerian publishers | dot-notation **1866** vs `$elemMatch` **1711**; owned: 7 titles (Physics 101, World History, The Stranger, Les Miserables, Learning SQL, Fairy Tales, The Little Prince) |
| Q4 | `q4_array_queries.js` | `$all`, `$size`, array of sub-docs, `$in` | subject search, co-authors | `$all[databases,sql]`: **362** (owned: Database Systems, Learning SQL); 2 authors: Physics 101, Database Systems, Fairy Tales; Hugo → Les Miserables |
| Q5 | `q5_aggregation_category_stats.js` | `$unwind`, `$group`, `$project`, `$sort` | category report | CS 2471 books / 4462 editions / avg 670.0 pages / 12 publishers; Literature 2575 / 4658 / 376.0; Science 1973 / 3567 / 473.6; History 1481 / 2670 / 586.6; Children 1510 / 2705 / 94.1 |
| Q6 | `q6_aggregation_lookup_ranking.js` | `$lookup`, `$setWindowFields` | best-rated title per category | e.g. Science rank 1 *Physics 101* 4.60 (5 reviews); CS rank 1 *Learning SQL* 4.80 |
| Q7 | `q7_aggregation_top_authors.js` | `$unwind`, `$group`, `$lookup` (resolve reference) | most prolific authors | AUT-0195 Asma Benali = 37 books; AUT-0278 Meriem Kowalski = 33; AUT-0611 Bilal Benali = 33; … |

Full expected listing: `mongo/tests/expected_from_node.txt`. `$round` in MongoDB rounds half-to-even, so the last
decimal of a rounded average can differ from the unrounded Node value.

### Aggregation explanation (Q5)
`$unwind: "$editions"` turns each book with *n* editions into *n* rows so that edition-level facts (pages, publisher)
can be grouped; `$group` by `category.name` computes `$sum` (editions), `$avg` (pages) and uses `$addToSet` to count
**distinct** books and publishers (needed because after `$unwind` a book appears once per edition); `$project` converts the sets
into sizes and rounds the average; `$sort` orders categories by size. In SQL this needs a join of five tables and a
`COUNT(DISTINCT …)`; here the data is already in the document.

## 5. Technical justification
**Access pattern.** The catalogue is read far more often than it is written, and almost every read asks for *one title with
everything about it*: authors, editions in several formats and languages, publishers, subjects, tags. Searches filter inside those
nested structures ("an Arabic edition from an Algerian publisher", "tagged *databases* and *sql*"). Its shape also varies
between books — an audiobook has no page count, an award is rare, a translation has a different publisher.

**Why MongoDB fits.** A catalogue card is naturally one hierarchical document. Embedding `editions`, `publisher`, `tags` and
`metadata` lets the application fetch the whole card with a single indexed read and no join, while multikey indexes make array
and nested conditions fast. `$elemMatch` expresses "one edition satisfying several conditions" directly. Schema validation
(`$jsonSchema`) keeps the flexibility under control, and new attributes (e.g. a *cover URL*) need no migration. Reviews, which grow
without bound, are referenced rather than embedded, and author profiles are shared through an extended reference.

**What PostgreSQL alone would lose.** The same card would be spread over at least six tables (`title`, `author`, `title_author`,
`edition`, `publisher`, `tag`/`title_tag`), so each page view costs a multi-way join and each new attribute costs an
`ALTER TABLE` and a migration. PostgreSQL arrays and JSONB could store part of it, but then the model is a document model living
inside a relational engine, without per-collection validation and with less natural nested-array querying.

**What we deliberately keep in PostgreSQL.** Loans, copies and availability need ACID transactions, foreign keys, row locks and
row-level security (`borrow_book`, Part A). MongoDB has no foreign keys between collections, so the relational and document sides
are linked by shared keys (`pg_title_id`, `isbn`, `member_id`) and the consistency script checks them. This is the polyglot trade-off:
the catalogue gains flexibility and read speed, and we accept manual referential integrity and one extra service to operate.

## 6. Testing — what was executed
Environment of the last validation: **MongoDB 8.0.23** (conda-forge build, auth enabled, user `student`) and **PostgreSQL 16** built from the
corrected Part A scripts. The course Docker images (`mongo:8`, `postgres:18`) were **not** available there, so the Docker commands
(`run.sh`, `docker cp`, `docker exec`) are untested; the scripts themselves ran unchanged.

| Check | Status |
|---|---|
| Seed generator: 10,874 documents, reproducible (fixed PRNG seed); owned books identical to `03_seed.sql`; schema rules; references; unique ISBN-13 | ✅ `node mongo/tests/node_verify.js` |
| `00_reset`, `01_schema`, `02_seed` on MongoDB (authors 813, books 10,010, reviews 51; seed ≈ 5 s) | ✅ executed |
| `tests/check_mongo.js` (validators reject bad data with code 121, unique indexes reject duplicates with code 11000, references, indexes) | ✅ 17 PASS, 0 FAIL |
| Seven queries run without error and return the expected values (235 · 1866 vs 1711 · 362 · Q5 · Q6 · Q7) | ✅ executed, identical to the Node values |
| Index use (`explain`): Q2b, Q3, Q4a, Q1a use `IXSCAN`; Q1b reads 1 document by `_id`; **Q4c (`authors.name`) is a `COLLSCAN` of 10,010 documents** (no index on the name; acceptable at this size) | ✅ measured |
| PostgreSQL ↔ MongoDB consistency on live databases (10 titles, members of reviews, 8 tables) | ✅ executed; negative control: a modified year in MongoDB makes it **FAIL** |
| Part A files unchanged by Part B (checksums) | ✅ `mongo/tests/check_part_a_untouched.sh` (negative control tested) |
| Same containers via Docker (`./mongo/run.sh all`), rebuild with `down -v` | ⏳ **not executed** — run it in the lab before submitting |
