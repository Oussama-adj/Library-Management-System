// 01_schema.js : collections + $jsonSchema validation + indexes
// Database: library_catalog   (MongoDB side of the Library polyglot system)
const lib = db.getSiblingDB("library_catalog");

["authors", "books", "reviews"].forEach(n => lib.getCollection(n).drop());

const LANGS = ["en", "fr", "ar"];

// ---------------------------------------------------------------- authors
lib.createCollection("authors", {
  validator: { $jsonSchema: {
    bsonType: "object",
    required: ["_id", "name", "main_category"],
    properties: {
      _id:           { bsonType: "string", pattern: "^AUT-[0-9]{4}$" },
      name:          { bsonType: "string", minLength: 1 },
      full_name:     { bsonType: "string" },
      nationality:   { bsonType: "string" },
      birth_year:    { bsonType: "number", minimum: 1000, maximum: 2100 },
      main_category: { bsonType: "string" },
      bio:           { bsonType: "string" }
    }
  }},
  validationLevel: "strict", validationAction: "error"
});

// ---------------------------------------------------------------- books (the catalogue)
lib.createCollection("books", {
  validator: { $jsonSchema: {
    bsonType: "object",
    required: ["_id", "isbn", "title", "authors", "category", "published_year",
               "language", "tags", "editions", "in_network", "added_on"],
    properties: {
      _id:            { bsonType: "string" },                 // natural key = isbn
      isbn:           { bsonType: "string" },
      pg_title_id:    { bsonType: "number", minimum: 1 },     // link to PostgreSQL title.title_id
      title:          { bsonType: "string", minLength: 1 },
      authors: {                                              // extended reference (id + name snapshot)
        bsonType: "array", minItems: 1,
        items: { bsonType: "object", required: ["author_id", "name"],
                 properties: { author_id: { bsonType: "string" }, name: { bsonType: "string" } } }
      },
      category: {                                             // embedded; same ids/names as PostgreSQL
        bsonType: "object", required: ["pg_category_id", "name"],
        properties: { pg_category_id: { bsonType: "number" }, name: { bsonType: "string" } }
      },
      published_year: { bsonType: "number", minimum: 1400, maximum: 2100 },   // same rule as the SQL CHECK
      language:       { enum: LANGS },                        // original language
      tags:           { bsonType: "array", uniqueItems: true, items: { bsonType: "string" } },
      description:    { bsonType: "string" },
      editions: {                                             // embedded, bounded (1..~5)
        bsonType: "array", minItems: 1,
        items: { bsonType: "object",
          required: ["edition_no", "year", "format", "language", "pages", "isbn13", "publisher"],
          properties: {
            edition_no: { bsonType: "number", minimum: 1 },
            year:       { bsonType: "number", minimum: 1400, maximum: 2100 },
            format:     { enum: ["print", "ebook", "audiobook"] },
            language:   { enum: LANGS },
            pages:      { bsonType: "number", minimum: 1 },
            isbn13:     { bsonType: "string", pattern: "^979-[0-9]{10}$" },
            publisher:  { bsonType: "object", required: ["name", "country"],
                          properties: { name: { bsonType: "string" }, country: { bsonType: "string" },
                                        city: { bsonType: "string" } } }
          }
        }
      },
      metadata: {
        bsonType: "object",
        properties: {
          dewey:         { bsonType: "string" },
          subjects:      { bsonType: "array", items: { bsonType: "string" } },
          reading_level: { enum: ["adult", "children"] },
          awards:        { bsonType: "array",
                           items: { bsonType: "object", required: ["name", "year"] } }
        }
      },
      in_network: { bsonType: "bool" },   // true  <=> the title has physical copies in PostgreSQL
      added_on:   { bsonType: "date" }
    }
  }},
  validationLevel: "strict", validationAction: "error"
});

// ---------------------------------------------------------------- reviews (referenced, unbounded)
lib.createCollection("reviews", {
  validator: { $jsonSchema: {
    bsonType: "object",
    required: ["book_id", "member_id", "rating", "reviewed_on"],
    properties: {
      book_id:       { bsonType: "string" },                  // -> books._id
      member_id:     { bsonType: "number", minimum: 1 },      // -> PostgreSQL member.member_id
      rating:        { bsonType: "number", minimum: 1, maximum: 5, multipleOf: 1 },
      comment:       { bsonType: "string" },
      reviewed_on:   { bsonType: "date" },
      helpful_votes: { bsonType: "number", minimum: 0 }
    }
  }},
  validationLevel: "strict", validationAction: "error"
});

// ---------------------------------------------------------------- indexes
// one title <-> one catalogue document (only for titles that exist in PostgreSQL)
lib.books.createIndex({ pg_title_id: 1 },
  { unique: true, partialFilterExpression: { pg_title_id: { $exists: true } }, name: "uq_pg_title_id" });
lib.books.createIndex({ "category.name": 1, published_year: -1 }, { name: "ix_category_year" });
lib.books.createIndex({ tags: 1 },                                { name: "ix_tags_multikey" });
lib.books.createIndex({ "authors.author_id": 1 },                 { name: "ix_author_ref" });
lib.books.createIndex({ "editions.language": 1, "editions.publisher.country": 1 },
                                                                  { name: "ix_edition_lang_country" });
lib.authors.createIndex({ name: 1 },                              { name: "ix_author_name" });
lib.reviews.createIndex({ book_id: 1, member_id: 1 }, { unique: true, name: "uq_one_review_per_member_book" });
lib.reviews.createIndex({ member_id: 1 },                         { name: "ix_review_member" });

print("collections: " + lib.getCollectionNames().sort().join(", "));
print("books indexes: " + lib.books.getIndexes().map(i => i.name).join(", "));
