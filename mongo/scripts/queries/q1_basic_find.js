// Q1 - BASIC FIND. Run: mongosh --file q1_basic_find.js
// Use in the library: the OPAC "browse" page: list what the network owns, open one title by ISBN.
const lib = db.getSiblingDB("library_catalog");

print("=== Q1a: titles held by the network (they carry pg_title_id = PostgreSQL title.title_id)");
printjson(
  lib.books.find(
    { pg_title_id: { $exists: true } },                                   // filter: only titles that exist in PostgreSQL
    { title: 1, pg_title_id: 1, "category.name": 1, published_year: 1 }  // projection: return only these fields (+ _id)
  ).sort({ pg_title_id: 1 }).toArray()                                    // order like the SQL table, then materialise
);

print("=== Q1b: one complete catalogue card by natural key (_id = isbn)");
printjson(lib.books.findOne({ _id: "978-007" }));                         // single document, uses the built-in _id index
