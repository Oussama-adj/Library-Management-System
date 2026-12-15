// 02_seed.js : loads authors, books (union catalogue) and reviews.
//
//  * The 10 titles held by the network are hand-written and MATCH PostgreSQL (03_seed.sql):
//    same title_id / isbn / name / authors (same order) / published_year / category.
//  * ~10,000 further titles are generated (deterministic PRNG) to represent the wider
//    catalogue the library can order (in_network = false, no pg_title_id).
//  * Reviews reference books._id and PostgreSQL member ids 1..8.
//  Publisher names and edition details are SYNTHETIC (illustrative data).
const lib = db.getSiblingDB("library_catalog");
if (lib.books.countDocuments() > 0) { print("books already loaded -> run 00_reset.js first"); quit(0); }

// ------------------------------------------------------------------ deterministic PRNG
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    var t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20262027);
const pick = arr => arr[Math.floor(rnd() * arr.length)];
const int  = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
const pad  = (n, w) => String(n).padStart(w, "0");
const day  = (y, m, d) => Date.UTC(y, m - 1, d);
const randDate = (fromMs, toMs) => new Date(fromMs + Math.floor(rnd() * ((toMs - fromMs) / 86400000)) * 86400000);
function pickWeighted(items) {
  const total = items.reduce((s, i) => s + i.weight, 0);
  let r = rnd() * total;
  for (const i of items) { r -= i.weight; if (r < 0) return i; }
  return items[items.length - 1];
}
function shuffle(arr) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; }
function pickN(arr, n) { return shuffle(arr.slice()).slice(0, n); }

// ------------------------------------------------------------------ reference data
const LANGS = ["en", "fr", "ar"];
const PUBLISHERS = [
  { name: "Cirta Editions",       country: "Algeria",        city: "Constantine" },
  { name: "Tassili Books",        country: "Algeria",        city: "Oran" },
  { name: "Dar Al-Hikma Nova",    country: "Algeria",        city: "Algiers" },
  { name: "Atlas Academic Press", country: "United Kingdom", city: "London" },
  { name: "Meridian House",       country: "United States",  city: "Boston" },
  { name: "Lumen Publishing",     country: "France",         city: "Paris" },
  { name: "Editions du Phare",    country: "France",         city: "Lyon" },
  { name: "Pharos Scientific",    country: "Egypt",          city: "Cairo" },
  { name: "Nordlys Forlag",       country: "Denmark",        city: "Copenhagen" },
  { name: "Aurora Verlag",        country: "Germany",        city: "Berlin" },
  { name: "Iberia Libros",        country: "Spain",          city: "Madrid" },
  { name: "Adriatica Edizioni",   country: "Italy",          city: "Rome" }
];
const PUB = Object.fromEntries(PUBLISHERS.map(p => [p.name, p]));
const pubFor = lang => {
  const r = rnd();
  if (lang === "ar") return r < 0.65 ? pick(PUBLISHERS.filter(p => ["Algeria", "Egypt"].includes(p.country))) : pick(PUBLISHERS);
  if (lang === "fr") return r < 0.65 ? pick(PUBLISHERS.filter(p => p.country === "France")) : pick(PUBLISHERS);
  return pick(PUBLISHERS);
};

// same 5 categories / ids as PostgreSQL (03_seed.sql)
const CATS = [
  { id: 1, name: "Science", weight: 20, dewey: ["500", "510", "530", "540", "570"], pagesMin: 220, pagesMax: 720,
    tags: ["physics", "chemistry", "biology", "mathematics", "astronomy", "experiments", "textbook", "research", "laboratory"] },
  { id: 2, name: "History", weight: 15, dewey: ["900", "909", "930", "940", "960"], pagesMin: 280, pagesMax: 900,
    tags: ["history", "empires", "medieval", "ancient", "maghreb", "biography", "politics", "archaeology", "mediterranean"] },
  { id: 3, name: "Literature", weight: 25, dewey: ["800", "810", "840", "843"], pagesMin: 120, pagesMax: 620,
    tags: ["novel", "classic", "poetry", "drama", "short-stories", "fiction", "philosophy", "romance", "mystery"] },
  { id: 4, name: "Computer Science", weight: 25, dewey: ["004", "005", "006"], pagesMin: 240, pagesMax: 1100,
    tags: ["databases", "sql", "nosql", "algorithms", "networks", "security", "cloud", "programming", "machine-learning", "textbook"] },
  { id: 5, name: "Children", weight: 15, dewey: ["372", "398", "808"], pagesMin: 24, pagesMax: 160,
    tags: ["fairy-tales", "animals", "bedtime", "illustrated", "adventure", "friendship", "fables", "early-reader"] }
];
const CAT = Object.fromEntries(CATS.map(c => [c.name, c]));

let isbnCounter = 0;
const nextIsbn13 = () => "979-" + String(1000000000 + (++isbnCounter));   // 979-1000000001 ...

// ------------------------------------------------------------------ the 10 titles held in PostgreSQL
// eds = [year, format, language, pages, publisher]
const OWNED = [
  { pg: 1, isbn: "978-001", title: "Physics 101", authors: ["Newton", "Einstein"], year: 2020, cat: "Science", lang: "en",
    tags: ["physics", "mechanics", "university", "textbook"], dewey: "530", subjects: ["Mechanics", "Relativity"],
    desc: "An introductory university course covering classical mechanics and the basics of relativity.",
    eds: [[2020, "print", "en", 612, "Atlas Academic Press"], [2021, "ebook", "en", 612, "Atlas Academic Press"], [2022, "print", "ar", 640, "Cirta Editions"]] },
  { pg: 2, isbn: "978-002", title: "Chemistry Basics", authors: ["Lavoisier"], year: 2018, cat: "Science", lang: "en",
    tags: ["chemistry", "laboratory", "textbook"], dewey: "540", subjects: ["General chemistry"],
    desc: "Core concepts of general chemistry: matter, reactions and the periodic table.",
    eds: [[2018, "print", "en", 420, "Meridian House"], [2020, "print", "fr", 448, "Lumen Publishing"]] },
  { pg: 3, isbn: "978-003", title: "World History", authors: ["Smith"], year: 2015, cat: "History", lang: "en",
    tags: ["history", "politics", "empires"], dewey: "909", subjects: ["World history"],
    desc: "A broad survey of world history from early civilisations to the modern era.",
    eds: [[2015, "print", "en", 880, "Atlas Academic Press"], [2019, "ebook", "en", 880, "Atlas Academic Press"], [2019, "print", "ar", 910, "Tassili Books"]] },
  { pg: 4, isbn: "978-004", title: "Ancient Rome", authors: ["Gibbon"], year: 2010, cat: "History", lang: "en",
    tags: ["history", "ancient", "empires", "mediterranean"], dewey: "937", subjects: ["Roman history"],
    desc: "The rise and organisation of the Roman world, told through its institutions and wars.",
    eds: [[2010, "print", "en", 760, "Meridian House"], [2016, "print", "fr", 790, "Editions du Phare"]] },
  { pg: 5, isbn: "978-005", title: "The Stranger", authors: ["Camus"], year: 1942, cat: "Literature", lang: "fr",
    tags: ["novel", "classic", "philosophy", "fiction"], dewey: "843.914", subjects: ["Absurdism", "French fiction"],
    desc: "A short novel about indifference, justice and the absurd, set in Algiers.",
    eds: [[1950, "print", "fr", 186, "Editions du Phare"], [1998, "print", "ar", 172, "Cirta Editions"], [2012, "ebook", "en", 140, "Meridian House"]] },
  { pg: 6, isbn: "978-006", title: "Les Miserables", authors: ["Hugo"], year: 1862, cat: "Literature", lang: "fr",
    tags: ["novel", "classic", "romance", "fiction"], dewey: "843.7", subjects: ["French fiction", "Social justice"],
    desc: "A sweeping nineteenth-century novel of redemption, poverty and revolution in France.",
    eds: [[1990, "print", "fr", 1488, "Editions du Phare"], [2005, "print", "ar", 1620, "Tassili Books"], [2014, "ebook", "en", 1260, "Atlas Academic Press"]] },
  { pg: 7, isbn: "978-007", title: "Database Systems", authors: ["Elmasri", "Navathe"], year: 2016, cat: "Computer Science", lang: "en",
    tags: ["databases", "sql", "relational", "textbook"], dewey: "005.74", subjects: ["Database design", "Relational model"],
    desc: "A reference textbook on relational modelling, SQL, transactions and database architecture.",
    eds: [[2016, "print", "en", 1272, "Meridian House"], [2017, "ebook", "en", 1272, "Meridian House"], [2018, "print", "fr", 1300, "Lumen Publishing"]] },
  { pg: 8, isbn: "978-008", title: "Learning SQL", authors: ["Beaulieu"], year: 2020, cat: "Computer Science", lang: "en",
    tags: ["databases", "sql", "beginner", "programming"], dewey: "005.756", subjects: ["SQL", "Query languages"],
    desc: "A hands-on introduction to writing SQL queries, from SELECT to subqueries and joins.",
    eds: [[2020, "print", "en", 380, "Atlas Academic Press"], [2021, "ebook", "en", 380, "Atlas Academic Press"], [2022, "print", "ar", 402, "Cirta Editions"]] },
  { pg: 9, isbn: "978-009", title: "Fairy Tales", authors: ["Grimm", "Andersen"], year: 1990, cat: "Children", lang: "en",
    tags: ["fairy-tales", "bedtime", "illustrated", "fables"], dewey: "398.2", subjects: ["Folk tales"],
    desc: "A collection of classic European fairy tales for young readers.",
    eds: [[1990, "print", "en", 320, "Nordlys Forlag"], [2008, "print", "ar", 300, "Tassili Books"], [2011, "ebook", "en", 320, "Nordlys Forlag"]] },
  { pg: 10, isbn: "978-010", title: "The Little Prince", authors: ["Saint-Exupery"], year: 1943, cat: "Children", lang: "fr",
    tags: ["fables", "illustrated", "friendship", "classic"], dewey: "843.912", subjects: ["Fables", "French fiction"],
    desc: "A poetic tale of a young prince travelling between planets, told for children and adults.",
    eds: [[1946, "print", "fr", 96, "Editions du Phare"], [2012, "print", "ar", 104, "Cirta Editions"], [2015, "ebook", "en", 96, "Atlas Academic Press"], [2019, "print", "en", 112, "Meridian House"]] }
];

// author profiles of the owned titles (PostgreSQL stores only the surname)
const OWNED_AUTHORS = [
  { name: "Newton",        full_name: "Isaac Newton",              nationality: "English", birth_year: 1643, main_category: "Science" },
  { name: "Einstein",      full_name: "Albert Einstein",           nationality: "German",  birth_year: 1879, main_category: "Science" },
  { name: "Lavoisier",     full_name: "Antoine Lavoisier",         nationality: "French",  birth_year: 1743, main_category: "Science" },
  { name: "Smith",                                                                                          main_category: "History" },
  { name: "Gibbon",        full_name: "Edward Gibbon",             nationality: "English", birth_year: 1737, main_category: "History" },
  { name: "Camus",         full_name: "Albert Camus",              nationality: "French",  birth_year: 1913, main_category: "Literature" },
  { name: "Hugo",          full_name: "Victor Hugo",               nationality: "French",  birth_year: 1802, main_category: "Literature" },
  { name: "Elmasri",       full_name: "Ramez Elmasri",                                                     main_category: "Computer Science" },
  { name: "Navathe",       full_name: "Shamkant Navathe",                                                  main_category: "Computer Science" },
  { name: "Beaulieu",      full_name: "Alan Beaulieu",                                                     main_category: "Computer Science" },
  { name: "Grimm",         full_name: "Jacob and Wilhelm Grimm",   nationality: "German",                    main_category: "Children" },
  { name: "Andersen",      full_name: "Hans Christian Andersen",   nationality: "Danish",  birth_year: 1805, main_category: "Children" },
  { name: "Saint-Exupery", full_name: "Antoine de Saint-Exupéry",  nationality: "French",  birth_year: 1900, main_category: "Children" }
];

// ------------------------------------------------------------------ authors collection
const authors = [];
const authorIdByName = {};
let authorSeq = 0;
for (const a of OWNED_AUTHORS) {
  const doc = Object.assign({ _id: "AUT-" + pad(++authorSeq, 4) }, a);
  authors.push(doc); authorIdByName[a.name] = doc._id;
}

const FIRST = ["Amine", "Yasmine", "Sofiane", "Rachid", "Samira", "Leila", "Tarek", "Imane", "Walid", "Meriem",
               "Bilal", "Houda", "Nabil", "Asma", "Farid", "Dalia", "Mathieu", "Claire", "Julien", "Elena",
               "Marco", "Anna", "Lukas", "Mei", "David", "Hana", "Yanis", "Camille", "Ines", "Malik"];
const LAST  = ["Belkacem", "Meziane", "Toumi", "Saidi", "Bouzid", "Hamidi", "Aouadi", "Ferhat", "Lacheb", "Bensalem",
               "Dupont", "Moreau", "Laurent", "Rossi", "Schmidt", "Novak", "Larsen", "Fischer", "Costa", "Kowalski",
               "Tanaka", "Garcia", "Benali", "Haddad", "Khelifi", "Mansouri", "Boudiaf", "Cherif", "Zerrouki", "Rahmani"];
const PART_A_MEMBERS = new Set(["Ali Benali", "Sara Haddad", "Omar Khelifi", "Lina Mansouri", "Yacine Boudiaf",
                                "Nadia Cherif", "Karim Zerrouki", "Amel Rahmani"]);   // avoid confusing authors with members
const NATIONS = ["Algerian", "French", "Egyptian", "British", "American", "German", "Italian", "Spanish", "Japanese", "Danish"];

const combos = [];
for (const f of FIRST) for (const l of LAST) if (!PART_A_MEMBERS.has(f + " " + l)) combos.push(f + " " + l);
shuffle(combos);
const GENERATED_AUTHORS = 800;
const genAuthorsByCat = {};
CATS.forEach(c => genAuthorsByCat[c.name] = []);
for (let i = 0; i < GENERATED_AUTHORS; i++) {
  const cat = pickWeighted(CATS);
  const full = combos[i];
  const doc = { _id: "AUT-" + pad(++authorSeq, 4), name: full, full_name: full, nationality: pick(NATIONS),
                birth_year: int(1930, 1995), main_category: cat.name,
                bio: full + " writes mainly in the field of " + cat.name + "." };
  authors.push(doc); genAuthorsByCat[cat.name].push(doc);
}
const allGenAuthors = CATS.flatMap(c => genAuthorsByCat[c.name]);

// ------------------------------------------------------------------ books collection
const books = [];

// 1) owned titles (linked to PostgreSQL)
for (const o of OWNED) {
  books.push({
    _id: o.isbn, isbn: o.isbn, pg_title_id: o.pg, title: o.title,
    authors: o.authors.map(n => ({ author_id: authorIdByName[n], name: n })),
    category: { pg_category_id: CAT[o.cat].id, name: o.cat },
    published_year: o.year, language: o.lang, tags: o.tags, description: o.desc,
    editions: o.eds.map((e, i) => ({ edition_no: i + 1, year: e[0], format: e[1], language: e[2], pages: e[3],
                                     isbn13: nextIsbn13(), publisher: PUB[e[4]] })),
    metadata: { dewey: o.dewey, subjects: o.subjects, reading_level: o.cat === "Children" ? "children" : "adult", awards: [] },
    in_network: true,
    added_on: randDate(day(2022, 1, 1), day(2022, 6, 30))
  });
}

// 2) generated union catalogue (not in the network)
const PREFIX = ["Introduction to", "Advanced", "Practical", "Modern", "Principles of", "Foundations of", "Applied"];
const TOPICS = {
  "Computer Science": ["Database Design", "Distributed Systems", "Machine Learning", "Operating Systems", "Computer Networks",
                       "Algorithms", "Compilers", "Cryptography", "Data Mining", "Software Engineering", "Graph Theory", "Web Development"],
  "Science": ["Quantum Mechanics", "Organic Chemistry", "Astrophysics", "Molecular Biology", "Thermodynamics",
              "Genetics", "Geology", "Ecology", "Optics", "Neuroscience"]
};
const HIST_A = ["The History of", "Empires of", "A Short History of", "Voices from", "The Rise of"];
const HIST_B = ["the Maghreb", "Ancient Egypt", "the Ottoman World", "Medieval Europe", "the Silk Road",
                "Carthage", "the Mediterranean", "Modern Algeria", "the Abbasid Caliphate"];
const LIT_ADJ = ["Silent", "Last", "Hidden", "Broken", "Golden", "Distant", "Winter", "Midnight"];
const LIT_NOUN = ["Garden", "River", "City", "Letter", "Voyage", "Promise", "Harbor", "Orchard"];
const KID_A = ["The Little Fox", "The Brave Rabbit", "The Sleepy Owl", "The Curious Cat", "The Tiny Turtle"];
const KID_B = ["the Moon", "the Magic Garden", "the Lost Star", "the Big River", "the Secret Door"];
function makeTitle(cat) {
  switch (cat.name) {
    case "Computer Science": return pick(PREFIX) + " " + pick(TOPICS["Computer Science"]);
    case "Science":          return pick(PREFIX) + " " + pick(TOPICS["Science"]);
    case "History":          return pick(HIST_A) + " " + pick(HIST_B);
    case "Literature":       return "The " + pick(LIT_ADJ) + " " + pick(LIT_NOUN);
    default:                 return pick(KID_A) + " and " + pick(KID_B);
  }
}
const AWARDS = ["Cirta Book Prize", "Mediterranean Reader Award", "Atlas Academic Medal"];
const GENERATED_BOOKS = 10000;
for (let i = 1; i <= GENERATED_BOOKS; i++) {
  const cat = pickWeighted(CATS);
  const lang = pickWeighted([{ v: "en", weight: 60 }, { v: "fr", weight: 25 }, { v: "ar", weight: 15 }]).v;
  const nAuth = pickWeighted([{ v: 1, weight: 60 }, { v: 2, weight: 30 }, { v: 3, weight: 10 }]).v;
  const chosen = [];
  while (chosen.length < nAuth) {
    const pool = (rnd() < 0.85 && genAuthorsByCat[cat.name].length) ? genAuthorsByCat[cat.name] : allGenAuthors;
    const a = pick(pool);
    if (!chosen.includes(a)) chosen.push(a);
  }
  const year = int(1950, 2026);
  const basePages = int(cat.pagesMin, cat.pagesMax);
  const nEd = pickWeighted([{ v: 1, weight: 40 }, { v: 2, weight: 40 }, { v: 3, weight: 20 }]).v;
  const editions = [];
  let edYear = year;
  for (let e = 1; e <= nEd; e++) {
    const edLang = e === 1 ? lang : (rnd() < 0.5 ? pick(LANGS) : lang);
    const fmt = e === 1 ? "print" : pick(["print", "ebook", "audiobook"]);
    editions.push({ edition_no: e, year: edYear, format: fmt, language: edLang,
                    pages: Math.max(1, Math.round(basePages * (0.95 + rnd() * 0.1))),
                    isbn13: nextIsbn13(), publisher: pubFor(edLang) });
    edYear = Math.min(2026, edYear + int(1, 8));
  }
  const tags = pickN(cat.tags, int(3, 5));
  const isbn = "979-" + pad(i, 6);
  books.push({
    _id: isbn, isbn: isbn, title: makeTitle(cat),
    authors: chosen.map(a => ({ author_id: a._id, name: a.name })),
    category: { pg_category_id: cat.id, name: cat.name },
    published_year: year, language: lang, tags: tags,
    editions: editions,
    metadata: { dewey: pick(cat.dewey) + "." + pad(int(1, 99), 2), subjects: tags.slice(0, 2),
                reading_level: cat.name === "Children" ? "children" : "adult",
                awards: rnd() < 0.03 ? [{ name: pick(AWARDS), year: int(Math.max(year, 1990), 2026) }] : [] },
    in_network: false,
    added_on: randDate(day(2022, 7, 1), day(2026, 11, 30))
  });
}

// ------------------------------------------------------------------ reviews collection
// Members are the PostgreSQL members 1..8; books are the 10 titles they can actually borrow.
const BIAS = { "978-001": 4.4, "978-002": 3.8, "978-003": 4.0, "978-004": 4.2, "978-005": 4.5,
               "978-006": 4.3, "978-007": 4.1, "978-008": 4.4, "978-009": 3.9, "978-010": 4.8 };
const COMMENTS = {
  1: ["Hard to follow and poorly organised.", "Did not meet my expectations."],
  2: ["Some useful parts, but too dense.", "Average book, a bit outdated."],
  3: ["Decent read, nothing special.", "Good content but slow in places."],
  4: ["Well written and clear, I recommend it.", "Very useful for my studies."],
  5: ["Excellent, one of the best in the library.", "A masterpiece, I read it twice."]
};
const reviews = [];
for (const o of OWNED) {
  for (let m = 1; m <= 8; m++) {
    if (rnd() < 0.6) {
      const rating = Math.min(5, Math.max(1, Math.round(BIAS[o.isbn] + (rnd() - 0.5) * 2.4)));
      reviews.push({ book_id: o.isbn, member_id: m, rating: rating, comment: pick(COMMENTS[rating]),
                     reviewed_on: randDate(day(2026, 1, 5), day(2026, 11, 28)), helpful_votes: int(0, 12) });
    }
  }
}

// ------------------------------------------------------------------ load
lib.authors.insertMany(authors);
lib.books.insertMany(books, { ordered: false });
lib.reviews.insertMany(reviews);
print("authors=" + lib.authors.countDocuments() + " books=" + lib.books.countDocuments() +
      " reviews=" + lib.reviews.countDocuments() + " (owned books: " +
      lib.books.countDocuments({ in_network: true }) + ")");
