# cf-work-deployer

Cloudflare Workers 的 Web 版 wrangler。从公开 GitHub 仓库读取代码和配置，通过 Cloudflare API 完成 Worker / Pages 部署，无需本地安装 CLI。

灵感来源于 [BPB-Wizard](https://github.com/bia-pain-bache/BPB-Wizard)。

## 功能

- **Worker 部署** — 多模块上传、KV/D1/R2/Queue 等 18+ 种 binding、Cron Triggers、Secrets
- **Pages 部署** — Direct Upload 静态资产 + `_worker.js`
- **自动类型检测** — 根据 `main` 和文件内容判断 Worker 或 Pages
- **配置解析** — 支持 `wrangler.toml` 和 `wrangler.jsonc`
- **Token 引导** — 按绑定类型动态生成最小权限 Token 链接
- **流式日志** — 实时输出部署过程
- **多环境** — 同一仓库部署到不同环境（production/staging/dev）
- **版本回滚** — 查看历史版本并一键回滚
- **速率限制** — API 端点 10 req/min 保护

## 快速开始

```
npm install
npm run dev
```

浏览器打开 `http://localhost:8787`，按步骤操作即可。

## 部署到 Cloudflare

```
npm run deploy
```

部署后，访问你的 Workers 域名。

> **你也可以 Fork 后直接部署**，无需本地运行。

## 详细使用方法

### 第一步：准备 GitHub 仓库

确保你的仓库是**公开的**，且根目录包含 `wrangler.toml` 或 `wrangler.jsonc`：

```toml
# wrangler.toml 示例
name = "my-worker"
main = "src/index.js"
compatibility_date = "2026-07-01"

[[kv_namespaces]]
binding = "KV"
id = ""

[[d1_databases]]
binding = "DB"
database_name = "my-database"
database_id = ""

[[r2_buckets]]
binding = "BUCKET"
bucket_name = "my-bucket"

[[queues]]
binding = "QUEUE"
queue_name = "my-queue"

[triggers]
crons = ["0 */6 * * *"]

[vars]
API_KEY = "your-api-key"
```

> `database_id`、`id` 等可为空，部署时自动创建或按名称查找。

### 第二步：打开部署页面 & 解析配置

1. 浏览器打开 `http://localhost:8787`（本地）或你的 Workers 域名
2. 输入 **GitHub 仓库 URL**（如 `https://github.com/user/repo`）
3. 选择 **部署方式**：Auto（自动检测）、Worker、Pages
4. 选择 **环境**（production / staging / dev）
5. 可选：输入 **分支名**（默认 `main`）
6. 点击 **Parse Config** 解析配置
7. 确认绑定摘要和所需 Token 权限列表

### 第三步：创建 API Token

**方法一（推荐）：自动预填权限**
1. 点击页面上的 **Create Token ▶** 按钮
2. 浏览器自动打开 Cloudflare API Token 页面，所需权限已预填
3. 滑动到底部点击 **Continue to Summary** → **Create Token**
4. 复制 Token（**关闭页面后不再显示**）

**方法二：手动创建**
1. 打开 <https://dash.cloudflare.com/profile/api-tokens>
2. 点击 **Create Token** → **Create Custom Token**
3. 参考步骤二中页面提示的权限列表，逐项添加
4. 点击 **Continue to Summary** → **Create Token**
5. 复制 Token

### 第四步：部署

1. 粘贴 **API Token** 到输入框
2. 点击 **Verify Token** 验证权限
3. 输入所需 Secrets（如有）
4. 点击 **Deploy** 开始部署，实时查看日志

### 第五步：查看版本与回滚

1. 部署完成后，点击 **List Versions**
2. 列表显示所有历史版本号和时间
3. 点击版本旁的 **Rollback** 一键回滚到该版本

> 仅 Worker 支持回滚，Pages 暂不支持。

## 配置参考

### 支持的 Binding 类型

| TOML 配置 | Binding 类型 | 说明 |
|-----------|-------------|------|
| `kv_namespaces` | kv_namespace | KV 命名空间 |
| `d1_databases` | d1 | D1 数据库 |
| `r2_buckets` | r2_bucket | R2 存储桶 |
| `queues` | queue | 队列 |
| `services` | service | Service 绑定 |
| `durable_objects.bindings` | durable_object_namespace | Durable Object |
| `ai` | ai | Workers AI |
| `browser` / `browser_rendering` | browser_rendering | Browser Rendering |
| `analytics_engine_datasets` | analytics_engine | Analytics Engine |
| `workflows` | workflows | Workflows |
| `hyperdrive` | hyperdrive | Hyperdrive |
| `vectorize` | vectorize | Vectorize |
| `mtls_certificates` | mtls_certificate | mTLS 证书 |
| `assets` | assets | 静态资产 |
| `version_metadata` | version_metadata | 版本元数据 |

### 自动资源管理

部署时，系统自动按名称查找或创建以下资源（无需手动创建）：

- **KV Namespace** — 按 `binding` 名查找，不存在则创建
- **D1 Database** — 按 `database_name` 查找，不存在则创建
- **R2 Bucket** — 按 `bucket_name` 查找，不存在则创建
- **Queue** — 按 `queue_name` 查找，不存在则创建

## 脚本

| 命令 | 说明 |
|------|------|
| `npm run dev` | 本地开发 (localhost:8787) |
| `npm run deploy` | 部署到 Cloudflare Workers |
| `npm run typecheck` | TypeScript 类型检查 |
| `npx vitest run` | 运行测试 |
| `npx vitest` | Watch 模式运行测试 |

## 开发

```
npm install
npm run dev
```

项目结构：

```
src/
├── index.ts       # Worker 入口，HTTP 路由
├── api.ts         # CFAccount — Cloudflare API 封装
├── deployer.ts    # 部署引擎（Worker + Pages）
├── parser.ts      # wrangler.toml/jsonc 配置解析
├── logger.ts      # 流式日志
└── types.ts       # 类型定义
assets/
├── index.html     # 前端 UI
├── app.js         # 前端逻辑
├── parser.js      # 前端配置解析 & 权限检测
└── styles.css     # 样式
tests/
└── unit/
    ├── parser.test.ts
    ├── deployer.test.ts
    └── api.test.ts
```

## 与 Wrangler CLI 对比

本工具直接使用 [Cloudflare Script Upload API (multipart/form-data)](https://developers.cloudflare.com/workers/configuration/multipart-upload-metadata/)，不走 wrangler 管道，具有不同的权衡。

| 功能 | Wrangler | cf-work-deployer |
|------|----------|-----------------|
| **部署方式** | esbuild 打包后上传 | 直接接收预编译 JS 上传 |
| **本地开发** | `wrangler dev` 完整开发服务器 | ❌ 数据面 API，无开发服务器 |
| **migrations** (DO SQLite) | ✅ 自动处理 | ✅ v1.1.0 已支持 |
| **assets** (静态资产) | ✅ 支持 | ❌ 不支持 |
| **observability** | ✅ 通过 wrangler.toml 配置 | ❌ 需用户手动配置 |
| **vpc_service 绑定** | ✅ 支持 | ✅ 支持 |
| **service entrypoint** | ✅ 支持命名 entrypoint | ✅ 支持 |
| **annotations / limits** | ✅ 支持 | ❌ 不支持 |
| **自定义域名/路由** | `wrangler.toml` 配置 | ❌ 不支持 |
| **私有仓库** | 本地文件系统 | ❌ 仅公开 GitHub 仓库 |
| **WebSocket UI 测试** | 提供 | ❌ 不支持 |
| **Pages `/functions`** | Wrangler 编译 | ❌ 仅 Direct Upload |

### 元数据字段覆盖

参考官方 [multipart-upload-metadata](https://developers.cloudflare.com/workers/configuration/multipart-upload-metadata/) 文档。

| 字段 | 官方 API 支持 | cf-work-deployer |
|------|-------------|-----------------|
| `main_module` | ✅ required | ✅ |
| `compatibility_date` | ✅ optional | ✅ 默认 `2026-07-01` |
| `compatibility_flags` | ✅ optional | ✅ |
| `bindings` (18 种) | ✅ optional | ✅ |
| `placement` | ✅ optional | ✅ |
| `tags` | ✅ optional | ✅ |
| `logpush` | ✅ optional | ✅ |
| `tail_consumers` | ✅ optional | ✅ |
| `migrations` | ✅ optional (Script API) | ✅ v1.1.0 |
| `assets` / `keep_assets` | ✅ optional | ❌ |
| `annotations` | ✅ optional | ❌ |

> `observability`、`limits`、`assets` 非 multipart metadata 字段，需通过其他 API 端点（如 Script PATCH）或 dashboard 配置。

## 局限性

### 不支持的功能

| 功能 | 原因 | 替代方案 |
|------|------|---------|
| **私有仓库** | 仅使用 GitHub public API | 无 |
| **自定义域名/路由** | 需通过 `routes` 或 `workers.dev` 路由 API 单独配置 | 在 CF Dashboard 手动添加路由 |
| **Worker + `assets` 混合** | `assets` 是独立 metadata 字段，与 multipart 格式存在兼容限制 | 在 `wrangler.toml` 中配置后通过 wrangler CLI 部署 |
| **`observability`** | 非 multipart metadata 字段 | 通过 CF Dashboard 或 PATCH API 配置 |
| **`annotations`** | 不支持版本注释 | 无 |
| **`vpc_service` 绑定** | 未实现 | 使用 wrangler CLI |
| **service `entrypoint`** | 不支持命名 entrypoint | 使用 wrangler CLI |
| **WebSocket 类 UI 测试** | 部署器无内置 WebSocket 客户端 | 部署后用独立测试工具 |
| **Pages `/functions`** | 仅支持 Direct Upload，`/functions` 需 Wrangler 编译 | 使用 wrangler CLI |

### 已知限制

- **TypeScript 入口** — Cloudflare Workers 运行时不能编译 TS，需用户预编译为 JS 后再部署
- **大仓库** — 所有文件下载到 Worker 内存，大仓库（>100MB 代码）可能触达 Workers 内存限制（128MB）
- **Secrets 明文传输** — Secret 值通过前端 JS 发送到 API，虽走 HTTPS 但用户需知晓（不在服务端落盘）
- **分页** — `versions` / `deployments` 查询仅返回前 100 条（API 默认限制）
- **migrations 格式** — 使用旧版 multipart 上传 API，migrations 需 `{ steps: [...] }` 对象格式，与新版 JSON API 的裸数组不同
- **同时部署** — 两个用户部署同一 Worker 时，后者可能覆盖前者（无并发锁）
- **CommonJS 模块** — 不支持 `require()` 语法，仅支持 ES Module (`import`/`export`) 和 Service Worker (`addEventListener`) 格式。Service Worker 格式自动检测，使用 `body_part` 元数据上传
