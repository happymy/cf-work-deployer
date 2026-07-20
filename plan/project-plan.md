# cf-work-deployer 项目计划

> 灵感来源于：[BPB-Wizard](https://github.com/bia-pain-bache/BPB-Wizard)
>
> 定位：Cloudflare Workers 的 **Web 版 wrangler**，从 GitHub 仓库读取代码和配置，通过 Cloudflare API 完成部署，无需本地安装 CLI。

---

## 1. 项目概述

一个 Cloudflare Worker 网页程序，用户提供 GitHub 仓库地址和 Cloudflare API Token，自动拉取仓库代码、解析 `wrangler.toml`，然后通过 Cloudflare API 完成 Worker / Pages 的完整部署，功能对标 `wrangler deploy`。

## 2. 技术栈

| 层级 | 技术 |
|------|------|
| 运行时 | Cloudflare Workers (TypeScript) |
| 前端 | 纯 HTML + CSS + JS（静态资产） |
| 代码源 | GitHub 仓库（raw.githubusercontent.com / GitHub API） |
| 配置解析 | 前端 TOML/JSONC 解析（`smol-toml`），部署时后端再解析验证 |
| 部署 API | Cloudflare API v4 (`cloudflare` npm package + 直连 REST） |
| 流式日志 | ReadableStream + NDJSON |
| 安全 | API Token 加密传输，Web Crypto API |

## 3. 项目结构

```
cf-work-deployer/
├── plan/
│   └── project-plan.md
├── src/
│   ├── index.ts              # Worker 入口：路由 + 编排
│   ├── api.ts                # CFAccount 类（Cloudflare API 封装）
│   ├── deployer.ts           # 部署引擎（解析 toml → 构建 → 部署）
│   ├── parser.ts             # wrangler.toml 解析器（后端验证用）
│   ├── logger.ts             # 流式日志
│   └── types.ts              # 类型定义
├── assets/
│   ├── index.html            # 主页面
│   ├── styles.css            # 样式
│   ├── app.js                # 前端逻辑
│   ├── github.js             # 前端仓库拉取（文件树 + 文件内容）
│   └── parser.js             # 前端配置解析器（TOML + JSONC）
├── wrangler.toml              # 本项目的 wrangler 配置
├── package.json
└── tsconfig.json
```

## 4. 核心工作流

```
┌─ 前端（浏览器）─────────────────────────────────────┐
│  ① 用户输入 GitHub 仓库 URL + 分支 + 部署类型       │
│     （Worker / Pages，默认自动检测）                  │
│  ② 通过 GitHub API 获取文件树                       │
│  ③ 下载 wrangler.toml / wrangler.jsonc 和全部文件   │
│  ④ 前端解析配置 → 展示预览 + 所需权限 + secret 输入框 │
│  ⑤ 用户确认 → 提交所有数据（文件 + 配置 + secrets）  │
└────────────────────────────────────────────────────┘
                                │
                                ▼
┌─ 后端（Worker）──────────────────────────────────────┐
│  ⑥ 接收：文件树 + 代码 + apiToken + 解析结果 + 类型   │
│     （不再重新拉取仓库）                               │
│  ⑦ 验证 Token 有效性                                 │
│                                                     │
│  ┌─ Worker 部署 ───────────────────────────────┐    │
│  │ ⑧ 为绑定创建资源（KV/D1/Queue...）          │    │
│  │ ⑨ 上传 Worker Script（所有文件作为模块）      │    │
│  │ ⑩ 设置 vars + secrets + Cron触发器          │    │
│  └─────────────────────────────────────────────┘    │
│                                                     │
│  ┌─ Pages 部署 ───────────────────────────────┐     │
│  │ ⑧ 创建/查找 Pages Project                 │     │
│  │ ⑨ Direct Upload 上传资产                  │     │
│  │    （静态文件 + _worker.js）               │     │
│  └─────────────────────────────────────────────┘    │
│                                                     │
│  ⑪ 返回部署 URL                                      │
└──────────────────────────────────────────────────────┘
```

## 5. 功能清单

### 5.1 对标 `wrangler deploy` 的完整功能

| wrangler 配置项 | 状态 | 实现方式 |
|----------------|------|---------|
| `name` | ✅ | 项目名，用于 API 调用 |
| `main` | ✅ | 入口文件路径，从仓库下载 |
| `compatibility_date` | ✅ | 自动使用最新日期或 toml 指定 |
| `compatibility_flags` | ✅ | 透传到 API |
| `vars` | ✅ | bindings `plain_text` 嵌入 metadata |
| `kv_namespaces` | ✅ | 自动创建 KV + 绑定 |
| `r2_buckets` | ✅ | 绑定已有 R2 |
| `d1_databases` | ✅ | 创建 D1 + 绑定 |
| `queues` | ✅ | 绑定 Queue |
| `ai` | ✅ | 绑定 Workers AI |
| `services` | ✅ | Service Binding |
| `triggers.crons` | ✅ | `PUT scripts/:name/schedules` |
| `routes` | ❌ | 不支持自定义域名 |
| `assets` | ❌ | 不支持 Workers Assets（需新版 API） |
| `pages` | ⚠️ 有限 | Direct Upload：静态资产 + `_worker.js` ✅，`/functions` ❌ |
| `durable_objects` | ✅ | DO 类绑定 |
| `env` | ✅ | 多环境支持（dev/staging/prod） |
| `logpush` | ✅ | Logpush 配置 |
| `tail_consumers` | ✅ | Tail Workers |
| `send_metrics` | ✅ | 指标开关 |
| `secrets.required` | ✅ | 声明必需 secret 名（2026-03 新增） |

### 5.2 API Token 获取助手

- **引导式教程** — 页面内嵌步骤指引，指导用户创建 API Token
- **一键验证** — `POST /api/verify-token` 调用 `/tokens/verify` 接口检查 Token 有效性
- **权限展示** — 展示 Token 声明的权限列表，标注仅为声明值
- **快速跳转** — 提供直达 Cloudflare API Token 页面的链接

### 5.3 高级功能

- **部署预览** — 自动生成 `dev` 环境预览链接
- **版本对比** — 显示已部署版本与当前版本的差异
- **一键回滚** — 回退到上一个部署版本
- **多环境** — 同一仓库部署到不同环境（不同 namespace）
- **Secrets 管理** — 部署时提示用户输入 secret 变量

## 6. wrangler.toml 解析示例

```toml
name = "my-worker"
main = "src/index.ts"
compatibility_date = "2026-07-01"
compatibility_flags = ["nodejs_compat"]

# 环境变量
[vars]
API_ENDPOINT = "https://api.example.com"
DEBUG = "true"

# KV 绑定
[[kv_namespaces]]
binding = "MY_KV"
id = ""        # 留空则自动创建

# D1 绑定
[[d1_databases]]
binding = "DB"
database_name = "my-db"
database_id = ""  # 留空则自动创建

# R2 绑定
[[r2_buckets]]
binding = "MY_BUCKET"
bucket_name = "my-bucket"

# 必需 Secret 声明
[secrets]
required = ["API_KEY", "DB_PASSWORD"]

# Cron 触发器
[triggers]
crons = ["0 */6 * * *"]
```

## 7. API 设计

### `POST /api/deploy`

**请求：** `application/json`

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `apiToken` | string | 是 | Cloudflare API Token |
| `type` | string | 否 | `"worker"` / `"pages"`，默认根据有无 `main` 入口自动判断 |
| `projectName` | string | 是 | 项目名 |
| `config` | object | 是 | 解析后的 wrangler.toml 配置 |
| `files` | Record\<string, string\> | 是 | 文件路径 → 内容（前端已下载） |
| `entryPoint` | string | 否 | 入口文件路径（Worker 必填） |
| `secrets` | Record\<string, string\> | 否 | 用户输入的 secret 值 |
| `env` | string | 否 | 环境名，默认 `production` |

**响应：** `application/x-ndjson`（流式）

```
{"type":"info","message":"Verifying API Token..."}
{"type":"success","message":"Token valid, account: xxx@xxx"}
{"type":"info","message":"Found bindings: KV(2), D1(1), Cron(1)"}
{"type":"info","message":"Creating KV namespace: MY_KV..."}
{"type":"success","message":"KV namespace created/confirmed"}
{"type":"info","message":"Uploading Worker script..."}
{"type":"success","message":"Worker deployed!"}
{"type":"complete","payload":{"url":"https://my-worker.xxx.workers.dev","env":"production"}}
```

### `POST /api/rollback`

回滚到指定版本。

### `POST /api/verify-token`

验证 Cloudflare API Token 有效性。

**请求：** `application/json`
```json
{
  "apiToken": "your-cloudflare-api-token"
}
```

**响应：**
```json
{
  "valid": true,
  "claimedPermissions": ["workers_scripts:edit", "workers_kv_storage:edit"],
  "accountId": "abc123",
  "accountName": "My Account"
}
```

> ⚠️ `claimedPermissions` 是 Token 自身声明的权限，不代表账户实际授予。Cloudflare API 不提供权限验证端点。

### `GET /api/verify-token/guide`

返回 Token 获取引导页面（或返回步骤 JSON 供前端渲染）。

### `GET /api/status/:name`

查看已部署项目状态。

## 8. 前端页面

### 8.1 布局

```
┌──────────────────────────────────────────────────────┐
│  ☁ cf-work-deployer          [GitHub] [Cloudflare]  │
├──────────────────────────────────────────────────────┤
│  仓库 & Token                                        │
│  ┌────────────────────────────────────────────────┐  │
│  │ GitHub 仓库: [https://github.com/user/repo   ] │  │
│  │ Cloudflare Token: [•••••••••••••••••••••••   ] │  │
│  │                                    [创建令牌]▶  │  │
│  │ 项目名(可选): [my-worker          ]             │  │
│  │ 分支: [main ▼]   类型: [自动检测 ▼]            │  │
│  │                                                  │  │
│  │ [验证令牌]  [解析配置]  [开始部署]  [回滚]       │  │
│  └────────────────────────────────────────────────┘  │
│                                                      │
│  解析结果预览                                         │
│  ┌────────────────────────────────────────────────┐  │
│  │ 项目: my-worker                               │  │
│  │ 入口: src/index.ts   兼容日期: 2026-07-01      │  │
│  │ 绑定: KV(1), D1(1), R2(1), Cron(3)             │  │
│  └────────────────────────────────────────────────┘  │
│                                                      │
│  部署日志                                             │
│  ┌────────────────────────────────────────────────┐  │
│  │ ✓ 前端已加载 23 个文件                          │  │
│  │ → 验证 Token...                                │  │
│  │ ✓ Token 有效 (账户: xxx@xxx)                   │  │
│  │ → 创建 KV namespace 'MY_KV'...                 │  │
│  │ ✓ KV namespace 已创建/已存在                    │  │
│  │ → 上传 Worker Script...                        │  │
│  │ ✓ 部署成功！                                    │  │
│  │ ──────────────────────────────                  │  │
│  │ 🌐 https://my-worker.xxx.workers.dev            │  │
│  └────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────┘
```

### 8.2 Token 动态权限申请 UI

Token 申请流程变为 **先解析 → 后申请**：

```
① 用户输入 GitHub 仓库 URL
② 点击「解析配置」→ 前端直接通过 raw.githubusercontent.com 拉取 wrangler.toml，本地解析
③ 前端根据解析结果中的绑定类型，动态生成只含所需权限的 Token 创建链接
④ 用户点击「创建令牌」→ 跳转 Cloudflare 页面，权限已按需预填
⑤ 创建 Token 后粘贴回来 → 点击「验证令牌」（仅验证 Token 有效性，不验证权限）
```

**wrangler.toml 绑定 → API Token 权限映射：**

| wrangler 配置 | Permission Key | Type | 条件 |
|---|---|---|---|
| 任意 Worker | `workers_scripts` | edit | **始终需要** |
| — | `user_details` | read | **始终需要**（获取账户信息） |
| `kv_namespaces` | `workers_kv_storage` | edit | 有 KV 绑定时 |
| `r2_buckets` | `r2` | edit | 有 R2 绑定时 |
| `d1_databases` | `d1` | edit | 有 D1 绑定时 |
| `queues` | `queues` | edit | 有 Queue 绑定时 |
| `durable_objects` | `durable_objects` | edit | 有 DO 绑定时 |
| `triggers.crons` | `workers_schedules` | edit | 有 Cron 时 |
| `ai` | `ai` | edit | 有 AI 绑定时 |
| `services` | `workers_scripts` | edit | 已有（Service Binding 复用） |
| `analytics_engine` | `analytics` | edit | 有 Analytics 绑定时 |
| `hyperdrive` | `hyperdrive` | edit | 有 Hyperdrive 绑定时 |
| `vectorize` | `vectorize` | edit | 有 Vectorize 绑定时 |
| `logpush` | `logpush` | edit | 启用 logpush 时 |
| `tail_consumers` | `workers_tail` | edit | 有 Tail Consumer 时 |
| `browser_rendering` | `browser_rendering` | edit | 有 Browser Rendering 时 |
| Pages 部署 | `pages` | edit | 部署类型为 Pages 时 |

**生成示例：**
```
wrangler.toml 含 kv_namespaces + d1_databases + queues
→ permissionGroupKeys = [
    {"key":"workers_scripts","type":"edit"},
    {"key":"user_details","type":"read"},
    {"key":"workers_kv_storage","type":"edit"},
    {"key":"d1","type":"edit"},
    {"key":"queues","type":"edit"}
  ]
→ https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=[...]&accountId=*&zoneId=all&name={projectName}
```

- Token 名称取自「项目名」输入框，默认为随机字符串（如 `cf-deploy-a7k9m2`）
- 点击后用户只需在 Cloudflare 页面确认 → 创建 → 复制令牌
- 回到本页面粘贴 Token → 点击 **[验证令牌]**

### 8.3 交互流程

1. 用户输入 GitHub 仓库 URL + 分支名（可选，默认 main）+ 部署类型（Worker / Pages / 自动检测）
2. 点击 **「解析配置」** → 前端通过 GitHub API 拉取文件树 → 通过 `raw.githubusercontent.com` 下载 wrangler.toml（尝试 .toml → .jsonc 回退）
3. 前端浏览器内解析 TOML/JSONC，展示配置预览：
   - 项目名、入口文件、兼容性设置
   - 部署类型（自动检测：有 `main` + bindings → Worker，纯静态文件 → Pages）
   - 绑定清单（KV/D1/R2/...）
   - 需要输入的 secret 变量（显示输入框）
   - 所需 Token 权限列表
4. 用户可手动切换部署类型（Pages 仅限无 binding 的静态站点）
5. 用户填写 token（粘贴或点击 **「创建令牌▶」** 跳转 Cloudflare 按需预填后粘贴）
6. 点击 **[验证令牌]**（仅检查 Token 有效，不验证权限）
7. 用户填写 secret 值（如有 — secret 变量列表来自代码扫描，不由 wrangler.toml 声明）
8. 点击 **「开始部署」** → 前端提交所有数据（文件内容 + 解析配置 + secrets + apiToken）到 `POST /api/deploy`
9. 流式日志实时输出部署过程
10. 部署完成 → 展示 URL 和版本信息

## 9. 引擎核心设计

### 9.1 deployer.ts — 部署引擎

```typescript
type DeployType = 'worker' | 'pages'

interface DeployConfig {
  name: string
  main?: string
  compatibilityDate?: string
  compatibilityFlags?: string[]
  bindings: Binding[]
  triggers?: { crons: string[] }
  vars?: Record<string, string>
}

class Deployer {
  async deploy(account: CFAccount, repo: RepoContent, config: DeployConfig, type: DeployType, logger: Logger): Promise<DeployResult>
}
```

### 9.2 Pages 部署

```
POST /accounts/{id}/pages/projects
  → body: { name, production_branch: "main" }
  → 创建项目（不存在时）
POST /accounts/{id}/pages/projects/{name}/deployments
  → multipart/form-data 上传静态资产
  → fields: manifest (JSON path→hash), 各文件内容, branch
  → 返回 pages.dev URL
```

- 检查项目是否存在（`GET /accounts/{id}/pages/projects/{name}`），不存在则创建
- 将所有前端下载的文件作为资产上传（静态文件 + `_worker.js`）
- `_worker.js` 由 Cloudflare 自动识别为 Pages Functions 入口，无需额外处理
- **不支持 `/functions` 目录**（需 Wrangler 编译器预处理）
- pages.dev 子域名自动分配

### 9.3 parser.ts — 配置解析

- **前端**使用 `smol-toml` 解析 TOML；**后端**也保持一份解析用于验证
- **wrangler.jsonc 支持**：优先找 `wrangler.toml`，不存在则找 `wrangler.jsonc`，前端用 `JSON.parse` 解析
- **TypeScript 处理**：解析器检测入口文件扩展名，`.ts`/`.tsx` 时提示用户此项目无法编译 TS，需提供已编译 JS
- 将 parsed config 映射到 `DeployConfig` 类型
- 校验必填字段（name）

### 9.4 github.js — 仓库拉取

- **仅前端使用**（文件树走 GitHub API，文件内容走 raw.githubusercontent.com）
- 通过 GitHub API (`/repos/{owner}/{repo}/git/trees/{branch}?recursive=1`) 获取文件树
- 一次拉取文件树后，下载 **全部文件** 到内存（文件路径 → 内容映射）
- 支持 `github.com/user/repo`、`https://github.com/user/repo.git` 格式
- **私有仓库不支持**（No GitHub Token flow）
- **多模块支持**：下载全部 .js/.mjs 文件，上传到 Worker 时全部作为模块注册
  - `main_module` = 入口文件
  - 其余 .js/.mjs 文件作为附加模块上传
  - 由 Cloudflare 运行时处理模块间 import/export

### 9.5 资源冲突策略

| 资源 | 已存在时 | 不存在时 |
|------|---------|---------|
| Worker Script | PUT 覆盖部署（幂等） | 自动创建 |
| KV Namespace | 按名查找 → 绑定（跳过创建） | 创建后绑定 |
| D1 Database | 按名查找 → 绑定（跳过创建） | 创建后绑定 |
| R2 Bucket | 按名查找 → 绑定（跳过创建） | 创建后绑定 |
| Queue | 按名查找 → 绑定（跳过创建） | 创建后绑定 |
| Pages Project | 按名查找 → 部署新版本（不覆盖配置） | 创建后首次部署 |

所有资源创建前先 `GET /accounts/{id}/...` 列表检查是否存在同名资源，避免重复创建错误。

### 9.6 Secrets 处理

- wrangler.toml 可通过 `[secrets] required = [...]` 声明必需 secret 名（2026-03 新增），作为**首要检测源**
- 前端先读取 `[secrets].required`，再辅以**代码扫描**检测 `env.SECRET_NAME` / `context.env.SECRET_NAME` 引用模式作为补充
- 部署前显示输入框让用户填写每个 secret 的值（名来自 `[secrets]` + 代码扫描，值由用户输入）
- 填入的值嵌入 metadata 的 `secret_text` binding 一并提交到 `POST /api/deploy`
- 用户也可手动添加/删除 secret 条目（代码扫描可能遗漏或误报）

### 9.7 Token 验证

- `POST /api/verify-token` 调用 Cloudflare `/tokens/verify` API
- 仅能确认 Token 是否有效、属于哪个账户
- **无法验证** Token 的实际权限（Cloudflare API 不提供权限扫描端点）
- 前端展示 Token 声明的权限列表，标注 ⚠️ 此为 Token 声明的权限，实际可用权限取决于账户设置

## 10. 里程碑

### Phase 1 — 核心框架（Day 1-2）
- [ ] 项目初始化：package.json、wrangler.toml、tsconfig.json
- [ ] Worker 路由：`GET /` (assets) + `POST /api/deploy` + `POST /api/verify-token`
- [ ] 前端 github.js：解析 URL、获取文件树、下载全部文件
- [ ] 前端 parser.js：TOML/JSONC 解析（smol-toml + JSON.parse）
- [ ] 后端 parser.ts：部署时验证接收的配置

### Phase 2 — 部署引擎（Day 3-5）
- [ ] CFAccount 类：Token 验证、Account 查询、资源管理
- [ ] Worker 部署：上传脚本（多模块）+ 绑定 KV/D1/R2 + 设置 vars + secrets + Cron
- [ ] Pages 部署：创建/查找 Project + Direct Upload 资产（含 _worker.js）
- [ ] 部署类型自动检测（Worker vs Pages）
- [ ] 资源冲突策略：查询现有资源 → 存在则绑定 / 不存在则创建

### Phase 3 — 流式日志与前端（Day 5-6）
- [ ] 后端 NDJSON 流式输出
- [ ] 前端页面：输入表单 + 配置预览 + 日志面板
- [ ] 前端 ReadableStream 消费
- [ ] 配置解析预览交互

### Phase 4 — 高级功能（Day 7-8）
- [ ] 回滚支持（`/api/rollback`）
- [ ] Secrets 管理（部署时收集 secret 变量）
- [ ] 多环境部署
- [ ] 历史版本查看

### Phase 5 — 完善与发布（Day 8-10）
- [ ] UI 打磨：响应式、加载状态、错误展示、动画
- [ ] 速率限制与错误重试
- [ ] 部署到生产 Worker
- [ ] README 编写

## 11. 与 BPB-Wizard 的关键差异

| 维度 | BPB-Wizard | cf-work-deployer |
|------|------------|------------------|
| 部署目标 | 固定 BPB Panel | **任意** Worker / Pages 项目 |
| 代码来源 | 内嵌编译好的 JS | **GitHub 仓库拉取** |
| 配置来源 | 编译时硬编码 | **wrangler.toml 解析** |
| 功能范围 | 单一部署流程 | **完整 wrangler deploy 替代** |
| 绑定支持 | 仅 KV | KV / D1 / R2 / Queue / AI / DO / Service |
| 高级功能 | ❌ | 回滚 / 多环境 / Secrets / 版本对比 |
| 使用场景 | 安装特定面板 | **通用部署工具** |

## 12. 注意事项

### Cloudflare API 约束
- Token 所需权限因绑定类型而异，Worker 最小需 `workers_scripts:edit` + `account:read`，Pages 需 `pages:edit`
- 创建资源（KV / D1）可能超出免费额度，需提示用户

### 范围限制
- ❌ **不支持私有仓库** — 仅限公开 GitHub 仓库，通过 `raw.githubusercontent.com` 获取代码
- ❌ **不支持自定义域名/子域名/路由配置** — 仅部署到 `workers.dev` 子域名，不处理 `routes` 和 Zone
- ⚠️ **Pages 有限支持** — Direct Upload 静态资产 + `_worker.js` ✅，`/functions` 目录 ❌

### GitHub API 约束
- 未认证：60 req/h（GitHub API 的 Git Trees 调用受限）
- 文件内容通过 `raw.githubusercontent.com` 获取，无认证限制
- 大仓库：前端有内存限制，Worker 有 10MB 上传限制

### 安全
- API Token 不在服务端持久化
- 使用 Web Crypto API 对 Token 进行加密传输
- 设置 CORS 和 Origin 校验
- 提供 Token 权限最小化建议文档

## 13. 可行性分析（基于官方文档验证）

### 13.1 Workers 部署 API 选型

Cloudflare 提供两套 Workers 部署 API：

| 方案 | 方式 | 适用场景 |
|------|------|---------|
| **旧版 Script Upload API** | `PUT /accounts/{id}/workers/scripts/{name}` multipart/form-data | 一步上传+部署，简单直接 |
| **新版 Beta Workers API** | 三步：创建 Worker → 创建 Version → 创建 Deployment，JSON + base64 | IaC 场景，版本管理 |

**推荐：旧版 Script Upload API**
- 一次请求完成上传+部署，适合 Web UI 场景
- 已在 wrangler 和 BPB-Wizard 中验证
- 对 Workers Assets 的 `keep_assets` 功能可保留先前静态资产

### 13.2 multipart metadata 功能覆盖验证

| wrangler 配置项 | 对应 metadata 字段 | 验证结果 |
|----------------|-------------------|---------|
| `name` | URL 路径参数 | ✅ 固定 |
| `main` | `main_module` | ✅ |
| `compatibility_date` | `compatibility_date` | ✅ |
| `compatibility_flags` | `compatibility_flags` | ✅ |
| `vars` | `bindings[{type:"plain_text"}]` | ✅ 非独立端点，嵌入 metadata |
| `kv_namespaces` | `bindings[{type:"kv_namespace"}]` | ✅ 需先创建 namespace |
| `r2_buckets` | `bindings[{type:"r2_bucket"}]` | ✅ 引用已有 bucket |
| `d1_databases` | `bindings[{type:"d1"}]` | ✅ 需先创建 database |
| `queues` | `bindings[{type:"queue"}]` | ✅ |
| `ai` | `bindings[{type:"ai"}]` | ✅ |
| `services` | `bindings[{type:"service"}]` | ✅ |
| `durable_objects` | `bindings[{type:"durable_object_namespace"}]` | ✅ 支持 `script_name` 跨 Worker |
| `triggers.crons` | `PUT /scripts/{name}/schedules` | ✅ 独立 API 调用 |
| `routes` | ❌ | 不支持自定义域名 |
| `assets` | ❌ | 不支持静态资产 |
| `logpush` | `logpush` | ✅ |
| `tail_consumers` | `tail_consumers` | ✅ |
| `tags` | `tags` | ✅ |
| `placement` | `placement` | ✅ |
| `analytics_engine_datasets` | `bindings[{type:"analytics_engine"}]` | ✅ |
| `browser_rendering` | `bindings[{type:"browser_rendering"}]` | ✅ |
| `browser` (Browser Run) | `bindings[{type:"browser"}]` | ✅ 区别于 Browser Rendering |
| `workflows` | `bindings[{type:"workflows"}]` | ✅ |
| `secrets` | `[secrets] required` → 用户输入 | ✅ 2026-03 新增配置键 |
| `hyperdrive` | `bindings[{type:"hyperdrive"}]` | ✅ |
| `vectorize` | `bindings[{type:"vectorize"}]` | ✅ |
| `mtls_certificate` | `bindings[{type:"mtls_certificate"}]` | ✅ |
| `secret_text` | `bindings[{type:"secret_text"}]` | ✅ |
| `vpc_service` | `bindings[{type:"vpc_service"}]` | ✅ 仅 Terraform 示例，但 API 支持 |
| `version_metadata` | `bindings[{type:"version_metadata"}]` | ✅ |

### 13.3 关键发现与修正

#### 1. vars 不是独立 API 调用
计划中写 `POST scripts/:name/vars`，实际 vars 在 metadata 中作为 `plain_text` bindings 嵌入上传请求中。需修正实现路径。

#### 2. Secrets = `secret_text` binding
Secrets 同样嵌入 metadata，无需额外 API 调用。如需先收集 secret 值，可在前端提示用户填写，然后通过 metadata 的 `secret_text` type 一并提交。

#### 3. Pages 部署 — 有限支持
Pages API 提供 Direct Upload 端点 (`POST /accounts/{id}/pages/projects/{name}/deployments`)，可直接上传静态资产和 `_worker.js`（Cloudflare 自动识别）。不支持 `/functions` 目录（需 Wrangler Pages Functions 编译器预处理，Worker 环境无法运行）。

**结论**：Pages 标记为有限支持，仅静态站点可用。有 Functions 的 Pages 项目需走 Git 集成。

#### 4. 多环境（env）的实现路径
Wrangler 的多环境通过不同 `[env.name]` 配置段实现，部署到同一 Worker 的不同版本。API 层面多环境需要：
- 创建多个 Worker Script（如 `my-worker-prod`、`my-worker-staging`）
- 或使用新版 API 的 Deployment 流量分配（百分比路由）

**建议**：简化多环境支持，默认部署为独立 Worker（命名 `{name}-{env}`）。

#### 5. 新版 Beta Workers API 的潜力
新版 API（三步流程）更适合高级场景：
- 创建 Worker 时可不带代码，先配置 `observability`、`tags` 等
- 版本不可变，支持灰度部署（如 10% → 50% → 100%）
- 需使用 `cloudflare` TypeScript SDK

**建议**：首次实现使用旧版 API（简单），后续迭代支持新版 API。

### 13.4 资源创建 API 可用性

| 资源 | API 端点 | 可行性 |
|------|---------|--------|
| KV Namespace | `POST /accounts/{id}/storage/kv/namespaces` | ✅ 可创建 |
| D1 Database | `POST /accounts/{id}/d1/database` | ✅ 可创建 |
| R2 Bucket | `POST /accounts/{id}/r2/buckets` | ✅ 可创建 |
| Queue | `POST /accounts/{id}/queues/queues` | ✅ 可创建 |
| Cron Schedule | `PUT /accounts/{id}/workers/scripts/{name}/schedules` | ✅ |
| Secret | 嵌入 metadata `secret_text` binding | ✅ |
| Domain (workers.dev) | 上传时自动启用 | ✅ |

### 13.5 不可行项及替代方案

| 原计划功能 | 可行性 | 原因及替代 |
|-----------|--------|-----------|
| DO 自动迁移 | ⚠️ 复杂 | DO migrations 是 metadata 的一部分，但需用户提供类定义名和迁移顺序。按需实现。 |
| 自动打包 (bundling) | ⚠️ 部分支持 | 下载全部 .js/.mjs 文件作为模块上传，交由 CF 运行时处理 import。不支持 esbuild/Webpack 等构建步骤。TypeScript 入口需用户预编译。 |

### 13.6 API Token 所需权限

| 权限 | 用途 |
|------|------|
| `workers_scripts:edit` | 部署 Worker |
| `pages:edit` | 部署 Pages（Pages 部署时需要） |
| `workers_kv_storage:edit` | 创建/绑定 KV |
| `d1:edit` | 创建/绑定 D1 |
| `r2:edit` | 创建/绑定 R2 |
| `queues:edit` | 创建/绑定 Queue |
| `account:read` | 获取 Account ID |
| `workers_schedules:edit` | 设置 Cron Triggers |

### 13.7 总评

**项目技术上完全可行。** Cloudflare API 提供了对标 `wrangler deploy` 所需的全部端点，multipart metadata 支持 18 种 binding 类型。主要限制在：
1. **TypeScript** 不支持运行时编译，需用户提供 JS 入口
2. **Pages 有限支持** — Direct Upload（静态 + `_worker.js`），不支持 `/functions`
3. **多模块上传**支持但会增大前端传输量
4. **Token 权限**仅能验证有效性，无法验证实际权限范围

## 14. 参考资源

- [Cloudflare Workers SDK (npm)](https://www.npmjs.com/package/cloudflare)
- [Workers Script Upload API](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/methods/update/)
- [Multipart Upload Metadata](https://developers.cloudflare.com/workers/configuration/multipart-upload-metadata/)
- [Workers IaC Guide](https://developers.cloudflare.com/workers/platform/infrastructure-as-code/)
- [New Workers Beta API](https://developers.cloudflare.com/changelog/post/2025-09-03-new-workers-api/)
- [Cloudflare API — Pages](https://developers.cloudflare.com/pages/configuration/api/)
- [wrangler.toml 配置参考](https://developers.cloudflare.com/workers/wrangler/configuration/)
- [GitHub REST API — Git Trees](https://docs.github.com/en/rest/git/trees)
- [BPB-Wizard](https://github.com/bia-pain-bache/BPB-Wizard)
