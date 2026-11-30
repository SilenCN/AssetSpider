# 配置

> 项目总览：[README](../Readme.md) · 相关：[采集能力](collecting.md) · [API](api.md)

## 系统设置：在线配置、即时生效

侧边栏「系统设置」（管理员）把原先散落的**采集运行时配置**收拢到一处，保存后**无需重启**即可生效，并写回 `conf/config.yaml`，下次启动依旧保留。可编辑项及其含义由 `GET /api/settings/v1` 的 `fields[]` 元信息驱动前端渲染：

| 配置项 | 说明 | 范围 |
| --- | --- | --- |
| `maxConcurrent` | 同时运行的任务数（原任务页并发上限），即时调整限流器 | 1..64 |
| `timeoutSeconds` | 单次 HTTP 请求超时，下一次请求即用新值 | >0 |
| `maxPages` | 单次采集最大页数，站点单独配置时以站点为准 | >0 |
| `pageSize` | 每页条数，0 表示由站点返回决定 | ≥0 |
| `defaultIncrementalHours` | 站点未配置时的增量时间窗（接口 `h` 参数） | >0 |
| `retryTimes` | 失败自动重试次数 | ≥0 |
| `retryBackoffSeconds` | 重试首次退避秒数，之后翻倍、上限 30 秒 | >0 |
| `progressSaveSeconds` | 运行中进度落库间隔 | >0 |
| `pageIntervalMs` | **全局每页间隔**（相邻两页之间的等待），降低对站点请求频率、避免被限流封禁；0 表示不限速（全速采集）。站点可配 `pageIntervalMs` 覆盖它（-1 表示跟随本全局值）。运行中的任务从下一页起立即生效，暂停 / 停机时立即中断等待 | 0..60000 毫秒 |
| `userAgent` | 采集接口 UA | 字符串 |

数据库后端（新增，可在「系统设置」页面在线编辑并写回 `conf/config.yaml`）：

| 配置项 | 说明 | 范围 |
| --- | --- | --- |
| `driver` | 数据库驱动，`sqlite`（默认）或 `mysql` | sqlite\|mysql |
| `path` | `driver=sqlite` 时的文件路径，相对或绝对路径 | 字符串 |
| `dsn` | `driver=mysql` 时的连接串（含账号密码）；编辑页**不回显明文**，留空表示保持已保存值，避免误清空 | 字符串 |
| `maxOpenConns` | MySQL 连接池上限，`<=0` 用默认 16 | ≥0 |
| `maxIdleConns` | MySQL 空闲连接上限，`<=0` 用默认（上限一半） | ≥0 |
| `connMaxLifetimeMin` | MySQL 连接最长存活分钟数，`<=0` 用默认 30 | ≥0 |

> **重启生效**：`driver` / `dsn` / `path` 切换数据库后端需**重启服务**才生效——连接池在启动时建立、运行期不热加载；`maxOpenConns` / `maxIdleConns` / `connMaxLifetimeMin` 同样在下次建立连接时应用，建议一并重启。被 `ASSETSPIDER_DB_*` 环境变量接管的字段**按字段粒度**标记只读：只有被对应变量接管的那个字段不可编辑，其余字段仍可在线修改（例如部署只用 `ASSETSPIDER_DB_PATH` 固定数据文件位置时，仅 `path` 只读，`driver` / `dsn` / 连接池依然可改）。保存后写回 `conf/config.yaml` 的 `database` 段、下次启动沿用；校验失败返回 `400`，环境变量锁定的字段被改动时返回明确原因（`dsn` 留空表示保留现有连接串，不算改动）。

> **一键重启**：改完需要重启才生效的项（数据库后端 / 启动项）后，直接在设置页「服务维护 → 重启服务」即可，无需登录服务器执行 `systemctl restart`。服务会先停止接收新请求、等待在途请求（最长 10 秒）与运行中的采集任务收尾（最多约 3 秒）、关闭数据库，再用**同一可执行文件与同一组参数**原地重建进程（`exec` 替换镜像，PID 不变，因此 systemd 不会把它当成退出）。页面在重启后轮询健康检查并自动刷新配置。未完成的采集任务仍会在下次启动时自动恢复。
>
> **保存前可先测试**：数据库卡片里的「测试连接」按钮会把当前表单配置发给 `POST /api/settings/v1/database/test`，后端只建立一条临时连接并 `Ping`、不迁移表结构、不写盘、也不替换运行中的连接，成功返回 `{ok:true}`、失败返回 `{ok:false,error}`；DSN 留空且为 MySQL 时会沿用当前已配置的连接串，因此「保持现有连接串」也能被实测。

实现要点：

- **运行时热更新**：`config.Store` 持锁保存配置快照。采集循环与 Fetcher 每页 / 每请求读最新值（超时用 `context.WithTimeout` 逐请求应用，无共享 client 字段的竞争）；`maxConcurrent` 由 `CrawlService.ApplyLive` 同步到限流器；`pageIntervalMs` 每页翻页前重新读取，改完从下一页起生效；站点级间隔优先于全局（站点值为 -1 时跟随全局），站点在「站点配置」里改完同样下一页生效；等待期间若任务被暂停 / 服务停机则通过 `ctx.Done()` 立即醒来，不会空等整个间隔。
- **持久化且不丢注释**：写回只改 `collector` 段里认识的键，用 `yaml.Node` 逐节点更新并**保留其余配置、注释与顺序**，先写临时文件再 rename；老配置缺失的键会自动补齐。
- **环境变量优先**：由 `ASSETSPIDER_COLLECTOR_*` / `ASSETSPIDER_DB_*` 接管的字段在页面标为「环境变量」只读——在线改动会被下次启动的环境变量覆盖，因此直接禁止修改，请在启动环境里调整。`server` / `web` / `auth` 等仍为**启动项只读值**（改这些需编辑配置文件并重启）；`database` 段现已可在「系统设置」页面在线编辑并写回 `conf/config.yaml`，但**数据库后端（driver / dsn / path）切换需重启服务才生效**（连接池在启动时建立、运行期不热加载），详见下文「数据库后端」小节。
- **接口**：`GET /api/settings/v1` 登录可读，`PUT /api/settings/v1` **仅管理员**；支持只提交部分字段（未提交字段保持原值）。校验失败返回 `400`，环境变量锁定的字段被改动时返回明确原因。

## 配置文件 `conf/config.yaml`

```yaml
server:
  addr: ":8080"
database:
  driver: "sqlite"             # sqlite（默认）| mysql
  path: "data/assetspider.db"  # driver=sqlite 时的文件路径，相对或绝对路径
  dsn: ""                      # driver=mysql 时的连接串，含账号密码，切勿提交到公开仓库
  max_open_conns: 16           # MySQL 连接池上限，<=0 用默认 16
  max_idle_conns: 8            # MySQL 空闲连接上限，<=0 用默认（上限一半）
  conn_max_lifetime_minutes: 30 # MySQL 连接最长存活分钟数，<=0 用默认 30
web:
  dir: "web/dist"
collector:
  timeout_seconds: 20            # 单次接口请求超时
  max_pages: 5000                # 单次采集最大页数
  page_size: 0                   # 0 = 由站点决定；>0 附加 limit
  user_agent: "AssetSpider/1.0 (+maccms-json-collector)"
  default_incremental_hours: 24  # 站点未配置时的增量时间窗
  max_concurrent: 3              # 同时运行的采集任务上限，超出的排队；可在「系统设置」页在线修改并持久化
  retry_times: 2                 # 失败后自动重试次数（0 = 不重试），从失败页续采
  retry_backoff_seconds: 3       # 首次重试等待秒数，之后翻倍，上限 30 秒
  progress_save_seconds: 60      # 运行中任务把进度与站点影片总数写库的间隔（秒）
  page_interval_ms: 0            # 相邻两页之间的间隔（毫秒），0 = 不限速；降低对站点请求频率
auth:
  token_ttl_hours: 168           # 登录令牌有效期（小时），默认 7 天
  bcrypt_cost: 10                # 密码哈希强度，4..31，越大越慢
log:
  dir: "logs"                    # 日志目录（相对工作目录或绝对路径）
  max_size_mb: 5                 # 单个日志文件大小上限（MB），写满即滚动
  max_backups: 5                 # 保留的历史日志份数，0 表示不保留备份
```

环境变量覆盖：`ASSETSPIDER_SERVER_ADDR`、`ASSETSPIDER_DB_PATH`、`ASSETSPIDER_WEB_DIR`、
`ASSETSPIDER_DB_DRIVER` / `ASSETSPIDER_DB_DSN` / `ASSETSPIDER_DB_MAX_OPEN_CONNS` / `ASSETSPIDER_DB_MAX_IDLE_CONNS` / `ASSETSPIDER_DB_CONN_MAX_LIFETIME`、
`ASSETSPIDER_AUTH_TOKEN_TTL_HOURS` / `ASSETSPIDER_AUTH_BCRYPT_COST`，
`ASSETSPIDER_LOG_DIR` / `ASSETSPIDER_LOG_MAX_SIZE_MB` / `ASSETSPIDER_LOG_MAX_BACKUPS`，以及
`ASSETSPIDER_COLLECTOR_TIMEOUT` / `_MAX_PAGES` / `_PAGE_SIZE` / `_DEFAULT_HOURS` / `_MAX_CONCURRENT` / `_RETRY_TIMES` / `_RETRY_BACKOFF` / `_PROGRESS_SAVE` / `_PAGE_INTERVAL` / `_USER_AGENT`
（旧变量名 `_PARALLEL` 仍兼容，等价于 `_MAX_CONCURRENT`）。

数据库后端选择（该项现已可在「系统设置」页面在线修改，但**切换后端需重启服务才生效**，详见上文「数据库后端」小节）：

- **driver=sqlite（默认）**：沿用 `path` 指向的本地 SQLite 文件，单连接、无需额外服务，适合单机与小数据量。
- **driver=mysql**：忽略 `path`，改走 `dsn` 连接串；连接池参数（max_open_conns / max_idle_conns / conn_max_lifetime）仅对 MySQL 生效。首次启动自动建表（`utf8mb4`），关键词检索走 **InnoDB FULLTEXT + ngram 分词器**（见下文），索引在后台异步建立、建好前自动降级为 `LIKE`，结果与 SQLite 分支完全一致。
- **新库列型**：影片表 68 个标准字段按 MacCMS V10 官方实际长度建列——短字段 `varchar(N)`（`vod_name` 255、`vod_director` 1024、`vod_area` 128 等），长文本 / 解析后数组为 `mediumtext`（`vod_content`、`vod_play_url`、`vod_play_list` 等），主演 `vod_actor` 与图片 `vod_pic` 因长度不可预估而用 `text`。所有字段在 Go 侧仍是字符串，保留站点原始值。此项**只为新库设计**（老库不做数据搬迁），详见架构文档。
`-config` 指定其他配置文件，未填写的字段沿用默认值。
`collector` 段的全部字段都可在页面「系统设置」里在线修改：保存即写回本文件并让运行中的采集器立即用上新值；被上面的 `ASSETSPIDER_COLLECTOR_*` 环境变量接管的字段在页面标为只读，需改启动环境后重启。

## 日志（落盘与滚动）

服务日志同时输出到控制台和 `log.dir` 目录下的 `assetspider.log`：标准库日志、采集日志与 Gin 访问日志都写入同一文件，控制台保留同步输出。单文件写满 `max_size_mb` 后自动滚动，当前文件改名为 `assetspider.1.log`，旧备份依次后移、序号越小越新，最多保留 `max_backups` 份（`0` 表示不保留备份，只覆盖当前文件）。写入器并发安全，进程重启后以追加方式打开并计入已有大小，不会因重启导致单文件无限增长；单条日志超过阈值也不会陷入反复滚动。

| 配置项 | 说明 | 默认值 |
| --- | --- | --- |
| `dir` | 日志目录，相对工作目录或绝对路径 | `logs` |
| `max_size_mb` | 单个日志文件大小上限（MB），必须 > 0 | `5` |
| `max_backups` | 保留的历史备份份数，≥ 0 | `5` |

日志配置属于**启动项**：在 `conf/config.yaml` 的 `log` 段修改后需重启服务生效，也可用 `ASSETSPIDER_LOG_*` 环境变量覆盖（页面「系统设置 → 启动项」只读展示，不在在线热更范围）。Docker 部署时建议把宿主目录挂到容器内 `/app/logs` 做持久化，详见[打包](packaging.md#docker-镜像飞牛应用中心)。

## 站点配置字段（存在数据库 `sources` 表）

| 字段 | 说明 |
| --- | --- |
| `name` | 站点名称 |
| `apiBase` | JSON 接口完整地址，如 `https://site.com/api.php/provide/vod/` |
| `format` | 采集格式，现支持 `maccms_json`（苹果CMS V10 Provide，默认）/ `seacms_json`（海洋CMS） |
| `extraParams` | 附加查询参数，如 `t=1&wd=电影`；可覆盖默认 `ac=videolist` |
| `parseApi` | 视频解析地址，播放时拼在播放地址前，如 `https://jx.example.com/?url=`；支持 `{url}` 占位符，留空表示不使用解析 |
| `playDomain` | 视频播放域名，播放时替换原播放地址的协议与域名，如 `https://cdn.example.com`（只写域名时自动补 `https://`），留空表示不替换 |
| `picApi` | 图片解析/代理地址，展示封面等图片时拼在原图片地址前，如 `https://img.example.com/proxy?url=`；支持 `{url}` 占位符，留空表示不使用 |
| `picDomain` | 图片域名，展示时替换原图片地址的协议与域名，如 `https://img.example.com`；与播放域名互相独立，留空表示不替换 |
| `enabled` | 是否参与「批量采集」 |
| `incrementalHours` | 增量时间窗（对应 `h`），0 表示使用全局默认值 |
| `maxPages` | 单次采集最大页数，0 表示使用全局值 |
| `pageIntervalMs` | 站点级每页间隔（毫秒），**优先于全局** `collector.page_interval_ms`；-1 表示跟随全局，0 表示不限速，其余 0..60000 为该站点自己的间隔 |
| `scheduleEnabled` | 是否启用该站点的定时增量采集 |
| `scheduleCron` | 5 段 cron 表达式（分 时 日 月 周），如 `0 3 * * *`；启用时必填 |
| `scheduleLastAt` | 只读：上次定时触发时刻，用于同一分钟去重 |
| `nextScheduleAt` | 只读：按 cron 现算的下次触发时刻（仅站点列表返回，不落库） |
| `subscriptionId` | 只读：站点来源订阅 ID，`0` 表示手动添加；刷新该订阅会覆盖这里的配置 |

`pg`、`h` 由采集器强制写入，不会被附加参数干扰。定时规则见 [定时增量采集](collecting.md#定时增量采集站点级-cron)；从远程地址批量同步站点的做法见 [站点配置订阅](collecting.md#站点配置订阅远程分发)。

## 站点配置 JSON 导入 / 导出

用于备份、迁移或批量建站。「站点列表」右上角有**导出 JSON**（所有登录用户可用，只导出自己可见的站点）与**导入 JSON**（仅管理员）按钮。

- `GET /api/sources/v1/export` 返回 JSON 附件（`Content-Disposition` 已带文件名）；前端另存为 `assetspider-sources-<时间戳>.json`。
- `POST /api/sources/v1/import` 直接提交 JSON 文件原文（`Content-Type: application/json`，上限 2 MB）。

导出格式只含可编辑字段，**不含** ID、影片数、上次采集状态、增量游标、时间戳等运行时数据，所以文件可以直接导入另一个实例，也不会覆盖目标实例的采集状态：

```json
{
  "version": 1,
  "exportedAt": "2026-11-09T12:00:00Z",
  "sources": [
    {
      "name": "某某资源站", "apiBase": "https://site.com/api.php/provide/vod/",
      "format": "maccms_json", "extraParams": "", "enabled": true,
      "incrementalHours": 24, "maxPages": 0, "pageIntervalMs": -1,
      "scheduleEnabled": false, "scheduleCron": "",
      "parseApi": "", "playDomain": "", "picApi": "", "picDomain": ""
    }
  ]
}
```

导入规则：

- 接受三种 JSON 形态：上面的导出文件（含 `sources` 数组）、裸站点数组 `[{...}, {...}]`、单条站点对象 `{...}`。
- 按**站点名称**（忽略大小写与首尾空白）匹配已有配置：命中则更新（保留原 ID、采集状态与增量游标），未命中则新建；同一文件里出现同名配置也不会产生重复站点，因此**重复导入是安全的**。
- 逐条走与手工新增/编辑相同的校验（名称、http(s) 接口地址、格式、地址规范化等）。某一条失败只记入 `issues`，其余条目照常导入；响应形如 `{"total":4,"created":1,"updated":2,"failed":1,"issues":[{"index":3,"name":"坏站点","error":"参数无效: ..."}]}`。
- 导入只允许管理员，普通用户调用返回 403；导入成功后前端会刷新站点、影片、分类等数据。

**站点名称全系统唯一**：手工「新增站点」（`POST /api/sources/v1`）与「编辑站点」（`PUT /api/sources/v1/:id`）都按名称（忽略大小写与首尾空白）查重。重名时新建返回 `409`、改名改成另一条已存在站点也返回 `409`；改名成「自身」（含仅大小写差异）则允许。导入的「重名即更新」是这条规定在批量场景下的互补——手工建站不允许重名，要改已有站点就走编辑或导入。

## 检索与索引

影片列表是读得最重的接口：一次请求完成「关键词 + 站点 / 分类筛选 + 排序 + 分页」。标签 / 地域 / 年份筛选与评分排序已移除，索引与查询按保留的链路设计。接口**不返回命中总数**，也就不做任何 `COUNT` 全表扫描；列表只 `SELECT` 卡片字段，完整记录在点开影片时按 id 单独返回。

**B-Tree 复合索引**（`model` 里的 GORM 标签，`AutoMigrate` 自动建）：

| 索引 | 列 | 服务的查询 |
| --- | --- | --- |
| `idx_source_vod` | (source_id, vod_id) 唯一 | 采集 upsert、vod_id 反查主键 |
| `idx_videos_source_time` | (source_id, vod_time) | 单站点按更新时间排序 / 翻页 |
| `idx_videos_source_id` | (source_id, id) | 单站点 + 默认 id 倒序 |
| `idx_videos_category_id` | (category_id) | 分类筛选、按分类聚合影片数 |
| `idx_categories_source_type` | (source_id, type_id) | 采集时按 `type_pid` 归树找父分类 |
| `idx_jobs_source_mode` | (source_id, mode, id) | 取「本站点本模式最近一条任务」判断续采 |

SQLite 的索引末尾隐含 rowid（即 `id`），所以 `(source_id, vod_time)` 同时满足 `ORDER BY vod_time DESC, id DESC`，不必再补 id 列。

`vod_name` / `hash` 的单列索引、评分排序的两条表达式索引、以及年份的 `idx_videos_vod_year` 已移除：关键词检索走下面的倒排索引，前置通配符的 `LIKE` 用不上 B-Tree；`hash` 只在 Go 侧比对内容指纹；年份不再参与筛选。历史库里已建出的这几个索引由启动时幂等的 `DROP INDEX IF EXISTS` 清理，删索引本身不需要重算统计信息。

**关键词索引（FTS5 + bigram）**：关键词检索原来是对 6 列做 `LIKE '%词%'`，前置通配符让索引彻底失效，每次搜索全表扫描。现在按长度分三条路径，参与检索的列始终一致：`vod_name / vod_en / vod_actor / vod_director / vod_class / vod_area`。

| 关键词长度 | 走哪套索引 | 实现 |
| --- | --- | --- |
| ≥ 3 字 | `videos_fts`（FTS5 trigram） | `ensureVideoSearch` 幂等建外部内容表（`content='videos'`，正文不复制第二份）+ 三条同步触发器；短语查询把任意子串匹配变成倒排查找 |
| = 2 字 | `video_bigrams` | 六列各自切成连续两字符片段，存 `(gram, video_id)` 主键倒排表；`gram = LOWER(?)` 直接命中主键 |
| 1 字 | 无 | 回退主表六列 `LIKE`。FTS5 是外部内容表、正文不落索引，绕它做 `LIKE` 要按 rowid 逐行回主表取值，实测反而比直接顺序扫主表慢约 30%（15 万行库 140 ms → 200 ms） |

trigram 把文本切成三字符片段，天然支持中文子串与英文子串；默认的 unicode61 按词切分，中文整句会变成一个词，搜「流浪」永远命中不了「流浪地球」。但它**物理上无法为 2 字查询建立片段**（实测 `MATCH '"测试"'` 恒返回 0 行），所以两字单独建 bigram 倒排表；单纯把阈值改成 2 会让两字搜索从「慢」变成「一个结果都搜不到」。

> **2 字索引的同步与回灌**：`video_bigrams` 由 `videos` 上的三条触发器维护，`AFTER UPDATE OF` 只限定六个检索列，刷新 `last_seen_at` 不会重算片段；`video_bigram_state` 记录回灌进度。启动时**只同步建表与触发器（毫秒级）**，历史数据由启动后的后台任务按主键分批（每批 5000 行）`INSERT OR IGNORE` 补齐，每批提交后写进度，被打断可续跑、不会从头重来。
>
> **为什么回灌必须异步**：一次性回灌在大库上要几分钟。曾把它放在 `repository.Open` 里同步执行，结果 54 万行的生产库部署时服务迟迟不监听，健康检查等满 180 秒后回滚，回滚又 kill 掉回灌——形成每次部署都失败、回灌永远做不完的死循环（与早期 v7 同类问题）。现在后台任务用**独立的 SQLite 连接**（不占主连接池的 `SetMaxOpenConns(1)`）、每批之间让出 30 ms、连接串统一带 `_pragma=busy_timeout(30000)`（写在 DSN 上，每个新建连接都生效），服务启动后立刻可响应，实测回灌期间在线读最大延迟 1 ms。完成前两字检索降级走 `LIKE`，结果始终正确；完成后查询侧动态读一次状态表即切到倒排表，无需重启。回灌只插入新表、不改写 `videos`，也不触发 `PRAGMA user_version` 升级。
>
> **评分排序已移除**：此前 `score_desc` / `score_asc` 依赖 `CAST(NULLIF(TRIM(vod_score),'') AS REAL)` 上的两条表达式索引 `idx_videos_score_desc` / `idx_videos_score_asc`，生产 54 万行库首次同步创建曾耗时约 **165 秒**、一度把健康检查窗口逼到极限。评分排序能力下线后，这两条索引由 `dropRetiredVideoIndexes` 幂等 `DROP INDEX IF EXISTS` 清理，启动路径不再有任何同步 `CREATE INDEX`，也不必再为它放宽 `HEALTH_TIMEOUT`（详见[部署](deployment.md)）。这与分钟级、必须放后台的 bigram 回灌不是一回事。
>
> **边界与降级**：若底层 SQLite 未编译 FTS5，建表失败只打日志并整体退回 `LIKE`；bigram 表建立 / 回灌失败同样只降级，都不影响启动。1 字关键词仍走 `LIKE` 全表扫描。
>
> **存储代价**：15 万条影片的库从 73 MB 涨到 105 MB（+43%，主要是 6 列文本的 trigram 倒排表）；在大文本量的真实库上，bigram 倒排表额外约 +12%（578 MB → 650 MB，272 万条片段，含按 `video_id` 反查的二级索引）。若要压缩，可只把真正会被搜索的列放进索引，代价是这几列以外的字段不再参与关键词检索。

**MySQL 后端的关键词检索**：`driver=mysql` 时不再有 FTS5 / bigram，统一用 InnoDB 的 **FULLTEXT 索引 + ngram 分词器**（`ALTER TABLE videos ADD FULLTEXT INDEX ft_videos_search (...) WITH PARSER ngram`）。ngram 把中文切成 2 字片段，因此 **2 字及以上**都走 `MATCH(...) AGAINST (? IN BOOLEAN MODE)`、1 字回退六列 `LIKE`，参与检索的六列与 SQLite 分支完全一致。查询用双引号短语（`"流浪地球"`）保持连续子串语义，避免 BOOLEAN MODE 默认多词 OR 放宽成「任一词命中」；`+ - @ > < ( ) ~ * "` 等操作符被替换成空格，既不会拼坏语句，也让含符号的片名仍能搜到。MariaDB 不支持 ngram parser，`ADD FULLTEXT` 会失败并降级 `LIKE`，不影响启动与结果正确性。索引在大表上会重建整表、持有 metadata lock，故放在后台异步建立（建好前 `ready=false`、检索走 `LIKE`），并由每分钟一次的 `information_schema` 轻量探测动态启用 / 失效（DBA 手工建好或删除索引都无需重启）。`mysql_search_test.go` 用 GORM 的 `ToSQL` 在 DryRun 下校验了「≥2 字生成 MATCH … AGAINST、1 字与含通配符降级 LIKE、短语转义、ON DUPLICATE KEY UPDATE 由 GORM 自动生成」等 SQL 形态。

**查询侧的两处配合**：

- `PRAGMA user_version` 记录检索层版本（`schemaVersion`，当前 7），版本落后时整库 `ANALYZE` 一次，之后每次启动 `PRAGMA optimize`。**版本号先推进、`ANALYZE` 后执行**：分析只影响查询计划选择，失败不应让升级「永远没完成」。本库按全新库设计，**不再有任何历史数据回灌**（地域拆表、分类层级补建等一次性迁移已移除）。没有统计信息时计划器会误判——例如「多站点可见 + 时间倒序」会选「先按站点过滤再全量排序」，有了统计信息才改走「按时间索引倒序扫描 + 边扫边过滤 + 凑满 LIMIT 即停」。
- 列表查询**一次 SQL 拿本页数据**：`ORDER BY ... LIMIT size OFFSET (page-1)*size`，不做 `COUNT`、不多取一条、不返回 `total` / `hasMore`。前端按「本页条数 >= size」认为还有下一页，不足一页即到底；数据刚好整页时会多发一次拿到空页的请求，代价远小于一次全量 `COUNT`。列表 SQL 用 `SELECT` 只取卡片投影（`model.VideoCard`）需要的列，不再 `SELECT *` 带出播放组、简介与扩展字段等大文本；点开影片时前端按 id 调 `/api/videos/v1/:id`，由 `GetVideo` 返回完整 `model.Video`。健康检查里的影片总数也不再查 `videos`，改为累加站点表的 `video_count` 快照。

**实测**（15 万条影片 / 6 站点 / 400 分类，取 5 次最小值）：

| 场景 | 优化前 | 优化后 |
| --- | --- | --- |
| 可见性（3 站点）+ 时间倒序 | 138 ms | **3.0 ms** |
| 站点 + 时间倒序 | 46 ms | **1.0 ms** |
| 关键词 4 字「流浪地球」 | 87 ms | **2.0 ms** |
| 关键词 2 字（bigram 索引） | 83 ms | **2~38 ms** |
| 1 字关键词（回退 LIKE） | 140 ms | **140 ms**（改走主表，避开更慢的 FTS 外部表 200 ms） |
| 默认列表第一页 | 0.5 ms | 0.5 ms |

> 关键词 2 字这一行的「优化后」在 578 MB / 15 万行的真实库上单独复测：低频词 **2 ms**、高频词（命中全库）**33 ms**，同一库上六列 `LIKE` 约 **250 ms**；`EXPLAIN QUERY PLAN` 确认走 `SEARCH video_bigrams USING PRIMARY KEY (gram=?)`。其余行沿用早期基准库，绝对值不直接横比。该库一次性回灌约 18 秒，改为后台执行后 `Open` 约 **1.1 秒**（此前同步回灌要 16 秒起步，生产库更是数分钟），完成后写入 `done` 状态，后续启动索引与回灌都直接跳过。

写入侧由行级触发器同步维护 FTS5 与 bigram 两套倒排索引；批量 upsert 仍是 `CreateInBatches` / `ON CONFLICT` 的少量 SQL，触发器开销远小于逐行更新上百列本身。回灌用静默 logger，不会每批刷一条 SLOW SQL 日志。

采集的写入侧另有一层**会话类目缓存**：任务开始时一次预读本源分类，逐页命中即不再查库、不再开事务。详见[采集能力](collecting.md#采集会话类目缓存)。

## 清空站点数据（保留站点配置）

站点列表每行（管理员）都有**清空数据**按钮，对应 `DELETE /api/sources/v1/:id/data`。它只清空该站点名下的数据，**站点配置本身（名称、接口地址、格式、附加参数、解析/播放/图片地址、启用状态、增量小时数、最大页数、每页间隔、定时配置）原样保留**。

- 删除内容：该站点的**影片**、**分类**与**采集记录**，其它站点的数据不受影响。
- 同时**复位采集状态**：`last_cursor`、`last_mode`、`last_status`、`last_error` 清空，`last_sync_at` / `last_full_sync_at` 置空，`video_count` 归零。这一步很关键——影片都删了，若增量游标还停在上次采到的最大 `vod_time`，下次增量采集会认为「没有更新」而永远补不回数据；复位后下一次增量从零开始重新拉取。
- 有**排队中 / 运行中**的采集任务时拒绝执行（`409`），避免清空与采集并发互相覆盖：先暂停采集或等任务结束再清空。
- 响应返回本次删除的条数，例如 `{"videos":1234,"categories":12,"jobs":8}`；站点不存在返回 `404`，普通用户调用返回 `403`。

## TVBox / 影视仓专属接口

每个登录账号都能在「我的接口」页生成一个**长期有效的接口密钥**（32 字节随机十六进制，与登录会话无关），
把自己的资源以 TVBox / 影视仓可直接消费的形式开放出来。盒子无法填 Bearer 头，因此**鉴权放在 URL 路径里**：

```
配置地址：  http(s)://<本站>/tvbox/<你的密钥>/config
站点接口：  http(s)://<本站>/tvbox/<你的密钥>/vod/<站点ID>?ac=videolist&pg=1
```

- 在 TVBox / 影视仓里只填**配置地址**一个 URL 即可。它返回的 `sites` 数组里，每个可见站点是一条 `type:1`
  的苹果CMS 采集源，`api` 已内嵌你的密钥与站点 ID，TVBox 会据此拉分类 / 列表 / 详情 / 播放。
- 接口严格实现苹果CMS V10 `provide/vod` 协议：`ac=list`（以及不带 `ac` 的裸 GET）返回 `class[]` 分类，
  每项含 `type_id` / `type_name`，以及 `type_pid`（父级）与 `type_flag`；`ac=videolist` 支持
  `t`（苹果CMS `type_id` 分类）、`wd`（搜索）、`pg`（页码）、`limit`（每页）并返回 `total` / `pagecount`；
  `ac=detail` 支持 `ids`（逗号分隔的 `vod_id`，也兼容单数 `id`）。影片的 `vod_play_url` / `vod_play_from`
  等播放字段原样透传，由 TVBox 自行解析。`msg` 固定为苹果CMS 标准值「数据列表」，兼容老版 TVBox 的详情判定。
- **可见范围与登录态完全一致**：普通用户的配置里只有被授权站点，访问未授权站点返回 `403`；管理员可见全部。
- **接口里自选开放站点**：「我的接口」页的「开放站点」可切到「仅开放勾选的站点」，只把自己可见站点中的一个子集
  暴露给 TVBox（**只缩小范围，不能放大登录时的可见权限**）。默认「全部开放」；切换后 `config` 里的 `sites`
  与站点接口都按所选站点过滤，访问未勾选站点返回 `403`。管理员撤销授权后，勾选表里失效的站点会被自动剔除。
  通过 `GET/PUT /api/auth/v1/tvbox-sources` 读写（`mode` 为 `all` / `selected`，`selected` 提供站点 ID 列表）。
- **密钥自助管理**：`GET/POST/DELETE /api/auth/v1/api-key` 分别查看 / 生成或重置 / 撤销。重置或撤销后旧地址
  立即失效；账号被停用、删除后地址同样失效。密钥等同于凭据，不要分享给他人。
- 这是只读查询接口，不提供采集触发、站点配置修改等写操作；也不包含直播，只做点播。
