# cf-work-deployer

把 GitHub 上的代码一键部署到 Cloudflare Workers，**不用装任何软件**。

---

## 这是什么？

你有一个 Cloudflare 账号，你在 GitHub 上找到一个好用的项目（比如代理工具、机器人、API 服务），你想把它部署到 Cloudflare 上让别人能用。

传统做法：装 Node.js、装 wrangler CLI、配环境、手动上传……很麻烦。

这个工具帮你省掉这些步骤：
1. 输入 GitHub 仓库地址
2. 创建一个 Cloudflare API 令牌（就像密码一样）
3. 点一下部署

剩下的它自动完成。

---

## 快速上手（4 步）

### 第一步：打开页面

打开 https://dp.heipi.dpdns.org/

你会看到一个分步引导页面。只需要跟着数字 1 → 2 → 3 → 4 走就行。

---

### 第二步：填入仓库信息

在页面第一步（Source）中：

1. **GitHub 仓库 URL** — 输入你想部署的 GitHub 仓库地址，比如 `https://github.com/cloudflare/worker-template`
2. **Branch（分支）** — 留空即可，工具会自动检测默认分支
3. **Deploy Type（部署类型）** — 选 "Auto Detect" 让工具自动判断
4. 点击 **Parse Config**

工具会去 GitHub 下载你的代码和配置文件，然后展示一个预览页面，告诉你这个项目用了哪些功能（比如有没有用到数据库、KV 存储等）。

> **要求：** 仓库必须是**公开的**，且根目录包含 `wrangler.toml` 或 `wrangler.jsonc` 配置文件。

---

### 第三步：创建 API 令牌

Cloudflare API 令牌就像是"授权凭证"，告诉 Cloudflare "这个工具可以用我的账号部署代码"。

在页面第三步（Token）中：

> **先确保你已经登录了 Cloudflare 账号**（https://dash.cloudflare.com），否则创建令牌时会让你登录。

1. 点击 **Create Token** 按钮
2. 浏览器会自动打开 Cloudflare 的令牌创建页面，需要的权限已经帮你勾选好了
3. 滑动到页面底部，点击 **Continue to Summary**
4. 再点击 **Create Token**
5. 复制生成的令牌（一串很长的字符）—— **重要：关掉页面后就看不到了，记得保存好**

然后：
6. 把令牌粘贴到页面的 **API Token** 输入框中
7. 点击 **Verify Token** 验证是否有效
8. **Project Name** 一般会自动填好，你也可以自己改

---

### 第四步：部署

在页面第四步（Deploy）中：

1. 点击 **Deploy** 按钮
2. 右侧会实时显示部署日志，告诉你正在做什么
3. 如果出现错误，日志下面会显示蓝色的提示文字，告诉你可能的原因和解决方法
4. 部署成功后会弹出一个醒目的成功提示

部署完成后，你的代码就已经跑在 Cloudflare 的服务器上了！

- **Worker**：访问 `https://你的项目名.你的用户名.workers.dev`
- **Pages**：访问 `https://你的项目名.pages.dev`

---

## 常见问题

### 需要准备什么？

- 一个 **GitHub 账号**（仓库必须是公开的）
- 一个 **Cloudflare 账号**（免费版就行）
- 一个浏览器

### 部署后怎么更新？

重新走一遍上面的流程即可，会覆盖之前的版本。

### 怎么回滚到旧版本？

部署后点击 **List Versions**，可以看到所有历史版本，点击版本旁边的 **Rollback** 一键回滚。

### 出现错误怎么办？

部署日志会显示具体错误信息。如果看到蓝色的提示文字，阅读它——那会告诉你可能的原因。常见情况：

| 问题 | 解决方法 |
|------|---------|
| "Token invalid" | API 令牌无效，重新创建一个 |
| "Repository or branch not found" | 检查仓库地址和分支名是否正确 |
| "No wrangler.toml" | 仓库根目录缺少配置文件 |
| GitHub API 限速 | 免费 GitHub 每分钟只能请求 60 次，等一分钟再试 |
| "Deploy failed (412)" | 检查 Cloudflare 账号是否支持 Workers 功能 |

---

## 进阶用法

### 多环境部署

部署时可以选择环境（production / staging / dev），同一个项目可以部署到不同环境。

### Secrets（环境变量）

如果项目配置了 Secrets，部署时页面会自动显示输入框，让你填写密钥值。也支持从 `.env` 文件读取环境变量（兼容 `KEY=VALUE` 和 `export KEY=VALUE` 两种格式）。

### 版本管理

部署后可以查看所有历史版本，支持一键回滚。

### 自动资源创建

如果配置里用到了 KV、D1 数据库、R2 存储等，工具会自动帮你创建（按名称查找，不存在则新建）。

---

## 局限性

- **仅支持公开仓库** — 私有仓库无法访问
- **不支持 TypeScript** — 需要先编译成 JS 再部署
- **大仓库可能超内存** — Workers 有 128MB 内存限制
- **不支持自定义域名/路由** — 需在 Cloudflare Dashboard 手动配置
- **不支持 Pages `/functions`** — 仅支持静态文件上传

---

## 自己搭建

如果你想自己部署这个工具：

```
npm install
npm run dev      # 本地运行
npm run deploy   # 部署到 Cloudflare
```

详细的项目结构和技术说明见下方。

---

<details>
<summary>技术细节（点开查看）</summary>

## 自己部署（详细步骤）

如果你想自己搭建这个工具的实例，跟着下面做。

### 前提条件

- 已安装 [Node.js](https://nodejs.org/)（建议 18 或更高版本）
- 已安装 [Git](https://git-scm.com/)
- 一个 Cloudflare 账号（免费版即可）

### 第一步：下载源码

```bash
git clone https://github.com/happymy/cf-work-deployer.git
cd cf-work-deployer
```

### 第二步：安装依赖

```bash
npm install
```

### 第三步：本地运行测试

```bash
npm run dev
```

打开浏览器访问 `http://localhost:8787`，看看页面能不能正常显示。如果可以，说明环境没问题。

### 第四步：修改配置（可选）

编辑 `wrangler.toml`：

```toml
name = "cf-work-deployer"          # 你的项目名，可以改成你想要的
main = "src/index.ts"              # 入口文件，不用改
compatibility_date = "2026-07-20"  # 保持最新日期
compatibility_flags = ["nodejs_compat"]
assets = { directory = "./assets" } # 前端页面文件目录
```

### 第五步：编译并部署

```bash
npm run deploy
```

部署工具会自动：
1. 用 esbuild 编译 TypeScript 源码
2. 上传编译后的 Worker 脚本到 Cloudflare
3. 上传 `assets/` 目录下的静态文件（HTML/CSS/JS）
4. 分配一个 `*.workers.dev` 域名

部署完成后会显示类似这样的地址：

```
https://cf-work-deployer.xxxx.workers.dev
```

### 第六步：绑定自定义域名（可选）

1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com)
2. 进入 Workers 和 Pages → 找到你刚部署的项目
3. 进入 **Triggers** → **Custom Domains**
4. 点击 **Add Custom Domain**，输入你的域名（如 `dp.heipi.dpdns.org`）
5. 按照提示完成 DNS 配置即可

之后就可以用自定义域名访问了。

### 更新部署

如果源码有更新，只需要重新运行：

```bash
git pull          # 拉取最新代码
npm install       # 更新依赖（如果有新的）
npm run deploy    # 重新部署
```

## 项目结构

```
cf-work-deployer/
├── src/                    # TypeScript 源码（Worker 后端）
│   ├── index.ts            # 入口文件，HTTP 路由分发
│   ├── api.ts              # Cloudflare API 封装（部署、查询、回滚等）
│   ├── deployer.ts         # 部署逻辑（Worker + Pages）
│   ├── parser.ts           # wrangler 配置解析（TOML/JSONC）
│   ├── logger.ts           # 流式日志
│   └── types.ts            # 类型定义
├── assets/                 # 静态文件（前端页面）
│   ├── index.html          # 主页面
│   ├── app.js              # 前端交互逻辑
│   ├── parser.js           # 前端配置解析和权限检测
│   ├── github.js           # GitHub API 调用
│   ├── smol-toml.js        # TOML 解析库
│   └── styles.css           # 样式
├── tests/                  # 测试
│   └── unit/
│       ├── api.test.ts
│       ├── deployer.test.ts
│       └── parser.test.ts
├── wrangler.toml           # Cloudflare Workers 配置
├── worker.js               # 编译后的 Worker 脚本（git 追踪）
├── package.json
├── tsconfig.json
└── vitest.config.ts
```

## 支持的绑定类型

| TOML 配置 | 绑定类型 | 说明 |
|-----------|---------|------|
| `kv_namespaces` | kv_namespace | KV 键值存储 |
| `d1_databases` | d1 | D1 关系型数据库 |
| `r2_buckets` | r2_bucket | R2 对象存储 |
| `queues` | queue | 消息队列 |
| `services` | service | 跨 Worker 服务调用 |
| `durable_objects` | durable_object_namespace | 有状态对象 |
| `ai` | ai | Workers AI 推理 |
| `browser` | browser_rendering | 浏览器渲染 |
| `analytics_engine_datasets` | analytics_engine | 数据分析引擎 |
| `workflows` | workflows | 工作流 |
| `hyperdrive` | hyperdrive | 数据库连接池 |
| `vectorize` | vectorize | 向量数据库 |
| `mtls_certificates` | mtls_certificate | mTLS 客户端证书 |
| `assets` | assets | 静态资产绑定 |
| `version_metadata` | version_metadata | 版本元数据 |

## 脚本命令

| 命令 | 用途 |
|------|------|
| `npm run dev` | 本地开发（localhost:8787） |
| `npm run deploy` | 部署到 Cloudflare |
| `npm run typecheck` | TypeScript 类型检查 |
| `npx vitest run` | 运行测试 |
| `npx vitest` | 监听模式运行测试 |

## 与 Wrangler CLI 对比

| 功能 | Wrangler | 本工具 |
|------|----------|--------|
| 需要本地安装 | 需要 Node.js + wrangler | 不需要，浏览器即可 |
| TypeScript 编译 | 自动编译 | 不支持，需预编译 JS |
| 私有仓库 | 支持 | 仅公开仓库 |
| 自定义域名/路由 | 支持 | 需手动配置 |
| 本地开发服务器 | 有 | 无 |
| Pages /functions | 支持 | 仅 Direct Upload |

</details>
