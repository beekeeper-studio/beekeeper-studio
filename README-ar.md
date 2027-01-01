<!-- Target languages: ["en", "pt-BR", "es", "de","sw", "fr", "el", "ja", "it", "ko", "id", "ar"] -->
🌐 [EN](README.md) | [PT-BR](README.pt-br.md) | [ES](README-es.md) | [DE](README-de.md) | [FR](README-fr.md) | [EL](README-el.md) | [JA](README-ja.md) | [IT](README-it.md) | [KO](README-ko.md) | [ID](README-id.md) | [SW](README-sw.md) | [AR](README-ar.md) | [ZH-CN](README-zh-CN.md) | [UK](README-uk.md)


# Beekeeper Studio

تطبيق Beekeeper Studio محرر SQL ومدير لقواعد البيانات يعمل على عدة منصات، ومتاح لأنظمة Linux وMac وWindows.


[تنزيل Beekeeper Studio](https://beekeeperstudio.io/get-community)

ننشر ملفات التثبيت الجاهزة لأنظمة MacOS وWindows وLinux.

[![image](https://user-images.githubusercontent.com/279769/203650152-4a34af1f-8a38-47cf-a273-d34d1c84feeb.png)](https://beekeeperstudio.io/get)


Beekeeper Studio مجاني التنزيل، ويقدّم كثيرًا من الميزات مجانًا، دون اشتراك أو تسجيل أو بطاقة ائتمان. ويوفر التطبيق بعض الميزات المتقدمة مقابل رسوم ترخيص معقولة. [اعرف المزيد هنا](https://beekeeperstudio.io/pricing)


معظم الشيفرة في هذا المستودع مفتوحة المصدر بموجب ترخيص GPLv3. والميزات المدفوعة موجودة أيضًا في هذا المستودع بموجب ترخيص تجاري يتيح الاطلاع على المصدر (source-available).

نرحّب بمساهمات المجتمع!


## قواعد البيانات المدعومة

<!-- Don't edit this, it gets built automatically from docs/includes/supported_databases.md -->
<!-- SUPPORT_BEGIN -->

| Database                                                 | Support                      | Community | Paid Editions |                             Beekeeper Links |
| :------------------------------------------------------- | :--------------------------- | :-------: | :------: | -----------------------------------------: |
| [PostgreSQL](https://postgresql.org)                     | ⭐ Full Support              |    ✅     |    ✅    |  [Features](https://beekeeperstudio.io/db/postgres-client) |
| [MySQL](https://www.mysql.com/)                          | ⭐ Full Support              |    ✅     |    ✅    |  [Features](https://beekeeperstudio.io/db/mysql-client)|
| [SQLite](https://sqlite.org)                             | ⭐ Full Support              |    ✅     |    ✅    |   [Features](https://beekeeperstudio.io/db/sqlite-client), [Docs](https://docs.beekeeperstudio.io/user_guide/connecting/sqlite/) |
| [SQL Server](https://www.microsoft.com/en-us/sql-server) | ⭐ Full Support              |    ✅     |    ✅    |   [Features](https://beekeeperstudio.io/db/sql-server-client)  |
| [Amazon Redshift](https://aws.amazon.com/redshift/)      | ⭐ Full Support              |    ✅     |    ✅    |    [Features](https://beekeeperstudio.io/db/redshift-client) |
| [CockroachDB](https://www.cockroachlabs.com/)            | ⭐ Full Support              |    ✅     |    ✅    | [Features](https://beekeeperstudio.io/db/cockroachdb-client), [Docs](https://docs.beekeeperstudio.io/user_guide/connecting/cockroachdb/) |
| [MariaDB](https://mariadb.org/)                          | ⭐ Full Support              |    ✅     |    ✅    |     [Features](https://beekeeperstudio.io/db/mariadb-client) |
| [TiDB](https://pingcap.com/products/tidb/)               | ⭐ Full Support              |    ✅     |    ✅    |        [Features](https://beekeeperstudio.io/db/tidb-client) |
| [Google BigQuery](https://cloud.google.com/bigquery)     | ⭐ Full Support             |    ✅      |    ✅    |    [Features](https://beekeeperstudio.io/db/google-big-query-client), [Docs](https://docs.beekeeperstudio.io/user_guide/connecting/google-bigquery/) |
| [Redis](https://redis.io/)                               | ⭐ Full Support               |    ✅    |    ✅    |       [Features](https://www.beekeeperstudio.io/db/redis-client/), [Docs](https://docs.beekeeperstudio.io/user_guide/connecting/redis/) |
| [GreengageDB](https://greengagedb.org/)                  | ⭐ Full Support              |    ✅     |    ✅    |   [Docs](https://docs.beekeeperstudio.io/user_guide/connecting/greengage/) |
| [Oracle Database](https://www.oracle.com/database/)      | ⭐ Full Support              |           |    ✅    |      [Features](https://beekeeperstudio.io/db/oracle-client), [Docs](https://docs.beekeeperstudio.io/user_guide/connecting/oracle-database/) |
| [Cassandra](http://cassandra.apache.org/)                | ⭐ Full Support              |           |    ✅    |   [Features](https://beekeeperstudio.io/db/cassandra-client) |
| [ScyllaDB](https://www.scylladb.com/)                    | ⭐ Full Support (via Cassandra driver) |           |    ✅    |   Drop-in compatible with Cassandra |
| [Firebird](https://firebirdsql.org/)                     | ⭐ Full Support              |           |    ✅    |    [Features](https://beekeeperstudio.io/db/firebird-client), [Docs](https://docs.beekeeperstudio.io/user_guide/connecting/firebird/) |
| [LibSQL/Turso](https://turso.tech/)                            | ⭐ Full Support               |          |    ✅    |      [Features](https://beekeeperstudio.io/db/libsql-client) |
| [ClickHouse](https://clickhouse.tech/)                   | ⭐ Full Support                |         |    ✅    |  [Features](https://www.beekeeperstudio.io/db/clickhouse-client/), [Docs](https://docs.beekeeperstudio.io/user_guide/connecting/clickhouse/) |
| [DuckDB](https://duckdb.org/)                            | ⭐ Full Support                |         |    ✅    |      [Features](https://www.beekeeperstudio.io/db/duckdb-client/), [Docs](https://docs.beekeeperstudio.io/user_guide/connecting/duckdb/) |
| [SQL Anywhere](https://www.sap.com/products/technology-platform/sql-anywhere.html)  | ⭐ Full Support    |           |    ✅    |      [Features](https://www.beekeeperstudio.io/db/sql-anywhere-client/) |
| [MongoDB](https://www.mongodb.com/)                      | ⭐ Full Support               |          |    ✅    |     [Features](https://www.beekeeperstudio.io/db/mongodb-client/), [Docs](https://docs.beekeeperstudio.io/user_guide/connecting/mongodb/) |
| [Trino](https://trino.io/) / [Presto](https://prestodb.io/) | ⭐ Full Support                |           |    ✅    |    [Features](https://www.beekeeperstudio.io/db/trino-client/), [Docs](https://docs.beekeeperstudio.io/user_guide/connecting/trino/) |
| [SurrealDB](https://surrealdb.com/)                      | ⭐ Full Support               |           |    ✅    |      [Docs](https://docs.beekeeperstudio.io/user_guide/connecting/surrealdb/) |
| [DynamoDB](https://aws.amazon.com/dynamodb/)             | 🧪 Beta Support               |           |    ✅    |      [Features](https://www.beekeeperstudio.io/db/dynamodb-client/), [Docs](https://docs.beekeeperstudio.io/user_guide/connecting/dynamodb/) |
| [Snowflake](https://www.snowflake.com/)                 | ⭐ Full Support               |           |    ✅    |   [Docs](https://docs.beekeeperstudio.io/user_guide/connecting/snowflake/) |
| [SAP HANA](https://www.sap.com/products/technology-platform/hana.html) | ⏳ Coming Soon  |           |    ✅    |   -- |




<!-- SUPPORT_END -->

## إصدارات Beekeeper Studio

يأتي Beekeeper Studio في ملف تنزيل واحد، مع ترقيات من داخل التطبيق للميزات المتقدمة.

نتمنى لو نجعل Beekeeper Studio مجانيًا بالكامل للجميع، لكن بناء برمجيات جيدة عمل شاق ومكلف. نرى أن أسعار إصداراتنا المدفوعة عادلة، وأرجو أن ترى ذلك أيضًا.

👉 [قارن بين إصدارات Beekeeper Studio](https://beekeeperstudio.io/pricing)

## ميزات Beekeeper Studio

أبرز ميزة: إنه سلس 🍫، وسريع 🏎، وستستمتع باستخدامه فعلًا 🥰

- يعمل على عدة منصات حقًا: Windows وMacOS وLinux
- محرر استعلامات SQL مع إكمال تلقائي وتمييز للصياغة
- واجهة بألسنة تبويب، لتعمل على عدة مهام في وقت واحد
- فرز بيانات الجداول وتصفيتها للوصول إلى ما تحتاجه بالضبط
- اختصارات لوحة مفاتيح منطقية
- حفظ الاستعلامات للرجوع إليها لاحقًا
- سجل الاستعلامات المنفّذة، لتجد ذلك الاستعلام الذي نجحت في تشغيله قبل 3 أيام
- سمة داكنة رائعة
- استيراد/تصدير
- نسخ احتياطي/استعادة
- عرض البيانات بصيغة JSON
- والكثير غير ذلك

## نهجنا في تجربة المستخدم

من الأمور التي تزعجنا في محررات SQL وأدوات إدارة قواعد البيانات الأخرى مفتوحة المصدر أنها تتبع نهج "حشو كل ميزة ممكنة"، فتضيف ميزات كثيرة حتى تزدحم الواجهة ويصعب التنقل فيها. أردنا أداة SQL مفتوحة المصدر جميلة المظهر، قوية، وسهلة الاستخدام في الوقت نفسه. لم نجد أداة كهذه، فأنشأنا Beekeeper Studio!

وبوجه عام، المبدأ الذي يوجّهنا هو ألا نبني إلا برمجيات "مريحة" في الاستخدام. وهذا يعني على أقل تقدير أننا نحرص على أن يكون Beekeeper سريعًا وسهل الاستخدام وعصريًا. وإذا أخلّت ميزة جديدة بهذه الرؤية، نتخلى عنها.


## دعم Beekeeper Studio

نحب العمل على Beekeeper Studio، ونود أن نواصل تطويره وتحسينه دائمًا. ولتحقيق ذلك أحتاج إلى مساعدتك.

أفضل طريقة لدعم Beekeeper Studio هي شراء [ترخيص](https://beekeeperstudio.io/pricing) مدفوع. كل عملية شراء تدعم عملنا على Beekeeper Studio مباشرة.

إذا كنت تعمل في شركة وتستخدم Beekeeper Studio في عملك، فالأفضل أن تطلب من مديرك أن [يشتري لك ترخيصًا](https://beekeeperstudio.io/pricing).

وإذا لم تستطع تحمّل تكلفة الترخيص، فاستخدم الإصدار المجاني، فلهذا السبب نوفّره!

شكرًا لدعمك المستمر!


## التوثيق

زر [docs.beekeeperstudio.io](https://docs.beekeeperstudio.io) لتجد أدلة المستخدم والأسئلة الشائعة ونصائح حل المشكلات وغير ذلك.

## الترخيص

الإصدار المجتمعي Beekeeper Studio Community Edition (الشيفرة الموجودة في هذا المستودع) مرخّص بموجب ترخيص GPLv3.

ويحتوي الإصدار Beekeeper Studio Ultimate Edition على ميزات إضافية، وهو مرخّص بموجب [اتفاقية ترخيص تجارية للمستخدم النهائي (EULA)](https://beekeeperstudio.io/legal/commercial-eula/).

العلامات التجارية لـ Beekeeper Studio (العلامات اللفظية والشعارات) ليست مفتوحة المصدر. راجع [إرشادات العلامات التجارية](https://beekeeperstudio.io/legal/trademark/) لمزيد من المعلومات.

الموارد التابعة لجهات خارجية والمضمّنة في التطبيق، مثل أيقونات قواعد البيانات، مذكورة مصادرها ونسبتها في [ATTRIBUTIONS.md](./ATTRIBUTIONS.md).

## إرشادات العلامات التجارية

قد تكون العلامات التجارية مسألة معقدة في المشاريع مفتوحة المصدر، لذلك كيّفنا مجموعة من الإرشادات المعيارية لاستخدام علاماتنا التجارية، وهي إرشادات شائعة في كثير من المشاريع مفتوحة المصدر.

إذا كنت تستخدم تطبيق Beekeeper Studio فقط، ولا تنشئ نسخة متفرعة (fork) منه ولا توزّع شيفرته بأي شكل، فالأرجح أن هذه الإرشادات لا تنطبق عليك.

👉 [إرشادات العلامات التجارية لـ Beekeeper Studio](https://beekeeperstudio.io/legal/trademark/)

## المساهمة في Beekeeper Studio

نرحّب *بأي* مشاركة من المجتمع، حتى لو كنت تشتكي من شيء لا يعجبك في التطبيق!


### اتفاقيات المساهمين

- بناء مجتمع يتّسع للجميع ويرحّب بهم أمر مهم لنا، لذا يُرجى الالتزام بـ[قواعد السلوك](code_of_conduct.md) أثناء مشاركتك في المشروع.

- بمساهمتك في المشروع، فإنك توافق على شروط [إرشادات المساهمين](CONTRIBUTING.md).

### المساهمة دون برمجة

لا تقلق، اقرأ [دليلنا للمساهمة في 10 دقائق دون برمجة](https://github.com/beekeeper-studio/beekeeper-studio/issues/287).

### بناء Beekeeper Studio وتشغيله محليًا

هل تريد كتابة بعض الشيفرة وتحسين Beekeeper Studio؟ تجهيز بيئة العمل سهل على Mac وLinux وWindows.

نستخدم [mise](https://mise.jdx.dev/) لإدارة إصدارات الأدوات.

```bash
# 1. أنشئ نسخة متفرعة (fork) من مستودع Beekeeper Studio (انقر زر fork أعلى يمين هذه الصفحة)
# 2. استنسخ نسختك المتفرعة إلى جهازك:
git clone git@github.com:<your-username>/beekeeper-studio.git beekeeper-studio
cd beekeeper-studio/

# ثبّت الأدوات باستخدام mise
mise install # يثبّت node 24 وpnpm 12

pnpm install # يثبّت الاعتماديات



# الآن يمكنك تشغيل التطبيق:
pnpm run bks:dev ## سيعمل التطبيق الآن
```

**إذا ظهر لك الخطأ `error:03000086:digital envelope routines::initialization error`، فعليك تحديث openssl.**

- على Ubuntu/Debian:
```
sudo apt-get update
sudo apt-get upgrade openssl
```

- على CentOS/RHEL:
```
sudo yum update openssl
```

- على macOS (باستخدام Homebrew):
```
brew update
brew upgrade openssl
```

### أين أُجري التغييرات؟

أصبح هذا المستودع الآن مستودعًا أحاديًا (monorepo)، أي أن الشيفرة موزعة على عدة أماكن، لكن نقاط الدخول المهمة فعلًا قليلة.

كل شيفرة التطبيق موجودة في `apps/studio`، وبعض الشيفرة المشتركة موجودة في `shared/src`، وهي مشتركة مع تطبيقات أخرى.

لتطبيق Beekeeper Studio نقطتا دخول:
- `background.js`: شيفرة جانب Electron التي تتحكم في وظائف النظام الأصلية (native) مثل عرض النوافذ.
- `main.js`: نقطة الدخول لتطبيق Vue.js. يمكنك تتبّع تسلسل مكونات Vue بدءًا من `App.vue` لتصل إلى الشاشة التي تحتاجها.

**بوجه عام لدينا "شاشتان":**
- ConnectionInterface: الاتصال بقاعدة بيانات
- CoreInterface: التعامل مع قاعدة البيانات

### كيف أرسل تغييرًا؟


- ادفع (push) تغييراتك إلى مستودعك، ثم افتح طلب سحب (Pull Request) من صفحتنا على GitHub (هذه الصفحة)
- احرص على كتابة بعض الملاحظات عمّا يفعله تغييرك! وصورة GIF متحركة مرحّب بها دائمًا للتغييرات المرئية.

## ملاحظات للمشرفين على المشروع (يمكن للقارئ العابر تجاهل هذا الجزء)

### مزالق ترقية Electron

هذه العملية مزعجة دائمًا، وستُفشل البناء 9 مرات من كل 10.

بعض الأمور التي يجب مراعاتها عند ترقية Electron:

1. هل يستخدم إصدارًا مختلفًا من node؟ مثلًا Electron-18 يستخدم node 14، و22 يستخدم node 16. وعندها يحتاج الجميع إلى الترقية
2. هل تحتاج node-abi إلى ترقية لتتعرف على إصدار Electron؟ تُستخدم في البناء لجلب الحزم المبنية مسبقًا. عليك ترقيتها في root/package.json#resolutions
3. هل أُهملت أي واجهات برمجية (APIs) أو أُزيلت؟ تأكد من أن كل الميزات التي تتعامل مع واجهات Electron البرمجية ما زالت تعمل، مثل: اختيار ملف، وتكبير نافذة، وتشغيل استعلام، وغير ذلك.


### عملية الإصدار

1. ارفع رقم الإصدار في package.json
2. استبدل محتوى `build/release-notes.md` بأحدث ملاحظات الإصدار، واتبع التنسيق الموجود فيه.
  - شغّل `git log <last-tag>..HEAD --oneline | grep 'Merge pull'` لتجد طلبات السحب المدمجة
2. أنشئ إيداعًا (commit)
3. ادفع إلى master
4. أنشئ وسمًا `git tag v<version>`، ويجب أن يبدأ بالحرف 'v'
5. `git push origin <tagname>`
  - انتظر الآن حتى يكتمل إجراء البناء والنشر على GitHub
6. انشر الإصدار الجديد للعموم
  - افتح الإصدار الجديد بحالة 'draft' في تبويب الإصدارات (Releases) على GitHub، وعدّل الملاحظات، ثم انشره
  - سجّل الدخول إلى snapcraft.io، واسحب الإصدار المرفوع إلى قناة 'stable' لكل معمارية.

ويُفترض أن ينشر هذا أيضًا أحدث نسخة من التوثيق

بعد الإصدار:
1. انسخ ملاحظات الإصدار إلى تدوينة وانشرها على الموقع
2. انشر الرابط في تغريدة
3. شاركه على LinkedIn
4. أرسله إلى القائمة البريدية على SendInBlue


## شكر خاص

ما كان Beekeeper Studio ليوجد لولا [Sqlectron-core](https://github.com/sqlectron/sqlectron-core)، وهي مكتبات قواعد البيانات الأساسية في [مشروع Sqlectron](https://github.com/sqlectron/sqlectron-gui). بدأ Beekeeper Studio بوصفه نسخة متفرعة تجريبية من ذلك المستودع. شكرًا جزيلًا لـ @maxcnunes ولبقية مجتمع Sqlectron.

الترخيص الأصلي لـ sqlectron-core مرفق هنا:

```
Copyright (c) 2015 The SQLECTRON Team

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
'Software'), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED 'AS IS', WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```
