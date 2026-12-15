// check_mongo.js : tests executed INSIDE MongoDB (after 01_schema.js + 02_seed.js).
// Run: mongosh --file check_mongo.js     (exit code 1 if any check fails)
const lib = db.getSiblingDB("library_catalog");
let fails = 0;
const check = (ok, msg) => { print((ok ? "PASS  " : "FAIL  ") + msg); if (!ok) fails++; };

// 1) structure and volume
const names = lib.getCollectionNames().sort();
check(JSON.stringify(names) === JSON.stringify(["authors", "books", "reviews"]), "collections = authors, books, reviews (got " + names + ")");
const nA = lib.authors.countDocuments(), nB = lib.books.countDocuments(), nR = lib.reviews.countDocuments();
print("      counts: authors=" + nA + " books=" + nB + " reviews=" + nR + " total=" + (nA + nB + nR));
check(nA + nB + nR >= 10000, "volume >= 10,000 documents");
check(lib.books.countDocuments({ in_network: true }) === 10, "10 books are linked to PostgreSQL (in_network = true)");
check(lib.books.countDocuments({ in_network: true, pg_title_id: { $exists: false } }) === 0 &&
      lib.books.countDocuments({ in_network: false, pg_title_id: { $exists: true } }) === 0, "in_network <=> pg_title_id");

// 2) validation really rejects bad documents (error code 121 = DocumentValidationFailure)
const expectError = (label, fn, code) => {
  try { fn(); check(false, label + " -> was ACCEPTED (should be rejected)"); }
  catch (e) { check(e.code === code, label + " -> rejected with code " + e.code + (e.code === code ? "" : " (expected " + code + ")")); }
};
expectError("book with empty title and no authors", () => lib.books.insertOne({ _id: "bad-1", isbn: "bad-1", title: "", authors: [] }), 121);
expectError("review with rating 9", () => lib.reviews.insertOne({ book_id: "978-001", member_id: 1, rating: 9, reviewed_on: new Date() }), 121);
expectError("book with published_year 1200", () => {
  const b = lib.books.findOne({ _id: "978-001" }); delete b._id; b._id = "bad-2"; b.isbn = "bad-2"; b.pg_title_id = 99; b.published_year = 1200;
  lib.books.insertOne(b); }, 121);

// 3) unique indexes (code 11000 = duplicate key)
expectError("second review of the same book by the same member", () => {
  const r = lib.reviews.findOne(); delete r._id; lib.reviews.insertOne(r); }, 11000);
expectError("second catalogue card for PostgreSQL title 1", () => {
  const b = lib.books.findOne({ pg_title_id: 1 }); b._id = "dup-1"; b.isbn = "dup-1"; lib.books.insertOne(b); }, 11000);

// 4) referential integrity (Mongo has no foreign keys -> we check it ourselves)
const orphanAuthors = lib.books.aggregate([{ $unwind: "$authors" },
  { $lookup: { from: "authors", localField: "authors.author_id", foreignField: "_id", as: "a" } },
  { $match: { a: { $size: 0 } } }, { $count: "n" }]).toArray();
check(orphanAuthors.length === 0, "every authors[].author_id exists in authors");
const orphanReviews = lib.reviews.aggregate([
  { $lookup: { from: "books", localField: "book_id", foreignField: "_id", as: "b" } },
  { $match: { b: { $size: 0 } } }, { $count: "n" }]).toArray();
check(orphanReviews.length === 0, "every reviews.book_id exists in books");

// 5) indexes exist
const idx = lib.books.getIndexes().map(i => i.name);
["uq_pg_title_id", "ix_category_year", "ix_tags_multikey", "ix_author_ref", "ix_edition_lang_country"].forEach(n =>
  check(idx.includes(n), "index " + n + " on books"));
check(lib.reviews.getIndexes().some(i => i.name === "uq_one_review_per_member_book" && i.unique), "unique index on reviews (book_id, member_id)");

print(fails === 0 ? "ALL MONGO CHECKS PASSED" : fails + " MONGO CHECK(S) FAILED");
quit(fails === 0 ? 0 : 1);
