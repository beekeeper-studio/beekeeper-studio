<!-- Target languages: ["en", "pt-BR", "es", "de","sw", "fr", "el", "ja", "it", "ko", "id", "ar", "zh-CN", "uk"] -->
🌐 [EN](README.md) | [PT-BR](README.pt-br.md) | [ES](README-es.md) | [DE](README-de.md) | [FR](README-fr.md) | [EL](README-el.md) | [JA](README-ja.md) | [IT](README-it.md) | [KO](README-ko.md) | [ID](README-id.md) | [SW](README-sw.md) | [AR](README-ar.md) | [ZH-CN](README-zh-CN.md) | [UK](README-uk.md)


# Beekeeper Studio

Beekeeper Studio — це кросплатформний SQL-редактор і менеджер баз даних для Linux, Mac і Windows.


[Завантажити Beekeeper Studio](https://beekeeperstudio.io/get-community)

Ми публікуємо бінарні збірки для MacOS, Windows і Linux.

[![image](https://user-images.githubusercontent.com/279769/203650152-4a34af1f-8a38-47cf-a273-d34d1c84feeb.png)](https://beekeeperstudio.io/get)


Beekeeper Studio можна завантажити безкоштовно, і він має багато безоплатних функцій — без реєстрації, облікового запису чи кредитної картки. Застосунок також пропонує преміум-функції за помірною ціною ліцензії. [Дізнатися більше тут](https://beekeeperstudio.io/pricing)


Більша частина коду в цьому репозиторії є відкритим ПЗ під ліцензією GPLv3. Платні функції також містяться в цьому репозиторії під комерційною ліцензією з доступним вихідним кодом.

Ми вітаємо внески спільноти!


## Підтримувані бази даних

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

## Видання Beekeeper Studio

Beekeeper Studio — це єдине завантаження з можливістю оновлення до преміум-функцій прямо в застосунку.

Хотілося б зробити Beekeeper Studio повністю безкоштовним для всіх, але створення якісного програмного забезпечення — це складна й дорога праця. Платні видання мають справедливу ціну, і ми сподіваємося, що ви погодитеся.

👉 [Порівняти видання Beekeeper Studio](https://beekeeperstudio.io/pricing)

## Можливості Beekeeper Studio

Головна перевага: він плавний 🍫, швидкий 🏎, і користуватися ним справді приємно 🥰

- Справжня кросплатформність: Windows, MacOS і Linux
- SQL-редактор запитів з автодоповненням і підсвічуванням синтаксису
- Інтерфейс із вкладками для багатозадачності
- Сортування та фільтрація даних таблиць, щоб знаходити саме те, що потрібно
- Зручні комбінації клавіш
- Збереження запитів на потім
- Історія виконання запитів, щоб знайти той самий запит, який працював 3 дні тому
- Чудова темна тема
- Імпорт / експорт
- Резервне копіювання / відновлення
- Перегляд даних у форматі JSON
- І ще багато іншого

## Підхід до UX

Одне з розчарувань в інших SQL-редакторах і менеджерах баз даних з відкритим кодом полягає в тому, що вони додають усе підряд, через що інтерфейс стає перевантаженим і складним для навігації. Потрібен був красивий SQL workbench із відкритим кодом — потужний, але водночас простий у використанні. Такого не знайшлося, тож ми створили Beekeeper Studio!

Загалом головний орієнтир — створювати програмне забезпечення, яким приємно користуватися. Це щонайменше означає, що Beekeeper має бути швидким, зрозумілим і сучасним. Якщо нова функція порушує це бачення, від неї відмовляються.


## Підтримка Beekeeper Studio

Команда любить працювати над Beekeeper Studio і хоче розвивати та покращувати його й надалі. Для цього потрібна ваша допомога.

Найкращий спосіб підтримати Beekeeper Studio — придбати платну [ліцензію](https://beekeeperstudio.io/pricing). Кожна покупка напряму підтримує роботу над Beekeeper Studio.

Якщо ви користуєтеся Beekeeper Studio на роботі в компанії, варто попросити керівника [придбати ліцензію](https://beekeeperstudio.io/pricing).

Якщо ви не можете дозволити собі ліцензію, користуйтеся безкоштовною версією — саме для цього вона й існує!

Дякуємо за вашу постійну підтримку!


## Документація

Перегляньте [docs.beekeeperstudio.io](https://docs.beekeeperstudio.io), щоб знайти посібники користувача, поширені запитання, поради щодо усунення несправностей тощо.

## Ліцензія

Beekeeper Studio Community Edition (код у цьому репозиторії) ліцензовано за ліцензією GPLv3.

Beekeeper Studio Ultimate Edition містить додаткові функції та ліцензується за [комерційною ліцензійною угодою (EULA)](https://beekeeperstudio.io/legal/commercial-eula/).

Торговельні марки Beekeeper Studio (словесні знаки та логотипи) не є відкритим кодом. Детальніше див. у [правилах використання торговельних марок](https://beekeeperstudio.io/legal/trademark/).

Сторонні ресурси, включені в застосунок (наприклад, іконки баз даних), зазначені в [ATTRIBUTIONS.md](./ATTRIBUTIONS.md).

## Правила використання торговельних марок

Торговельні марки в проєктах з відкритим кодом можуть бути складними, тому тут адаптовано набір стандартних правил, поширених у багатьох таких проєктах.

Якщо ви просто користуєтеся застосунком Beekeeper Studio і не створюєте форк та не розповсюджуєте код Beekeeper Studio, ці правила, найімовірніше, вас не стосуються.

👉 [Правила використання торговельних марок Beekeeper Studio](https://beekeeperstudio.io/legal/trademark/)

## Участь у розробці Beekeeper Studio

Вітається *будь-яка* участь спільноти. Навіть якщо ви просто повідомляєте про те, що вам не подобається в застосунку!


### Угоди для контриб'юторів

- Створення інклюзивної та доброзичливої спільноти є важливим, тому під час взаємодії з проєктом дотримуйтеся [кодексу поведінки](code_of_conduct.md).

- Роблячи внесок у проєкт, ви погоджуєтеся з умовами [правил для контриб'юторів](CONTRIBUTING.md).

### Як зробити внесок без кодування

Перегляньте [посібник про те, як зробити внесок за 10 хвилин без кодування](https://github.com/beekeeper-studio/beekeeper-studio/issues/287).

### Збірка та запуск Beekeeper Studio локально

Хочете писати код і покращувати Beekeeper Studio? Налаштування просте на Mac, Linux або Windows.

Для керування версіями інструментів використовується [mise](https://mise.jdx.dev/).

```bash
# 1. Fork the Beekeeper Studio Repo (click fork button at top right of this screen)
# 2. Check out your fork:
git clone git@github.com:<your-username>/beekeeper-studio.git beekeeper-studio
cd beekeeper-studio/

# Use mise to install toolchain
mise install # Installs node 24 and pnpm 12

pnpm install # installs dependencies



# Now you can start the app:
pnpm run bks:dev ## the app will now start
```

**Якщо виникає помилка `error:03000086:digital envelope routines::initialization error`, потрібно оновити openssl.**

- В Ubuntu/Debian:
```
sudo apt-get update
sudo apt-get upgrade openssl
```

- У CentOS/RHEL:
```
sudo yum update openssl
```

- У macOS (за допомогою Homebrew):
```
brew update
brew upgrade openssl
```

### Де вносити зміни?

Цей репозиторій є монорепозиторієм: код розподілено між кількома місцями, але основних точок входу лише дві.

Весь код застосунку міститься в `apps/studio`, частина спільного коду — у `shared/src`. Він використовується спільно з іншими застосунками.

Beekeeper Studio має дві точки входу:
- `background.js` — код на стороні Electron, який керує нативними діями, зокрема відображенням вікон.
- `main.js` — точка входу для застосунку Vue.js. Щоб знайти потрібний екран, можна рухатися по Vue-компонентах від `App.vue`.

**Зазвичай є два «екрани»:**
- ConnectionInterface — підключення до БД
- CoreInterface — взаємодія з базою даних

### Як надіслати зміни?


- Відправте зміни у свій репозиторій і відкрийте Pull Request на цій сторінці GitHub.
- Обов'язково опишіть, що роблять ваші зміни! Для візуальних змін завжди доречно додати gif.

## Нотатки для мейнтейнерів (випадкові читачі можуть проігнорувати)

### Особливості оновлення Electron

Це завжди непросто й у 9 випадках із 10 ламає збірку.

Що потрібно врахувати під час оновлення Electron:

1. Чи використовується інша версія node? Наприклад, Electron 18 використовує node 14, а 22 — node 16. Тож оновлюватися мають усі.
2. Чи потрібно оновити node-abi, щоб він підтримував версію electron? Це використовується під час збірки для завантаження готових пакетів. Потрібно оновити значення в root/package.json#resolutions.
3. Чи застаріли або були видалені якісь API? Переконайтеся, що всі функції, які взаємодіють із Electron API, досі працюють: вибір файлу, розгортання вікна, виконання запиту тощо.


### Процес релізу

1. Оновіть номер версії у package.json
2. Замініть `build/release-notes.md` найновішими нотатками про реліз. Дотримуйтеся наявного формату.
  - виконайте `git log <last-tag>..HEAD --oneline | grep 'Merge pull'`, щоб знайти змерджені PR
2. Закомітьте
3. Відправте в master
4. Створіть тег `git tag v<version>`. Він має починатися з 'v'
5. `git push origin <tagname>`
  - Тепер зачекайте, поки завершиться GitHub Action для збірки/публікації
6. Опублікуйте новий реліз
  - Перейдіть до нової чернетки релізу на вкладці releases на GitHub, відредагуйте нотатки й опублікуйте
  - Увійдіть на snapcraft.io і перетягніть завантажений реліз у канал 'stable' для кожної архітектури.

Це також має опублікувати найновішу документацію

Після релізу:
1. Скопіюйте нотатки про реліз у допис у блозі, опублікуйте на сайті
2. Опублікуйте посилання у Twitter
3. Поділіться в LinkedIn
4. Надішліть розсилку через SendInBlue


## Велика подяка

Beekeeper Studio не існував би без [Sqlectron-core](https://github.com/sqlectron/sqlectron-core), базових бібліотек для роботи з базами даних із [проєкту Sqlectron](https://github.com/sqlectron/sqlectron-gui). Beekeeper Studio починався як експериментальний форк цього репозиторію. Велика подяка @maxcnunes та решті спільноти Sqlectron.

Тут наведено оригінальну ліцензію sqlectron-core:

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
