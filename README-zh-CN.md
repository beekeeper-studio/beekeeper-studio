<!-- Target languages: ["en", "pt-BR", "es", "de","sw", "fr", "el", "ja", "it", "ko", "id", "ar", "zh-CN"] -->
🌐 [EN](README.md) | [PT-BR](README.pt-br.md) | [ES](README-es.md) | [DE](README-de.md) | [FR](README-fr.md) | [EL](README-el.md) | [JA](README-ja.md) | [IT](README-it.md) | [KO](README-ko.md) | [ID](README-id.md) | [SW](README-sw.md) | [AR](README-ar.md) | [ZH-CN](README-zh-CN.md) | [UK](README-uk.md)


# Beekeeper Studio

Beekeeper Studio 是一款跨平台的 SQL 编辑器和数据库管理器，支持 Linux、Mac 和 Windows。


[下载 Beekeeper Studio](https://beekeeperstudio.io/get-community)

我们为 MacOS、Windows 和 Linux 提供二进制安装包。

[![image](https://user-images.githubusercontent.com/279769/203650152-4a34af1f-8a38-47cf-a273-d34d1c84feeb.png)](https://beekeeperstudio.io/get)


Beekeeper Studio 可免费下载，并免费提供大量功能，无需注册、登记或绑定信用卡。应用也提供一些付费高级功能，授权费用合理。[在此了解更多](https://beekeeperstudio.io/pricing)


本仓库中的大部分代码以 GPLv3 许可证开源。付费功能同样位于本仓库中，采用商业源码可用（source-available）许可证。

我们欢迎社区贡献！


## 支持的数据库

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

Beekeeper Studio 只需下载一次，付费功能可在应用内升级解锁。

我们很希望能让所有人完全免费使用 Beekeeper Studio，但开发一款好软件既费时又费钱。我们认为付费版的定价是合理的，希望你也这么觉得。

👉 [对比 Beekeeper Studio 各版本](https://beekeeperstudio.io/pricing)

## Beekeeper Studio 的功能

最大的特点：顺滑 🍫、快速 🏎，而且你真的会喜欢用它 🥰

- 真正的跨平台：Windows、MacOS 和 Linux
- 带语法高亮和自动补全的 SQL 查询编辑器
- 标签页界面，方便多任务并行
- 表数据排序与筛选，快速找到你需要的内容
- 合理的键盘快捷键
- 保存查询，方便以后再用
- 查询运行历史，找回 3 天前好不容易调通的那条查询
- 出色的深色主题
- 导入/导出
- 备份/恢复
- 以 JSON 形式查看数据
- 还有很多

## 我们对用户体验（UX）的思路

我们对其他开源 SQL 编辑器和数据库管理器的一大不满，是它们走「大杂烩」路线：功能堆得太多，界面变得杂乱、难以操作。我们想要一款好看的开源 SQL 工作台，既强大又易用。找不到合适的，于是我们自己做了 Beekeeper Studio！

总体而言，我们的指引是：只做用起来「感觉好」的软件。也就是说，我们至少重视 Beekeeper 的速度、易用性和现代感。如果某个新功能与这一愿景冲突，我们就砍掉它。


## 支持 Beekeeper Studio

我们热爱开发 Beekeeper Studio，也希望能永远持续壮大和改进它。为此，我需要你的帮助。

支持 Beekeeper Studio 最好的方式是购买付费[许可证](https://beekeeperstudio.io/pricing)。每一份购买都直接支持我们对 Beekeeper Studio 的开发工作。

如果你在公司里用 Beekeeper Studio 办公，大概应该让老板[给你买一份许可证](https://beekeeperstudio.io/pricing)。

如果负担不起许可证，请使用免费版——这正是我们提供免费版的原因！

感谢你一直以来的支持！


## 文档

查看 [docs.beekeeperstudio.io](https://docs.beekeeperstudio.io)，获取用户指南、常见问题、故障排查技巧等内容。

## 许可证

Beekeeper Studio 社区版（本仓库中的代码）采用 GPLv3 许可证。

Beekeeper Studio Ultimate 版包含额外功能，采用[商业最终用户协议（EULA）](https://beekeeperstudio.io/legal/commercial-eula/)。

Beekeeper Studio 的商标（文字商标和徽标）不是开源的。更多信息请查看我们的[商标指南](https://beekeeperstudio.io/legal/trademark/)。

应用中捆绑的第三方资源（例如数据库图标）在 [ATTRIBUTIONS.md](./ATTRIBUTIONS.md) 中标注出处。

## 商标指南

开源项目的商标问题可能比较复杂，因此我们采用了一套许多开源项目通用的标准商标使用指南。

如果你只是使用 Beekeeper Studio 应用，并不以任何方式 fork 或分发 Beekeeper Studio 的代码，这些指南大概与你无关。

👉 [Beekeeper Studio 商标指南](https://beekeeperstudio.io/legal/trademark/)

## 为 Beekeeper Studio 做贡献

我们欢迎*任何*社区参与。哪怕是抱怨你不喜欢应用的某个地方！


### 贡献者协议

- 建设一个包容、友好的社区对我们很重要，因此参与项目时请遵循我们的[行为准则](code_of_conduct.md)。

- 为项目做贡献即表示你同意我们的[贡献者指南](CONTRIBUTING.md)条款。

### 无需写代码也能贡献

我们为你准备好了：阅读我们的[10 分钟无需写代码贡献指南](https://github.com/beekeeper-studio/beekeeper-studio/issues/287)。

### 在本地编译和运行 Beekeeper Studio

想写代码、改进 Beekeeper Studio？在 Mac、Linux 或 Windows 上搭建环境都很简单。

我们使用 [mise](https://mise.jdx.dev/) 管理工具版本。

```bash
# 1. Fork Beekeeper Studio 仓库（点击本页右上角的 fork 按钮）
# 2. 检出你的 fork：
git clone git@github.com:<your-username>/beekeeper-studio.git beekeeper-studio
cd beekeeper-studio/

# 使用 mise 安装工具链
mise install # Installs node 24 and pnpm 12

pnpm install # installs dependencies



# 现在可以启动应用了：
pnpm run bks:dev ## the app will now start
```

**如果你遇到 `error:03000086:digital envelope routines::initialization error`，需要升级 openssl。**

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

### 在哪里修改代码？

本仓库现在是一个 monorepo，有多处代码，但真正重要的入口只有几个。

所有应用代码都在 `apps/studio` 中，一些共享代码在 `shared/src` 中，与其他应用共享。

Beekeeper Studio 有两个入口点：
- `background.js` - Electron 侧代码，控制显示窗口等原生功能。
- `main.js` - Vue.js 应用的入口点。你可以从 `App.vue` 开始顺着 Vue 组件的线索，找到你需要的界面。

**总体上我们有两个「界面」：**
- ConnectionInterface - 连接数据库
- CoreInterface - 与数据库交互

### 如何提交修改？


- 将你的修改推送到你的仓库，并从我们的 GitHub 页面（本页）发起 Pull Request
- 记得写一些说明，讲清你的修改做了什么！对于视觉改动，附上 gif 总是受欢迎的。

## 维护者须知（普通读者可以忽略）

### 升级 Electron 的坑

这件事一向非常痛苦，十有八九会把构建搞坏。

升级 Electron 时需要考虑的几点：

1. 它是否使用了不同的 node 版本。例如 Electron-18 使用 node 14，22 使用 node 16。所以所有人都需要升级
2. node-abi 是否需要升级才能识别该 Electron 版本？构建时用它来获取预编译包。你需要在 root/package.json#resolutions 中升级它
3. 是否有 API 被弃用或移除？确保所有与 Electron API 交互的功能仍能正常工作，比如选择文件、最大化窗口、运行查询等。


### 发布流程

1. 提升 package.json 中的版本号
2. 用最新的发布说明替换 `build/release-notes.md`，遵循其中已有的格式。
  - 运行 `git log <last-tag>..HEAD --oneline | grep 'Merge pull'` 查找已合并的 PR
2. 提交
3. 推送到 master
4. 创建标签 `git tag v<version>`，必须以 'v' 开头
5. `git push origin <tagname>`
  - 现在等待 GitHub 上的构建/发布 action 完成
6. 将新版本正式发布
  - 前往 GitHub releases 标签页新建的「draft」发布，编辑说明并发布
  - 登录 snapcraft.io，将上传的发布拖入各架构的 'stable' 频道。

这也应该会发布最新文档

发布后：
1. 将发布说明复制到网站的博客文章中
2. 在 Twitter 上发布链接
3. 在 LinkedIn 上分享
4. 通过 SendInBlue 向邮件列表发送


## 特别感谢

没有 [Sqlectron-core](https://github.com/sqlectron/sqlectron-core)（来自 [Sqlectron 项目](https://github.com/sqlectron/sqlectron-gui) 的核心数据库库），就不会有 Beekeeper Studio。Beekeeper Studio 最初是那个仓库的一个实验性 fork。特别感谢 @maxcnunes 和 Sqlectron 社区的其他成员。

sqlectron-core 的原始许可证附在此处：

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
