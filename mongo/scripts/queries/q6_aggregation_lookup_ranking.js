// Q6 - AGGREGATION with $lookup (join with `reviews`) and a window function ($setWindowFields).
// Run: mongosh --file q6_aggregation_lookup_ranking.js
// Use: "best rated title of each category" among the books members can really borrow.
const lib = db.getSiblingDB("library_catalog");
printjson(lib.books.aggregate([
  { $match: { pg_title_id: { $exists: true } } },                       // only titles that exist in PostgreSQL
  { $lookup: { from: "reviews", localField: "_id", foreignField: "book_id", as: "reviews" } },   // join reviews (referenced, not embedded)
  { $project: { _id: 0, pg_title_id: 1, title: 1, category: "$category.name",
                nb_reviews: { $size: "$reviews" },
                avg_rating: { $round: [{ $avg: "$reviews.rating" }, 2] } } },
  { $setWindowFields: {                                                 // rank inside each category
      partitionBy: "$category", sortBy: { avg_rating: -1 },
      output: { rank_in_category: { $rank: {} } } } },
  { $sort: { category: 1, rank_in_category: 1 } }
]).toArray());
