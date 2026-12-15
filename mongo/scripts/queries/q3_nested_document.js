// Q3 - NESTED DOCUMENTS: dot notation vs $elemMatch on an array of embedded documents.
// Run: mongosh --file q3_nested_document.js
// Use: "find Arabic editions printed by an Algerian publisher" (local-language collection for the Constantine branches).
const lib = db.getSiblingDB("library_catalog");

print("=== Q3a: dot notation (conditions may be satisfied by DIFFERENT editions of the same book)");
print("count = " + lib.books.countDocuments({ "editions.language": "ar", "editions.publisher.country": "Algeria" }));

print("=== Q3b: $elemMatch (ONE edition must be Arabic AND published in Algeria)  -> the correct query");
print("count = " + lib.books.countDocuments({ editions: { $elemMatch: { language: "ar", "publisher.country": "Algeria" } } }));

print("=== Q3c: same condition, only titles the network owns, showing the matching editions");
printjson(lib.books.find(
  { pg_title_id: { $exists: true }, editions: { $elemMatch: { language: "ar", "publisher.country": "Algeria" } } },
  { title: 1, pg_title_id: 1, "editions.$": 1 }      // positional projection: only the first matching edition
).sort({ pg_title_id: 1 }).toArray());

print("=== Q3d: nested field of a sub-document (metadata.dewey) with a regex");
printjson(lib.books.find({ pg_title_id: { $exists: true }, "metadata.dewey": /^843/ },
                         { title: 1, "metadata.dewey": 1 }).sort({ pg_title_id: 1 }).toArray());
