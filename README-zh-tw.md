<!-- Target languages: ["en", "pt-BR", "es", "de","sw", "fr", "el", "ja", "it", "ko", "id", "ar", "zh-CN", "zh-TW"] -->
🌐 [EN](README.md) | [PT-BR](README.pt-br.md) | [ES](README-es.md) | [DE](README-de.md) | [FR](README-fr.md) | [EL](README-el.md) | [JA](README-ja.md) | [IT](README-it.md) | [KO](README-ko.md) | [ID](README-id.md) | [SW](README-sw.md) | [AR](README-ar.md) | [ZH-CN](README-zh-CN.md) | [ZH-TW](README-zh-tw.md)


# Beekeeper Studio

Beekeeper Studio 是一款跨平台 SQL 編輯器和資料庫管理工具，可在 Linux、Mac 和 Windows 上使用。


[下載 Beekeeper Studio](https://beekeeperstudio.io/get-community)

我們提供 macOS、Windows 和 Linux 的二進位檔。

[![image](https://user-images.githubusercontent.com/279769/203650152-4a34af1f-8a38-47cf-a273-d34d1c84feeb.png)](https://beekeeperstudio.io/get)


Beekeeper Studio 可免費下載，並免費提供大量功能，無需註冊、登記或信用卡。此應用程式亦提供部分進階功能，授權費用合理。[在此了解更多](https://beekeeperstudio.io/pricing)


此儲存庫中的大部分程式碼均以 GPLv3 授權開放原始碼。付費功能亦在此儲存庫中，採用商業「原始碼可用」授權。

我們歡迎社群貢獻！


## 支援的資料庫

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

## Beekeeper Studio 的版本

Beekeeper Studio 只需下載一次，即可在應用程式內升級至進階功能。

我們很希望讓所有人都能完全免費使用 Beekeeper Studio，但開發優質軟體既困難又昂貴。我們認為付費版本的定價合理，希望你也這樣認為。

👉 [比較 Beekeeper Studio 各版本](https://beekeeperstudio.io/pricing)

## Beekeeper Studio 功能

首要特點：流暢 🍫、快速 🏎，而且你會真正享受使用它 🥰

- 真正跨平台：Windows、macOS 和 Linux
- 具自動完成和語法醒目提示的 SQL 查詢編輯器
- 分頁介面，方便同時處理多項工作
- 排序和篩選資料表資料，快速找到所需內容
- 合理的鍵盤快速鍵
- 儲存查詢以便日後使用
- 查詢執行記錄，讓你找回 3 天前終於成功的那條查詢
- 出色的深色主題
- 匯入／匯出
- 備份／還原
- 以 JSON 檢視資料
- 還有更多功能

## 我們的使用者體驗理念

我們對其他開放原始碼 SQL 編輯器和資料庫管理工具的一大不滿，是它們採取「包羅萬象」的功能取向，加入太多功能，導致介面雜亂、難以操作。我們想要一款外觀出色、開放原始碼的 SQL 工作台，既強大又易用。找不到合適的，我們便自行建立了 Beekeeper Studio！

總體而言，我們的指引原則是只開發「用起來感覺良好」的軟體。這至少代表我們重視 Beekeeper 的速度、簡單易用和現代化。如果新功能會損害這個願景，我們便會放棄它。


## 支援 Beekeeper Studio

我們熱愛開發 Beekeeper Studio，也希望能永遠持續發展和改進它。為此，我需要你的幫助。

支援 Beekeeper Studio 的最佳方式是購買付費[授權](https://beekeeperstudio.io/pricing)。每一次購買都會直接支援我們在 Beekeeper Studio 上的工作。

如果你在公司工作時使用 Beekeeper Studio，大概應該請你的上司[為你購買授權](https://beekeeperstudio.io/pricing)。

如果你負擔不起授權，請使用免費版本，這正是我們提供免費版本的原因！

感謝你一直以來的支援！


## 文件

請參閱 [docs.beekeeperstudio.io](https://docs.beekeeperstudio.io)，取得使用者指南、常見問題、疑難排解提示等。

## 授權

Beekeeper Studio Community Edition（此儲存庫中的程式碼）採用 GPLv3 授權。

Beekeeper Studio Ultimate Edition 包含額外功能，採用[商業最終使用者協議（EULA）](https://beekeeperstudio.io/legal/commercial-eula/)授權。

Beekeeper Studio 的商標（文字商標和標誌）並非開放原始碼。詳情請參閱我們的[商標指南](https://beekeeperstudio.io/legal/trademark/)。

應用程式隨附的第三方資產（例如資料庫圖示）已在 [ATTRIBUTIONS.md](./ATTRIBUTIONS.md) 中註明出處。

## 商標指南

商標與開放原始碼專案的關係可能相當複雜，因此我們採用了一套許多開放原始碼專案常見的標準商標使用指南。

如果你只是使用 Beekeeper Studio 應用程式，並非以任何方式分支（fork）或散布 Beekeeper Studio 程式碼，這些指南大概不適用於你。

👉 [Beekeeper Studio 商標指南](https://beekeeperstudio.io/legal/trademark/)

## 為 Beekeeper Studio 貢獻

我們歡迎*任何*社群參與。即使你只是因為不喜歡應用程式的某些地方而抱怨，也同樣歡迎！


### 貢獻者協議

- 建立包容、友善的社群對我們很重要，因此參與此專案時請遵循我們的[行為準則](code_of_conduct.md)。

- 為此專案貢獻即代表你同意我們的[貢獻者指南](CONTRIBUTING.md)條款。

### 無需撰寫程式碼也能貢獻

我們已為你準備好相關說明，請閱讀[無需撰寫程式碼、在 10 分鐘內貢獻的指南](https://github.com/beekeeper-studio/beekeeper-studio/issues/287)。

### 在本機編譯和執行 Beekeeper Studio

想撰寫一些程式碼並改進 Beekeeper Studio？在 Mac、Linux 或 Windows 上設定都很簡單。

我們使用 [mise](https://mise.jdx.dev/) 管理工具版本。

```bash
# 1. Fork Beekeeper Studio 儲存庫（點擊此畫面右上角的 fork 按鈕）
# 2. 取得你的 fork：
git clone git@github.com:<your-username>/beekeeper-studio.git beekeeper-studio
cd beekeeper-studio/

# 使用 mise 安裝工具鏈
mise install # 安裝 Node 24 和 pnpm 12

pnpm install # 安裝相依套件



# 現在可以啟動應用程式：
pnpm run bks:dev ## 應用程式將會啟動
```

**如果出現 `error:03000086:digital envelope routines::initialization error`，你需要更新 OpenSSL。**

- 在 Ubuntu/Debian 上：
```
sudo apt-get update
sudo apt-get upgrade openssl
```

- 在 CentOS/RHEL 上：
```
sudo yum update openssl
```

- 在 macOS 上（使用 Homebrew）：
```
brew update
brew upgrade openssl
```

### 應在哪裡進行變更？

此儲存庫現在是一個 monorepo，有多個存放程式碼的位置，但真正重要的進入點只有幾個。

所有應用程式程式碼都在 `apps/studio`，部分共用程式碼在 `shared/src`，並與其他應用程式共用。

Beekeeper Studio 有兩個進入點：
- `background.js` - 這是 Electron 端程式碼，控制顯示視窗等原生功能。
- `main.js` - 這是 Vue.js 應用程式的進入點。你可以從 `App.vue` 開始追蹤 Vue 元件，找出所需的畫面。

**大致上我們有兩個「畫面」：**
- ConnectionInterface - 連線至資料庫
- CoreInterface - 與資料庫互動

### 如何提交變更？


- 將變更推送至你的儲存庫，並從我們的 GitHub 頁面（此頁面）開啟 Pull Request
- 請務必寫一些說明，解釋你的變更內容！如果是視覺變更，附上 GIF 會很受歡迎。

## 維護者備註（一般讀者可忽略）

### 升級 Electron 的注意事項

這總是非常痛苦，而且十有八九會令建置失敗。

升級 Electron 時需要考慮以下事項：

1. 它是否使用不同的 Node 版本？例如 Electron 18 使用 Node 14，22 使用 Node 16。因此所有人都需要升級
2. 是否需要升級 node-abi，才能理解該 Electron 版本？建置時會用它取得預先建置的套件。你需要在 root/package.json#resolutions 中升級它
3. 是否有任何 API 已被棄用或移除？請確保所有與 Electron API 互動的功能仍可運作，例如選取檔案、最大化視窗、執行查詢等。


### 發布流程

1. 提高 package.json 中的版本號
2. 以最新發布說明取代 `build/release-notes.md`，並遵循現有格式。
  - 執行 `git log <last-tag>..HEAD --oneline | grep 'Merge pull'` 找出已合併的 PR
2. 提交
3. 推送至 master
4. 建立標籤 `git tag v<version>`，必須以「v」開頭
5. `git push origin <tagname>`
  - 現在等待 GitHub 上的建置／發布動作完成
6. 將新版本正式發布
  - 前往 GitHub releases 分頁中的新「draft」版本，編輯說明並發布
  - 登入 snapcraft.io，將上傳的版本拖曳至每個架構的「stable」頻道。

這亦應會發布最新文件

發布後：
1. 將發布說明複製到網站的部落格文章
2. 在 Twitter 發布連結
3. 分享至 LinkedIn
4. 透過 SendInBlue 傳送至郵寄清單


## 特別感謝

如果沒有 [Sqlectron-core](https://github.com/sqlectron/sqlectron-core)——即 [Sqlectron 專案](https://github.com/sqlectron/sqlectron-gui) 的核心資料庫程式庫——Beekeeper Studio 便不會存在。Beekeeper Studio 最初是該儲存庫的一個實驗性分支。非常感謝 @maxcnunes 和 Sqlectron 社群的其他成員。

以下為 sqlectron-core 的原始授權：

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
TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```
