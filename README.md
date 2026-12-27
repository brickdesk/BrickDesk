# BrickDesk 拼格 — 一人公司与独立开发者工作台

[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL%20v3.0-blue.svg)](https://www.gnu.org/licenses/agpl-3.0)
[![GitHub](https://img.shields.io/badge/GitHub-brickdesk%2FBrickDesk-181717.svg?logo=github)](https://github.com/brickdesk/BrickDesk)
[![Website](https://img.shields.io/badge/Website-www.brickdesk.cn-0ea5e9.svg)](https://www.brickdesk.cn)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20.0.0-339933.svg)](https://nodejs.org/)
[![pnpm](https://img.shields.io/badge/pnpm-%3E%3D10.0.0-f69220.svg)](https://pnpm.io/)
[![Releases](https://img.shields.io/badge/Download-Windows%20%7C%20macOS%20%7C%20Linux-0078d4.svg)](https://github.com/brickdesk/BrickDesk/releases)

BrickDesk（拼格）是一款**全仓开源（AGPL-3.0）、轻量级、本地优先、全区块化（Block-based）**的个人高效工作台，专为**国内独立开发者、自由职业接单者、站长及自媒体一人公司**打造。

核心理念：**拒绝空白画布与复杂配置，开箱即用、国内直连响应、全键盘 `/` 快捷插入，一屏闭环处理「日常执行 + 接单尾款 + 资产续费 + 流量收入简报」。**

| 入口 | 地址 | 说明 |
| --- | --- | --- |
| **官方网站 / Web 工作台** | [https://www.brickdesk.cn](https://www.brickdesk.cn) | 打开即用，数据默认存本机浏览器 |
| **GitHub 开源仓库** | [github.com/brickdesk/BrickDesk](https://github.com/brickdesk/BrickDesk) | 源码、Issue 反馈与贡献 |
| **全平台客户端下载** | [GitHub Releases](https://github.com/brickdesk/BrickDesk/releases) | Windows / macOS（Apple Silicon & Intel）/ Linux / 浏览器插件 |
| **Windows 直链下载** | [BrickDesk.exe（约 6.8 MB）](https://www.brickdesk.cn/downloads/BrickDesk.exe?v=0.1.0) | 国内直连下载，`Alt + Space` 全局呼出 |
| **官方云同步端点** | `https://sync.brickdesk.cn` | 可选多端增量同步（也可自建或使用坚果云 WebDAV） |
| **开源协议** | GNU AGPL-3.0 | 全仓开源，详见下方「开源协议与商业授权声明」 |

---

## 核心功能特性

### 1. 八大高内聚预制业务区块

| 区块 | 类型标识 | 拼音首字母 | 核心能力 |
| --- | --- | --- | --- |
| **今日聚焦** | `focus-block` | `jrjj` | 严格限制最多 3 个高优任务（强制聚焦），内置番茄钟（15/25/45m）与正计时器并绑定任务累计工时 |
| **接单进度** | `project-pipeline-block` | `jdjd` | 四列状态流看板 / 紧凑列表：`沟通中` → `开发中` → `待收尾款` → `已完结`；支持多币种切换、自动高亮待收尾款与一键收齐 |
| **资产续费** | `asset-renewal-block` | `zcxf` | 跟踪域名、服务器、AI 订阅、API 额度、SaaS 订阅与 SSL 证书；支持手动增改分类、3 年/5 年/10 年及自定义天数周期，30/7 天红黄预警与一键顺延 |
| **流量与收入** | `metrics-brief-block` | `llsr` | 记录 UV/PV 与多渠道收支（接单/广告/赞赏/SaaS/其他），跨日自动汇总**本月净收入**，支持快捷指令记账与统计 Webhook 槽位 |
| **灵感剪藏** | `clip-note-block` | `lgjc` | 安全 Markdown 实时渲染（编辑/分栏/预览）、围栏代码块一键复制、网页外链预览卡片与 `#标签` 管理 |
| **轻量复盘** | `daily-review-block` | `qpfp` | 极简布尔习惯打卡进度条、自定义习惯增删、5 档状态心情与一句话今日总结 |
| **常用入口** | `quick-links-block` | `cyrk` | 收纳域名商、服务器面板、收款后台、统计与仓库等高频网址，支持分组标签与卡片一键直达 |
| **里程碑倒计时** | `countdown-block` | `djs` | 跟踪产品发布、客户交付与重要日程，自动按剩余天数排序并红黄标预警 |

### 2. 交互、性能与体验特性

- **默认跟随系统主题（0ms 防闪烁）**：内置 `跟随系统 → 浅色 → 暗黑` 三态切换，首帧渲染前同步读取本地主题缓存与系统偏好，避免白屏/暗屏闪跳。
- **Daily Note 自动按天生成与继承**：打开工作台自动初始化当日页面，并从上一期历史页面继承**未完结接单项目**与**资产续费清单**。
- **全键盘高效流**：
  - `/`：空白处弹出区块插入菜单，支持中文、英文、关键词与拼音首字母秒搜
  - `Ctrl / Cmd + K`：全局跨日期秒搜任务、客户、尾款、域名、账目、笔记与快捷操作
  - `Ctrl / Cmd + J`：快捷指令框（如 `+500 网站定制尾款`、`-89 服务器续费`、`todo 完成报价单`、`note 记录灵感`）
  - `Alt + Space`（桌面端）：全局随时呼出 / 隐藏 BrickDesk 拼格窗口
  - `Ctrl / Cmd + Enter`（浏览器插件）：在速记输入框直接将内容加入今日聚焦任务
  - `ESC`：快速关闭任意弹窗
- **大屏自适应双列布局**：宽屏模式下短区块（今日聚焦、流量与收入、灵感剪藏、轻量复盘）自动 **50% 双列并排**，看板与续费表默认 **100% 通栏**；每个区块右上角支持一键切换半宽/通栏，设置内可切换「宽屏自适应 / 舒适居中」。
- **移动端与小屏适配**：窄屏自动切换单行紧凑顶栏与可横向滚动的业务摘要胶囊条，侧边抽屉完整铺满视口。
- **首次打开示例数据与新手引导**：新用户首次访问自动预填鲜活示例（待收尾款项目、红黄标续费域名/服务器、快捷记账流水等）并展示 3 步新手引导条，支持一键清空示例开始使用，也可随时在设置中重新载入。
- **乐观更新与防误删保护**：编辑内容、重命名、折叠即时响应零卡顿；删除区块采用 **3 秒两段式防误删确认**，删除后弹出 Toast 支持**一键撤销恢复**。
- **顶部业务胶囊直达**：顶部实时聚合本月净收入、待收尾款与续费预警数，点击平滑滚动并高亮对应区块。
- **AI 副驾**：兼容标准 OpenAI 格式接口，内置**硅基流动（SiliconFlow）、阿里云百炼（DashScope）、智谱 AI（BigModel）**及自定义模型预设，可将自然语言碎碎念拆解为待办、收支与灵感并勾选写入对应区块（支持从快捷指令框无缝转交原文）。
- **数据主权**：本地优先存储，支持单区块导出 Markdown/JSON、单日页面导出 Markdown、全库导出/恢复 JSON 备份（支持智能合并或覆盖恢复）。

---

## 多端架构（Monorepo）

```text
BrickDesk/
├── packages/
│   ├── core/          # 强类型 Block Schema、Dexie 本地引擎、WebDAV/自建同步适配器、计算引擎
│   └── ui/            # React 19 区块渲染引擎、dnd-kit 拖拽排序、/ 拼音菜单、AI 副驾面板、主题系统
├── apps/
│   ├── web/           # Web 双栏工作台（日期时间轴 + 顶部摘要 + 自由区块流，弹窗按需懒加载 + 分包优化）
│   ├── extension/     # Edge / Chrome Manifest V3 侧边栏插件（一键剪藏、右键菜单队列、紧凑视图）
│   ├── desktop/       # Tauri v2 轻量桌面端（Alt+Space 全局呼出、系统托盘常驻、原生到期/尾款通知）
│   └── server/        # 双驱动增量同步服务端（Cloudflare Workers + D1 与 VPS Node.js + SQLite 无缝切换）
├── scripts/
│   └── deploy_production.mjs  # 全自动 Cloudflare 构建、部署与线上全链路验证脚本（全环境变量驱动）
├── .env.example               # 根目录部署环境变量模板
└── dist-release/              # 桌面端唯一最新构建产物输出目录（BrickDesk.exe，已加入 .gitignore）
```

---

## 环境要求

- **Node.js**：`>= 20.0.0`（运行 `apps/server` 原生 `node:sqlite` 建议使用 `Node >= 22.5` 或 `Node 24+`）
- **pnpm**：`>= 10.0.0`
- **桌面端打包（可选）**：Rust 工具链 + Windows Visual Studio C++ 生成工具（`apps/desktop/src-tauri/.cargo/config.toml` 已预配国内 `rsproxy-sparse` 镜像）

> 根目录 [.npmrc](.npmrc) 已默认配置国内 `https://registry.npmmirror.com` 镜像，无需手动切换源。

---

## 快速开始

```bash
# 1. 安装全部工作区依赖
pnpm install

# 2. 全仓静态类型检查（packages/* 与 apps/* 实时源码校验）
pnpm typecheck

# 3. 构建全部前端、插件与服务端包
pnpm --filter @brickdesk/core --filter @brickdesk/ui --filter @brickdesk/web --filter @brickdesk/extension --filter @brickdesk/server build

# 4. 启动 Web 双栏工作台开发服务器
pnpm --filter @brickdesk/web dev

# 5. 运行自建同步服务端端到端冒烟测试
pnpm --filter @brickdesk/server test:smoke
```

---

## 各端运行与自建部署指南

### 1. Web 端（`apps/web`）

- 本地开发：`pnpm --filter @brickdesk/web dev`
- 生产构建：`pnpm --filter @brickdesk/web build`（产物位于 `apps/web/dist/`）
- 在线使用：[https://www.brickdesk.cn](https://www.brickdesk.cn)
- 离线与便携部署：`base: './'` 同时兼容桌面端与任意静态托管平台（Cloudflare Pages、腾讯云 EdgeOne、阿里云 ESA、对象存储静态网站）或 Nginx 服务器，**无需后端即可完整运行**。

### 2. 浏览器侧边栏插件（`apps/extension`）

同时适配 **Microsoft Edge** 与 **Google Chrome**（Manifest V3 + `sidePanel` API）：

1. 构建插件：`pnpm --filter @brickdesk/extension build`
2. 打开 `edge://extensions` 或 `chrome://extensions`，开启「开发者模式」
3. 点击「加载解压缩的扩展」，选择 `apps/extension/dist`
4. 使用方式：
   - 点击工具栏图标常驻打开侧边栏紧凑工作台
   - 点击「一键剪藏当前网页 / 选中文本」自动抓取标题、URL、站点与选中摘要落入 `clip-note-block`
   - 在任意网页选中文字右键选择「剪藏到拼格（BrickDesk）灵感块」自动入队并打开侧边栏
   - 视图筛选栏支持 `全部` / `聚焦 n/3` / `剪藏` / `收支与项`

### 3. 桌面端（`apps/desktop` — Tauri v2）

- 在线直接下载（Windows）：[BrickDesk.exe（约 6.8 MB）](https://www.brickdesk.cn/downloads/BrickDesk.exe?v=0.1.0)
- 本地开发：`pnpm --filter @brickdesk/desktop dev`
- Rust 静态检查：`pnpm --filter @brickdesk/desktop check:rust`
- 构建单文件可执行程序：`pnpm --filter @brickdesk/desktop build:exe`
- 最新可执行文件输出位置：`dist-release/BrickDesk.exe`（发布模式启用 `opt-level = "s"`、`lto = true`、`strip = true` 瘦身优化）
- 桌面端特性：
  - 全局快捷键 **`Alt + Space`** 随时呼出或隐藏工作台
  - 点击关闭按钮自动最小化至系统托盘后台常驻，托盘菜单支持快速打开 `Ctrl+J` 快捷指令与完全退出
  - 每日首次启动若存在待收尾款或 30 天内到期资产，自动发送一次去重原生系统提醒通知

### 4. 双模云同步与双驱动服务端（`apps/server`）

客户端左下角「同步与备份」支持 **云端增量同步（默认 `https://sync.brickdesk.cn`，可填自建地址）** 与 **坚果云 / 标准 WebDAV** 两种方式，顶部「同步」按钮自动按当前启用模式分流：

#### 方式 A：自建云端同步服务（Cloudflare Workers + D1 或 VPS Node.js + SQLite）

共享同一套纯 Web Standard Hono 业务逻辑、一份标准 SQLite Schema（`apps/server/migrations/0001_init.sql`）与统一异步 `ISyncStore` 存储接口。

- **免注册快速开启**：一键生成专属 `Sync Key` 多端同步，也支持邮箱验证码绑定与找回（配置邮件网关后生效）。
- **边缘缓存与安全保护**：公开配置接口走 12 小时边缘缓存；写接口自动拦截爬虫 UA；无密钥健康检查与 `robots.txt` 零数据库读取。
- **高熵随机路径管理后台**：HMAC 签名 HttpOnly Cookie 鉴权、`X-Robots-Tag: noindex, nofollow`、禁止写入 `robots.txt`，支持账号签发/吊销、SEO/公告/交流群/统计代码配置、用户反馈管理、邮件/通知/AI 接口配置（支持后台直填脱敏保存）以及 AI 运营助手。

##### 部署模式 1：一键部署到自己的 Cloudflare 账号
1. 复制环境变量模板并填入你自己的凭据与域名：
   ```bash
   cp .env.example .env
   ```
   至少填写：`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`、`CF_ZONE_NAME`（其余资源名与域名可按需修改；`ADMIN_PATH`、`ADMIN_PASSWORD`、`ADMIN_SESSION_SECRET` 留空时脚本会自动生成高熵随机值写回本地 `.env`）。
2. 执行一键构建、部署与全链路验证：
   ```bash
   pnpm deploy
   ```
   脚本会自动根据 `apps/server/wrangler.example.toml` 生成本地 `apps/server/wrangler.toml`、创建/复用 D1 数据库并执行迁移、部署 Workers 与 Pages、配置裸域 301 重定向到 `www.` 主域名，并完成线上冒烟校验。

##### 部署模式 2：自建 VPS（Node.js + SQLite）
1. 复制 `apps/server/.env.example` 为 `apps/server/.env`，填入 `ADMIN_PATH`、`ADMIN_PASSWORD`、`ADMIN_SESSION_SECRET` 及可选邮件/通知/AI 配置。
2. 构建并启动（建议 Node `>= 22.5` 或 `Node 24+`）：
   ```bash
   pnpm --filter @brickdesk/server build && node apps/server/dist/index.js
   ```
3. 使用 Nginx / Caddy 为你的域名配置 HTTPS 反向代理到 `127.0.0.1:8787`。
4. 如需从已有 Cloudflare D1 迁回 VPS SQLite，可执行：
   ```bash
   pnpm --filter @brickdesk/server migrate:from-d1
   ```
   会自动导出 D1 全量 SQL 并写入 `apps/server/data/brickdesk.sqlite`。

- 主要接口清单：
  - `GET /v1/health` — 健康检查（无密钥时零数据库读取；带 `X-Sync-Key` 时校验密钥）
  - `GET /v1/public/config` — 公开站点公告/SEO/统计配置（12 小时边缘缓存）
  - `POST /v1/auth/quick-key` — 一键签发专属 `Sync Key`
  - `POST /v1/auth/email-code` — 发送 6 位邮箱验证码（5 分钟有效）
  - `POST /v1/auth/verify-email` — 校验验证码（防爆破上限 5 次）并签发 / 复用 `Sync Key`
  - `POST /v1/sync/delta` — 基于 `server_seq` 游标与时间戳 LWW 的双向增量同步
  - `GET /v1/sync/snapshot`、`PUT /v1/sync/snapshot` — 全量快照读取与写入
  - `POST /v1/feedback` — 用户反馈与建议提交（自动拦截爬虫并触发异步通知）

#### 方式 B：坚果云 / 标准 WebDAV（零服务器成本）
- 默认地址：`https://dav.jianguoyun.com/dav/`
- 填写账号邮箱与应用专用密码（请勿填写登录密码）
- 默认开启 **Web Crypto AES-GCM 端到端加密**（PBKDF2 SHA-256 100,000 轮派生），多端同步时保持相同加密口令
- 支持设置自动同步间隔（分钟），采用时间戳 Last-Write-Wins 冲突合并策略（软删除同步传播，防已删区块复活）

---

## 常用脚本速查

| 命令 | 说明 |
| --- | --- |
| `pnpm typecheck` | 全仓工作区包静态类型检查 |
| `pnpm build` | 通过 Turborepo 按依赖序执行构建 |
| `pnpm --filter @brickdesk/web dev` | 启动 Web 端开发服务器 |
| `pnpm --filter @brickdesk/extension build` | 构建 Edge / Chrome 侧边栏插件到 `apps/extension/dist` |
| `pnpm --filter @brickdesk/server test:smoke` | 运行同步服务端 SQLite 与 D1 双驱动端到端冒烟测试 |
| `pnpm deploy` | 一键构建、部署至 Cloudflare 并执行全链路线上验证 |
| `pnpm --filter @brickdesk/server migrate:from-d1` | 将线上 Cloudflare D1 数据一键导出迁移至本地 SQLite |
| `pnpm --filter @brickdesk/desktop build:exe` | 构建轻量桌面端单文件可执行程序（输出 `dist-release/BrickDesk.exe`） |
| `pnpm clean` | 清理构建输出目录 |

---

## 数据安全与隐私声明

- **本地优先**：所有业务数据与 AI API Key 默认仅保存在本机浏览器 / 桌面端 IndexedDB，不会主动上报至任何第三方。
- **可选云同步**：仅在你主动开启官方或自建云同步、或配置坚果云 WebDAV 时，数据才会离开本机设备。
- **端到端加密**：启用 WebDAV 端到端加密后，请妥善保管加密口令；口令丢失将无法解密云端密文快照。
- **备份建议**：更换设备或重大版本升级前，建议在「同步与备份 → 导出备份与偏好」中下载一份全库 JSON 备份归档。
- **安全反馈**：如发现安全漏洞或隐私风险，请通过官网内「反馈与社群」入口私信联系维护者，勿在公开 Issue 中直接披露可被利用的细节。

---

## 开源协议与商业授权声明

### 开源许可（GNU AGPL-3.0）
- 本仓库全部源代码（包含 `packages/*`、`apps/*` 与 `scripts/*`）均基于 **[GNU Affero General Public License v3.0（AGPL-3.0）](https://www.gnu.org/licenses/agpl-3.0)** 协议开源。
- **你可以**：自由查看、学习、个人使用、自建部署、修改以及按 AGPL-3.0 条款再分发本项目代码。
- **你必须**：
  1. 保留原始版权声明与开源协议说明；
  2. 如果你修改了本项目代码并向他人分发，**或通过网络向其他用户提供修改后的在线服务（SaaS / 托管服务）**，必须依据 AGPL-3.0 协议**完整公开对应的修改后源代码**。

### 品牌与商业授权说明
- **商标与品牌**：「BrickDesk」「拼格」名称、Logo 图形及官方域名 `brickdesk.cn` 归项目原作者所有。二次分发或自建部署版本请使用独立名称与标识，避免与官方托管服务混淆。
- **商业闭源授权**：如企业或个人需要将 BrickDesk 集成到闭源商业产品或私有 SaaS 中且不希望受 AGPL-3.0 开源传染条款约束，请通过官网 [www.brickdesk.cn](https://www.brickdesk.cn) 内的「反馈与社群」联系作者获取独立商业授权。

---

## 免责声明

- 本软件按「现状（AS IS）」提供，不附带任何明示或暗示的担保（包括但不限于适销性、特定用途适用性及无错误保证）。
- 使用者应自行负责本地与云端数据的定期备份、密钥保管与合规使用。因操作不当、设备故障、第三方云服务中断、API 费用或密码丢失造成的任何直接或间接损失，作者及贡献者不承担责任。
- 本项目内置 AI 副驾功能需用户自行配置第三方模型服务接口与 API Key，相关调用费用、内容准确性及数据合规均以所选模型服务商条款为准。

---

## 参与贡献

欢迎提交 Issue、功能建议与 Pull Request：

1. Fork 本仓库并基于 `main` 创建特性分支
2. 完成修改后运行 `pnpm typecheck` 与相关包的构建/测试
3. 提请 PR 时简述改动目的、影响范围与验证结果，并确保未混入 `.env`、`wrangler.toml` 或个人隐私数据
