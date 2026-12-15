// Q5 - AGGREGATION PIPELINE: statistics per category, going INSIDE the embedded editions array.
// Run: mongosh --file q5_aggregation_category_stats.js
// Use: collection-development report: how big is each category, how many editions, how many publishers, how long are the books.
const lib = db.getSiblingDB("library_catalog");
printjson(lib.books.aggregate([
  { $unwind: "$editions" },                               // 1 document per edition (a book with 3 editions becomes 3 rows)
  { $group: {                                             // group the rows by category
      _id: "$category.name",
      books:      { $addToSet: "$_id" },                  // distinct books (a book appears once per edition after $unwind)
      nb_editions:{ $sum: 1 },                            // number of editions
      avg_pages:  { $avg: "$editions.pages" },            // average length
      publishers: { $addToSet: "$editions.publisher.name" }
  }},
  { $project: { _id: 0, category: "$_id",
                nb_books: { $size: "$books" }, nb_editions: 1,
                avg_pages: { $round: ["$avg_pages", 1] },
                nb_publishers: { $size: "$publishers" } } },
  { $sort: { nb_books: -1, category: 1 } }
]).toArray());
