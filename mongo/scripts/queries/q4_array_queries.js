// Q4 - ARRAY QUERIES: $all, $size, array-of-documents field, $in. Run: mongosh --file q4_array_queries.js
// Use: subject search by tags, co-authored books, author search.
const lib = db.getSiblingDB("library_catalog");

print("=== Q4a: tags contain BOTH 'databases' and 'sql'  ($all)  - count, then the owned ones");
print("count = " + lib.books.countDocuments({ tags: { $all: ["databases", "sql"] } }));
printjson(lib.books.find({ tags: { $all: ["databases", "sql"] }, pg_title_id: { $exists: true } },
                         { title: 1, tags: 1 }).sort({ pg_title_id: 1 }).toArray());

print("=== Q4b: owned books with exactly 2 authors  ($size)  (compare with PostgreSQL: cardinality(authors) = 2)");
printjson(lib.books.find({ pg_title_id: { $exists: true }, authors: { $size: 2 } },
                         { title: 1, "authors.name": 1 }).sort({ pg_title_id: 1 }).toArray());

print("=== Q4c: books written by 'Hugo'  (field inside an array of sub-documents)");
printjson(lib.books.find({ "authors.name": "Hugo" }, { title: 1, "authors.name": 1 }).toArray());

print("=== Q4d: owned books tagged 'fables' OR 'beginner'  ($in on an array)");
printjson(lib.books.find({ pg_title_id: { $exists: true }, tags: { $in: ["fables", "beginner"] } },
                         { title: 1, tags: 1 }).sort({ pg_title_id: 1 }).toArray());
