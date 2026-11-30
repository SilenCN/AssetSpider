# AssetSpider

视频站点采集工具。把**苹果CMS V10 资源站的 JSON 采集接口**配置进数据库，按需执行**全量**或**增量**采集，把接口返回的**全部字段**去重后写入 SQLite，并按苹果CMS 字段解析出**播放组**，提供 Vue 管理页面。

后端 Go + Gin + GORM/SQLite，前端 Vue 3 + Vite，构建产物由 Gin 直接托管。

## 技术栈

| 层 | 选型 |
| --- | --- |
| Web 框架 | Gin |
| ORM / 数据库 | GORM + SQLite（纯 Go 驱动 modernc.org/sqlite，无 CGO）**或** MySQL（InnoDB FULLTEXT + ngram，可选后端） |
| 前端 | Vue 3 + Vite + hls.js（m3u8 播放，按需动态加载） |
| 配置 | `conf/config.yaml`（YAML） |
| 认证 | bcrypt 密码哈希 + 随机令牌（仅存 SHA-256 摘要）+ Gin 中间件 |
| 采集协议 | 苹果CMS V10 Provide 接口 `api.php/provide/vod/?ac=videolist` JSON |

## 环境要求

- Go 1.21+（SQLite 为纯 Go 驱动，无需 gcc / CGO）
- Node.js 18+（仅重新构建前端时需要）

## 快速开始

```bash
go mod download
go run .                           # 默认读取 conf/config.yaml，监听 :8080
go run . -config conf/config.yaml  # 指定配置文件
go run . -version
go test ./...
go build -o bin/assetspider .
```

浏览器打开 http://localhost:8080 ：**第一个登录的账号会自动注册为管理员**（用户名密码自行设定，无需预先建号），之后可在「用户管理」里创建普通用户并勾选其可见站点。管理员在「站点配置」里添加 JSON 接口，点「全量」即可采集入库。数据库默认创建在 `data/assetspider.db`（父目录自动创建）。也可在 `conf/config.yaml` 里把 `database.driver` 设为 `mysql` 并填 `database.dsn`，改走 MySQL（关键词检索走 InnoDB FULLTEXT + ngram 分词器，详见[配置](docs/configuration.md)）。

> 生产环境：push 到 `main` 会自动部署到服务器并启动服务，详见 [部署](docs/deployment.md)。

## 能力概览

| 能力 | 说明 | 详见 |
| --- | --- | --- |
| 采集 | 苹果CMS JSON 全字段零丢失入库：全量 / 增量、断点续采、并发队列、失败重试、站点级定时增量 | [采集能力](docs/collecting.md) |
| 归档 | 分类（两级树）随采集自动建立与关联，任务级类目缓存 + 批量 upsert 避免逐页重复查库写入；标签 / 地域 / 年份只保留影片上的原始字段作展示，不建归档表、不参与资源库筛选 | [采集能力](docs/collecting.md) |
| 播放 | 播放组解析为线路 / 剧集，m3u8（hls.js）/ 直链 / 解析页 iframe 三种承载方式；**自动连播下一集**、**观看历史续播**（本地记住进度，下次进入从上次位置继续，可从头播放） | [前端](docs/frontend.md) |
| 站点 | 手工添加、JSON 导入 / 导出，以及**网络订阅**：填一个远程 JSON 地址，按间隔自动刷新或手动刷新 | [配置](docs/configuration.md) |
| 页面 | 资源库、站点配置、视频分类、采集记录、系统设置、用户管理（角色与站点白名单）、我的接口（TVBox 专属配置地址） | [前端](docs/frontend.md) |
| TVBox | 每个用户自助生成带鉴权的 TVBox / 影视仓配置地址，苹果CMS V10 协议；可见站点与登录态一致，还可在此接口里自选**只开放哪些站点**并展示分类 | [配置](docs/configuration.md#tvbox--影视仓专属接口) |
| 运维 | 系统设置在线热更并写回 YAML；设置页一键重启（优雅停止后原地重建进程）；日志落盘并按大小滚动（默认单文件 5MB / 保留 5 份）；推送 `main` 自动部署，健康检查失败自动回滚 | [配置](docs/configuration.md) · [部署](docs/deployment.md) |
| 打包 | 任意 push 自动交叉编译 4 平台可执行包（飞牛 x86-64 / ARM64、Linux 32 位、Windows 64 位，含压缩包与裸二进制）、发布 amd64+arm64 Docker 镜像到 GHCR，并滚动更新 `latest` Release | [打包](docs/packaging.md) |

## 文档

| 文档 | 内容 |
| --- | --- |
| [架构与目录](docs/architecture.md) | 四层架构与依赖约束、仓储拆分、批量写入策略、完整目录结构 |
| [采集能力](docs/collecting.md) | 接口格式、全字段保留、全量 / 增量、任务调度、分类归档、播放组解析与地址改写 |
| [配置](docs/configuration.md) | 系统设置热更新、`conf/config.yaml`、站点字段、JSON 导入导出、检索索引、清空站点数据、TVBox 专属接口 |
| [API](docs/api.md) | 登录与权限模型、全部接口与调用示例 |
| [前端](docs/frontend.md) | 页面结构、交互约定、样式变量与移动端适配 |
| [测试](docs/testing.md) | 测试覆盖范围与运行方式 |
| [部署](docs/deployment.md) | GitHub Actions 自动部署、密钥与变量、首次部署、日常运维、故障排查 |
| [打包](docs/packaging.md) | 多平台可执行包、飞牛 ARM/x86-64、Docker 多架构镜像、本地打包脚本 |

## 计划

- [ ] 支持 XML 格式采集接口
- [ ] 采集结果导出（CSV / JSON）与站点分类绑定
