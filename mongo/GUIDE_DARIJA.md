# دليل Part B بالدارجة — باش تفهمو وتدافع عليه

## 1. شنو دِرنا؟
- **PostgreSQL (Part A)** يخدم الحاجات اللي لازم تكون *صحيحة 100%* وقت يخدمو برشا ناس مع بعض: الأعضاء، النسخ، القروض، التوفر.
- **MongoDB (Part B)** يخدم *الكتالوج*: بطاقة الكتاب (المؤلفين، الطبعات، الناشرين، اللغات، tags، التصنيف) والتقييمات.
- علاش؟ بطاقة الكتاب هي **document واحد فيه حوايج متداخلة** (nested). في SQL تحتاج 6 جداول و JOIN. في Mongo تقراها بقراءة وحدة.

## 2. الـ 3 collections
| Collection | شنو فيها | embed ولا reference؟ |
|---|---|---|
| `books` | بطاقة الكتاب | `editions[]` و`publisher` و`category` و`tags` و`metadata` **embedded**؛ `authors[]` = *extended reference* (`author_id` + الاسم) |
| `authors` | بروفايل المؤلف | يتخزن مرة وحدة |
| `reviews` | تقييمات الأعضاء | **reference** (`book_id`, `member_id`) لأنها تكبر بلا حدود |

**قاعدة الذهب:** *embed* كي المعلومة تتقرا مع الكتاب dima وعددها محدود. *reference* كي تكبر بلا حدود ولا تتبدل وحدها.

## 3. كيفاش Mongo مربوط بـ PostgreSQL؟
ما كاين حتى foreign key بين قاعدتين. الربط بمفاتيح مشتركة:
- `books.pg_title_id` = `title.title_id` (موجود **فقط** إذا `in_network = true`)
- `books.isbn` = `title.isbn`
- `reviews.member_id` = `member.member_id`

الـ10 كتب اللي في PostgreSQL مكتوبين بيدنا ويطابقو `03_seed.sql` حرفيا. الـ10,000 كتاب الباقيين = *union catalogue* (كتب تقدر المكتبة تشريهم): `in_network = false`، ما عندهم حتى علاقة بـ PostgreSQL، فما يصير حتى تناقض.
`check_consistency.sh` يقارن القاعدتين وحدو.

## 4. شرح الـ queries (بالمعنى)
- **Q1** `find(filter, projection).sort()`: الفلتر يختار، الـ projection يختار الحقول اللي تبانو. `findOne({_id:"978-007"})` يجيب بطاقة وحدة.
- **Q2** `$gte` = أكبر ولا يساوي. `.sort({published_year:-1, _id:1})`: الأحدث أول، و`_id` يفكّ التعادل باش النتيجة ديما نفسها. الـ `explain` يبين واش استعمل index (IXSCAN) ولا قرا كلشي (COLLSCAN).
- **Q3** *أهم نقطة تتسقسى عليها:* `{"editions.language":"ar","editions.publisher.country":"Algeria"}` يقبل طبعة عربية + طبعة *أخرى* جزائرية (شرطين على طبعتين مختلفتين). أما `$elemMatch` يفرض **نفس الطبعة** تحقق الشرطين. لهذا الأرقام تختلف (المتوقع 1866 vs 1711).
- **Q4** `$all` = لازم كل العناصر موجودة. `$size:2` = بالضبط 2. `"authors.name"` = حقل داخل array من sub-documents. `$in` = واحد منهم يكفي.
- **Q5 (Aggregation)** `$unwind` يفكّ array لصفوف (كتاب بـ3 طبعات يولي 3 صفوف) ← `$group` يجمع بالتصنيف ويحسب ← `$addToSet` باش نعدّو الكتب *المختلفة* (كل كتاب يبان مرة لكل طبعة) ← `$project` يرتب النتيجة ← `$sort`.
- **Q6** `$lookup` = JOIN مع `reviews`. `$setWindowFields` + `$rank` = ترتيب داخل كل تصنيف (كيما `RANK() OVER (PARTITION BY ...)` في SQL).
- **Q7** نعدّو كتب كل مؤلف ثم `$lookup` يجيب بروفايله من `authors` = *نحلّو الـ reference*.

## 5. أسئلة الأستاذ المحتملة + الجواب
- **علاش Mongo وماشي PostgreSQL للكتالوج؟** بطاقة الكتاب hierarchical وتتقرا برشا؛ شكلها يتبدل من كتاب لكتاب؛ نقرا بدون JOIN. (ومنصفين: PostgreSQL عندو JSONB، لكن النموذج هنا طبيعي للـ documents ومعاه validation.)
- **علاش ما حطّيتش القروض في Mongo؟** القروض تحتاج ACID و foreign keys و row locks (`borrow_book`). Mongo ما يعطيش foreign keys بين collections.
- **شنو نخسرو بـ Mongo؟** ما كاين integrity بين collections (نتحققو بالسكريبت)، واسم المؤلف مكرر (snapshot)، وخدمة زيادة نسيّروها.
- **علاش `reviews` منفصلة؟** تكبر بلا حدود؛ document في Mongo حده 16MB؛ ونكتبوها بشكل مستقل.
- **واش الـvalidation عندكم؟** `$jsonSchema` مع `validationAction:error`: rating 1..5، `published_year` 1400..2100 (كيما CHECK في SQL)، `uniqueItems` للـtags… و`check_mongo.js` يثبت أنه يرفض الداتا الخايبة.
