// node_verify.js : OFFLINE verification of the seed generator (no MongoDB needed).
//   node mongo/tests/node_verify.js
// 1. runs 02_seed.js inside a stub `db`  2. checks it against the real PostgreSQL seed (03_seed.sql)
// 3. re-implements the validator rules and the integrity rules  4. prints the EXPECTED query results.
// NOTE: expected values are computed in JavaScript, they are NOT MongoDB output.
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..", "..");
const seedSrc = fs.readFileSync(path.join(root, "mongo", "scripts", "02_seed.js"), "utf8");
const pgSeed  = fs.readFileSync(path.join(root, "postgres", "initdb", "03_seed.sql"), "utf8");

// ---------------- run the seed in a stub
const store = { books: [], authors: [], reviews: [] };
const coll = n => ({ insertMany(d) { store[n].push(...d); }, countDocuments(q) { return q ? store[n].filter(x => x.in_network === q.in_network).length : store[n].length; } });
const lib = { books: coll("books"), authors: coll("authors"), reviews: coll("reviews") };
let out = [];
vm.runInNewContext(seedSrc, { db: { getSiblingDB: () => lib }, print: s => out.push(s), quit: () => { throw new Error("seed refused to run"); } });
console.log("seed output:", out.join(" | "));

let fails = 0;
const check = (ok, msg) => { console.log((ok ? "PASS  " : "FAIL  ") + msg); if (!ok) fails++; };
const { books, authors, reviews } = store;

// ---------------- parse PostgreSQL seed (Part A, read-only)
const catNames = [...pgSeed.match(/INSERT INTO category \(name\) VALUES\s*([\s\S]*?);/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
const titleBlock = pgSeed.match(/INSERT INTO title[\s\S]*?VALUES([\s\S]*?);/)[1];
const pgTitles = [...titleBlock.matchAll(/\('([^']+)',\s*'([^']+)',\s*ARRAY\[([^\]]*)\],\s*(\d+),\s*(\d+)\)/g)].map((m, i) => ({
  title_id: i + 1, isbn: m[1], name: m[2], authors: [...m[3].matchAll(/'([^']+)'/g)].map(x => x[1]), year: +m[4], category: catNames[+m[5] - 1] }));
const memberCount = (pgSeed.match(/INSERT INTO member[\s\S]*?VALUES([\s\S]*?);/)[1].match(/^\s*\('/gm) || []).length;
check(pgTitles.length === 10 && catNames.length === 5 && memberCount === 8, "parsed PostgreSQL seed: 10 titles, 5 categories, 8 members");

// ---------------- consistency with PostgreSQL
const owned = books.filter(b => b.in_network).sort((a, b) => a.pg_title_id - b.pg_title_id);
check(owned.length === 10, "10 owned books in Mongo");
check(pgTitles.every((t, i) => { const b = owned[i];
  return b && b.pg_title_id === t.title_id && b.isbn === t.isbn && b.title === t.name && b.published_year === t.year &&
         b.category.name === t.category && b.category.pg_category_id === catNames.indexOf(t.category) + 1 &&
         JSON.stringify(b.authors.map(a => a.name)) === JSON.stringify(t.authors); }),
  "owned books == PostgreSQL titles (id, isbn, name, year, category id+name, authors in order)");
check(reviews.every(r => r.member_id >= 1 && r.member_id <= memberCount), "every review.member_id exists in PostgreSQL member (1.." + memberCount + ")");
check(books.every(b => b.in_network === (b.pg_title_id !== undefined)), "in_network <=> pg_title_id present");

// ---------------- integrity inside Mongo
const authorIds = new Set(authors.map(a => a._id));
check(new Set(authors.map(a => a._id)).size === authors.length, "author _id unique");
check(new Set(books.map(b => b._id)).size === books.length, "book _id unique");
check(books.every(b => b.authors.every(a => authorIds.has(a.author_id) && authors.find(x => x._id === a.author_id).name === a.name)), "every authors[].author_id exists and name snapshot matches");
const bookIds = new Set(books.map(b => b._id));
check(reviews.every(r => bookIds.has(r.book_id)), "every review.book_id exists in books");
check(new Set(reviews.map(r => r.book_id + "|" + r.member_id)).size === reviews.length, "one review per (book, member)");
const allIsbn13 = books.flatMap(b => b.editions.map(e => e.isbn13));
check(new Set(allIsbn13).size === allIsbn13.length, "isbn13 unique across all editions (" + allIsbn13.length + ")");

// ---------------- re-implemented validator rules (mirror of 01_schema.js)
const isDate = d => Object.prototype.toString.call(d) === "[object Date]";   // vm realm-safe
const num = (v, lo, hi) => typeof v === "number" && (lo === undefined || v >= lo) && (hi === undefined || v <= hi);
const L = ["en", "fr", "ar"];
const okBook = b => typeof b._id === "string" && typeof b.isbn === "string" && b.title && b.title.length > 0 &&
  Array.isArray(b.authors) && b.authors.length >= 1 && num(b.published_year, 1400, 2100) && L.includes(b.language) &&
  new Set(b.tags).size === b.tags.length && typeof b.in_network === "boolean" && isDate(b.added_on) &&
  b.category && num(b.category.pg_category_id) && typeof b.category.name === "string" &&
  b.editions.length >= 1 && b.editions.every(e => num(e.edition_no, 1) && num(e.year, 1400, 2100) &&
    ["print", "ebook", "audiobook"].includes(e.format) && L.includes(e.language) && num(e.pages, 1) &&
    /^979-[0-9]{10}$/.test(e.isbn13) && e.publisher && e.publisher.name && e.publisher.country) &&
  (b.pg_title_id === undefined || num(b.pg_title_id, 1));
check(books.every(okBook), "all " + books.length + " books satisfy the $jsonSchema rules");
check(books.every(b => b.editions[0].year >= b.published_year && b.editions.every((e, i, a) => i === 0 || e.year >= a[i - 1].year)), "edition years >= published_year and non-decreasing");
check(authors.every(a => /^AUT-[0-9]{4}$/.test(a._id) && typeof a.name === "string" && a.name && typeof a.main_category === "string" && (a.birth_year === undefined || num(a.birth_year, 1000, 2100))), "all authors satisfy the schema");
check(reviews.every(r => typeof r.book_id === "string" && num(r.member_id, 1) && num(r.rating, 1, 5) && Number.isInteger(r.rating) && isDate(r.reviewed_on) && num(r.helpful_votes, 0)), "all reviews satisfy the schema");
check(books.length + authors.length + reviews.length >= 10000, "volume: " + (books.length + authors.length + reviews.length) + " documents (>= 10,000)");

// ---------------- EXPECTED results (computed in JS)
console.log("\n=== EXPECTED (computed from the seed data in JS, NOT MongoDB output) ===");
const catalogue = books.filter(b => !b.in_network);
console.log("Q1a  owned titles listed:", owned.length, "->", owned.map(b => b.pg_title_id + ":" + b.title).join("; "));
console.log("Q1b  _id 978-007 ->", books.find(b => b._id === "978-007").title);
const q2a = owned.filter(b => b.category.name === "Computer Science" && b.published_year >= 2015);
console.log("Q2a  owned CS >= 2015:", q2a.length, "->", q2a.map(b => b.title + " (" + b.published_year + ")").join("; "));
const q2b = catalogue.filter(b => b.category.name === "Computer Science" && b.published_year >= 2020);
console.log("Q2b  catalogue CS >= 2020 count:", q2b.length, "| first 5 (published_year desc, _id asc):",
  q2b.sort((a, b) => b.published_year - a.published_year || (a._id < b._id ? -1 : 1)).slice(0, 5).map(b => b._id + " " + b.title + " " + b.published_year).join("; "));
const dot = books.filter(b => b.editions.some(e => e.language === "ar") && b.editions.some(e => e.publisher.country === "Algeria"));
const em  = books.filter(b => b.editions.some(e => e.language === "ar" && e.publisher.country === "Algeria"));
console.log("Q3a  dot-notation (ar AND Algeria, maybe different editions):", dot.length);
console.log("Q3b  $elemMatch (same edition is ar AND Algerian publisher):", em.length, "| owned:", em.filter(b => b.in_network).map(b => b.title).join("; "));
const q4a = books.filter(b => b.tags.includes("databases") && b.tags.includes("sql"));
console.log("Q4a  tags $all [databases, sql]:", q4a.length, "| owned:", q4a.filter(b => b.in_network).map(b => b.title).join("; "));
console.log("Q4b  owned with $size 2 authors:", owned.filter(b => b.authors.length === 2).map(b => b.title).join("; "));
console.log("Q4c  authors.name = Hugo:", books.filter(b => b.authors.some(a => a.name === "Hugo")).map(b => b.title).join("; "));
console.log("Q5   per category (nb_books, nb_editions, avg_pages [unrounded], nb_publishers):");
for (const c of ["Computer Science", "Literature", "Science", "History", "Children"]) {
  const bs = books.filter(b => b.category.name === c), eds = bs.flatMap(b => b.editions);
  console.log("     ", c.padEnd(17), bs.length, eds.length, (eds.reduce((s, e) => s + e.pages, 0) / eds.length).toFixed(4), new Set(eds.map(e => e.publisher.name)).size);
}
console.log("Q6   owned titles: nb_reviews, avg_rating [unrounded] (rank inside category by avg desc):");
const q6 = owned.map(b => { const rs = reviews.filter(r => r.book_id === b._id); return { t: b.title, cat: b.category.name, n: rs.length, avg: rs.length ? rs.reduce((s, r) => s + r.rating, 0) / rs.length : null }; });
for (const c of [...new Set(q6.map(x => x.cat))]) q6.filter(x => x.cat === c).sort((a, b) => b.avg - a.avg).forEach((x, i) => console.log("     ", c.padEnd(17), "rank", i + 1, x.t.padEnd(18), x.n, x.avg === null ? null : x.avg.toFixed(4)));
const cnt = {};
books.forEach(b => b.authors.forEach(a => { cnt[a.author_id] = (cnt[a.author_id] || 0) + 1; }));
const top5 = Object.entries(cnt).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 5);
console.log("Q7   top-5 authors by number of books:", top5.map(([id, n]) => id + " " + authors.find(a => a._id === id).name + "=" + n).join("; "));
console.log("\nTOTAL: " + (fails === 0 ? "ALL CHECKS PASSED" : fails + " CHECK(S) FAILED"));
process.exit(fails ? 1 : 0);
