// 00_reset.js : drop the whole Part B database (safe to re-run)
// Run with: mongosh --file 00_reset.js
const lib = db.getSiblingDB("library_catalog");
lib.dropDatabase();
print("library_catalog dropped");
