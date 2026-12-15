// Q7 - AGGREGATION: resolve a REFERENCE (books.authors[].author_id -> authors collection).
// Run: mongosh --file q7_aggregation_top_authors.js
// Use: "most prolific authors of the catalogue" with their profile (nationality, birth year).
const lib = db.getSiblingDB("library_catalog");
printjson(lib.books.aggregate([
  { $unwind: "$authors" },                                              // one row per (book, author)
  { $group: { _id: "$authors.author_id", name: { $first: "$authors.name" },
              nb_books: { $sum: 1 }, first_year: { $min: "$published_year" }, last_year: { $max: "$published_year" } } },
  { $sort: { nb_books: -1, _id: 1 } },                                  // _id breaks ties => deterministic
  { $limit: 5 },
  { $lookup: { from: "authors", localField: "_id", foreignField: "_id", as: "profile" } },   // follow the reference
  { $unwind: "$profile" },
  { $project: { _id: 0, author_id: "$_id", name: 1, nb_books: 1, first_year: 1, last_year: 1,
                nationality: "$profile.nationality", birth_year: "$profile.birth_year", main_category: "$profile.main_category" } }
]).toArray());
