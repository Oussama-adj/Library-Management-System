// Q2 - FILTERING with comparison operators + sort + limit. Run: mongosh --file q2_filtering.js
// Use: "recent computer-science books" in the catalogue and in the acquisition wish-list.
const lib = db.getSiblingDB("library_catalog");

print("=== Q2a: Computer Science titles published since 2015 that the network owns");
printjson(lib.books.find(
  { "category.name": "Computer Science", published_year: { $gte: 2015 }, in_network: true },
  { title: 1, published_year: 1 }
).sort({ published_year: 1 }).toArray());

print("=== Q2b: acquisition candidates: CS titles since 2020 NOT yet in the network");
print("count = " + lib.books.countDocuments({ "category.name": "Computer Science", published_year: { $gte: 2020 }, in_network: false }));
printjson(lib.books.find(
  { "category.name": "Computer Science", published_year: { $gte: 2020 }, in_network: false },
  { title: 1, published_year: 1 }
).sort({ published_year: -1, _id: 1 }).limit(5).toArray());              // newest first; _id breaks ties => deterministic
// which access path does MongoDB choose? (IXSCAN = index used, COLLSCAN = full scan)
const plan = lib.books.find({ "category.name": "Computer Science", published_year: { $gte: 2020 }, in_network: false })
                      .explain("queryPlanner").queryPlanner.winningPlan;
const root = plan.queryPlan || plan;                    // MongoDB 8 may wrap the plan (slot-based engine)
const stages = p => [p.stage].concat(p.inputStage ? stages(p.inputStage) : [], (p.inputStages || []).flatMap(stages));
print("winning plan stages: " + stages(root).join(" -> "));
