# 错题系统 · cuoti-web

> **当前状态（2026-12-30，迁移完成）**：唯一后端是 **Java / Spring Boot 3 + MongoDB**（`backend-java/`，Maven，IDEA 打开 `pom.xml`）；唯一前端是 **Vue 3 + TypeScript**（`web/`，构建到 `public/app/`，访问 `/app/`）。旧版 Node 后端（`server.js`、`lib/`、`tests/backend`、旧 Node 启动脚本、Node Docker 配置）与旧版 `public/` 页面（`index.html`、`app.js`、登录/注册/找回密码 HTML、`core/`）已删除；`public/` 只保留 Vue 构建产物 `app/`、图标 `icons/` 与供 PDF 内联的 `styles.css`。迁移过程与历史记录见 [JAVA-MIGRATION.md](JAVA-MIGRATION.md) 与 [JAVA-CUTOVER.md](JAVA-CUTOVER.md)。

日常开发约定：主工作副本在 `G:\work\cuoti-web`（Git 分支 `feature/vue3-ts`）。

独立浏览器版，不依赖 DSH 侧边栏，也不需要 AI agent 在后台。

## 快速开始（Java 后端 + Vue 3 前端）

```powershell
# 1) MongoDB（已运行可跳过；本机数据库已迁到 G 盘）
& 'G:\dev-tools\mongo\start-mongo.ps1'

# 2) Java 后端（唯一后端，同时托管 /app/ 前端）
cd G:\work\cuoti-web
.\start-java.ps1            # 或 start-java.cmd；默认 http://127.0.0.1:8080/app/
```

- 界面入口：http://127.0.0.1:8080/app/ （`/` 与旧登录地址会由 Java 跳转到 `/app/` 对应路由）。
- 前端热更新：`npm run dev:web`（Vite，默认 5174，`/api` 代理到 Java 8080）。
- 前端构建：`npm run build:web` → 输出 `public/app/`；前端检查：`npm run typecheck`、`npm run test:web`（Vitest 34 项）。
- 后端测试：`cd backend-java; mvn test`（63 项，临时库 + 临时 home）；打包：`mvn -DskipTests package`。
- 生产部署：`Dockerfile` 为 Maven 构建 Java + JRE 21 + Chromium 的多阶段镜像，`docker-compose.yml` 与 `Caddyfile` 均指向 Java 服务（端口 8787）。

## 目录结构

```text
cuoti-web/
├─ backend-java/        Java 后端（Spring Boot 3 + MongoDB，Maven；IDEA 打开 pom.xml）
│  ├─ src/main/java/com/cuoti/web/   config / security / service / web
│  ├─ src/main/resources/            application.yml、提示词/字段/分类/帮助资源
│  └─ src/test/java/com/cuoti/web/   集成测试（临时库 + 临时 home）
├─ web/                 前端源码（Vue 3 + TypeScript + Vite）→ 构建到 public/app/
│  ├─ src/views/        全部页面（总览/学生/题库/录入/组卷/报告/导入导出/个人资料/设置（含 AI 设置）/管理概览/账号管理/数据审计/帮助/登录注册找回）
│  ├─ src/api/          接口客户端；src/components/ 组件；src/lib/ 纯逻辑；src/styles/ 样式
│  ├─ src/router.ts     /app/ 路由（hash）+ 登录守卫
│  └─ vite.config.ts    base=/app/、/api 代理到 8080、outDir=../public/app
├─ public/              静态资源：app/（Vue 构建产物，勿手改）、icons/、styles.css（设计 token/旧类名，供 PDF 内联）
├─ tests/               frontend/（Vitest 单测）与 e2e/（Playwright，webServer 启动 Java jar）
├─ start-java.ps1/.cmd  启动脚本（Java 后端 + 静态资源；-Port、-RebuildWeb）
├─ Caddyfile / Dockerfile / docker-compose.yml   生产部署（Java 镜像）
└─ .env                 本机配置（不入库；SMTP / 注册模式等）
```

- **改界面只改 `web/src/`**，`public/app/` 是 `npm run build:web` 的产物。
- **后端只写 Java（`backend-java/`）**；前端只写 `web/`（Vue 3 + TS）。
- 更多：后端见 [backend-java/README.md](backend-java/README.md)，前端见 [web/README.md](web/README.md)，迁移记录见 [JAVA-MIGRATION.md](JAVA-MIGRATION.md) / [JAVA-CUTOVER.md](JAVA-CUTOVER.md)。

## 页面与导航

所有页面都在 `/app/`（Vue 3 + TypeScript，hash 路由）：

- 登录/注册/找回密码：`#/login`、`#/register`、`#/reset-password`（独立无侧栏布局；密码登录 + 邮箱验证码登录；旧地址 `/login`、`/register`、`/reset-password` 由 Java 302 到对应路由）。
- 普通用户 / 本地模式：学生（`#/students`）、题库（`#/bank`）、录入（错题 `#/intake?kind=wrong`、同类型题 `#/intake?kind=similar`、AI 找同类型题 `#/similar-find` 独立页面）、组卷（`#/compose`、`#/compose/history`）、报告（`#/report`、`#/report/history`）、导入导出（`#/export?tab=export|import|history`；旧的 `#/export?tab=students|wrong|papers|reports|profiles` 会打开导出并预选对应内容；旧地址 `#/tasks` 跳到 `#/export`）。总览（`#/overview`）不在左侧导航，点击左上角「错题系统」即可回到总览；个人资料（`#/account`）、设置（`#/settings?tab=account|page|ai`）和帮助（`#/help`）在右上角。
- 超级管理员：登录后默认进入管理概览（`#/admin`），侧栏只有 管理概览、账号管理（`#/admin/accounts?tab=changes|approval|status`）、数据审计（`#/admin/audit?tab=accounts|archives|events`）；超级管理员只管理账号，没有自己的学生、题卡、组卷、报告等业务数据，也没有导入导出，访问 `#/export`、`#/tasks` 等业务地址会回到 `#/admin`；右上角同样有 设置 / 帮助 / 账号。
- 顶栏：主题图标（仅太阳/月亮 SVG，切换浅色/深色，localStorage `cuoti-theme-v2`）、设置、帮助、账号头像与显示名（进入个人资料）；不再有全局刷新与退出按钮，退出登录在「设置 → 账号设置」。
- 交互约定（与旧版一致）：侧栏二级导航（录入/组卷/报告/账号管理/数据审计）默认收起，各组独立展开/收起（点开其他分组不会收起已展开的分组），进入对应页面或子页时自动展开所在分组并高亮；删除、注销、拒绝等危险操作统一使用页内确认弹窗（支持取消、遮罩、Esc，处理中禁用按钮），不使用浏览器原生 `confirm`/`alert`；学生列表每页 6/12/24/48、错题记录 5/10/20、题库 5/10/20/50，每页条数保存在 localStorage `cuoti-page-sizes-v5`（设置 → 页面设置里也可以修改/恢复默认）；翻页/筛选后选中学生自动跟随当前页。顶栏标题跟随录入类型（错题录入/同类型题录入/AI 找同类型题）、账号管理/数据审计标签变化；导入导出固定为“导入导出”。 全站链接与文字导航不使用下划线，当前项用强调色 / 字重 / 胶囊背景区分；设置与个人资料中的卡片统一 14px 间距；页面切换带轻量淡入（遵守“减少动效”设置），卡片带轻阴影、全站使用细滚动条与统一焦点环。 个人资料只展示用户名、邮箱、生日、年龄、任教学科、联系方式与个人简介（不显示学校，后端字段与接口不变）。界面采用钴蓝主色（浅色 / 深色两套）、侧栏导航 SVG 图标与柔和卡片阴影。
- 设置页：账号设置（账户安全：修改密码、申请修改邮箱/注销、查看与撤回申请、退出登录）、页面设置（主题：浅色 / 深色 / 跟随系统；界面密度：舒适 / 紧凑；减少动效；顶栏副标题；自动展开当前分组；默认每页条数；可一键恢复默认设置）、AI 设置（原 AI 设置页整体内嵌）；个人资料页只负责头像与资料编辑。各 AI 操作（录入/同类型题/题卡 AI 分析、找同类型题、学生画像、生成报告）在调用前弹出统一「AI 确认」框，临时选择模型配置、提示词大纲、分析标准并预览最终提示词；页面内不再内联摆放 AI 生成设置。

主要功能：学生新增/改年级、学生画像 AI 分析与历史、题卡查看/编辑/复习次数/状态、AI 错题分析草稿、AI 找同类型题（独立页面：来源错题→候选→写入题库）、同类型题分析、组卷（第二行横排筛选；左侧试卷预览；右侧已选题目与题目列表，支持推荐/预览/保存/录结果/PDF）、学习报告（生成/编辑/保存/历史/PDF）、导入导出（顶层 导出/导入/历史记录 三模式；导出页固定一屏、可同时勾选要导出的内容——学生/题目/组卷/学习报告/画像分析，勾选后在下方切换分类挑选具体条目，在页面底部一次导出：学生/题目/组卷/报告合为一个 ZIP，画像分析单独成包；学生关联资料、字段与隐私设置收进底部「导出设置」弹窗、ZIP 导入预览确认（每条题目/组卷/报告/文档可展开查看题面、答案、解析、组卷题目、报告摘要等详情）、历史记录）、个人资料（头像裁剪/资料编辑，不显示学校）、管理概览、账号管理（信息变更/账号审批/账号状态）、数据审计（账号数据/注销归档/操作记录与详情分栏）、设置（账号设置/页面设置/AI 设置）与统一 AI 确认弹窗。

## 环境变量与配置（摘要）

- `CUOTI_HOME`（默认 `~/.cuoti-system`）：`config.json`（题库 root 等）、`mongo.json`（MongoDB URI/DB）、`ai-settings-accounts/<账号>.json`（每账号 AI 配置与提示词，密钥只在服务端）。
- `MONGODB_URI` / `MONGODB_DB` 覆盖 Mongo 配置；Java 版只支持 MongoDB，没有文件模式回退。
- `CUOTI_WEB_PORT`（默认 8080）、`CUOTI_SESSION_SECRET`（两端兼容的会话 HMAC 密钥，启用账号时必须设置稳定值）、`CUOTI_PASSWORD` / `CUOTI_USERNAME`（首次空库创建超级管理员）、`CUOTI_REGISTRATION_MODE`（approval/open/disabled）、`CUOTI_SMTP_*`（验证码邮件）、`CUOTI_CHROME` / `CUOTI_EDGE`（PDF 浏览器路径）、`CUOTI_JOB_WORKER=0`（仅关闭 Java 后台任务 worker）、`CUOTI_JOB_CONCURRENCY` / `CUOTI_PDF_CONCURRENCY`。
- 应用内「设置 → AI 设置」可配置兼容 OpenAI 的多模态模型（TTS 等不涉及）；不配置 AI 时，录入/题库/组卷照常可用（AI 分析草稿会回退本地规则草稿）。

## 数据、备份与隐私

- 默认数据全部在 MongoDB：`students`、`cards`、`papers`、`documents`、`imported_files`、`generation_jobs`（及 GridFS `job_files`）、`account_audit`、`data_audit_log`、`data_exports`、`data_imports` 等；`config.json` 的 `root` 仍用于部分接口（如题卡目录校验）与 `/api/asset`。
- 备份：`mongodump`（或 Docker 数据卷）+ 备份 `CUOTI_HOME`；页面没有一键恢复。导入导出页的 ZIP 导出/导入可用于账号内学生与资料的迁移（导入不会覆盖已有数据，重名自动加「（导入）」）。
- 隐私：API Key 只在服务端，接口与数据审计不回显完整 Key；数据导出包与注销归档不包含 AI 设置；导出可选匿名（`anonymizeName`）与隐藏 12 类字段。
- 真实数据操作请先备份；`POST /api/mongo/sync`（从文件题库覆盖重建题卡/学生）是破坏性操作，需超管且已有题卡时必须带 `?force=1`。

## 自动化测试与开发

```powershell
# 前端（cuoti-web/ 下；需要 Node 与 npm）
npm run dev:web        # Vite 开发服务器（5174），/api 代理到 Java 8080（CUOTI_DEV_PROXY 可覆盖）
npm run build:web      # 重新生成 public/app/（已提交，由 Java 在 /app/ 提供）
npm run typecheck      # vue-tsc 检查 web/（Vue 3 + TypeScript）
npm run test:web       # Vitest：纯函数与 Vue 组件（34 项）
npm run test:e2e       # Playwright：先 cd backend-java && mvn -DskipTests package，需 MongoDB 与 Edge/Chrome（webServer 启动 Java jar）

# 后端（backend-java/ 下；需要 JDK 17+ 与 Maven 3.9+、MongoDB）
mvn test               # 集成测试（临时库 cuoti_java_* + 临时 home，不碰真实库）
mvn -DskipTests package
```

- E2E 使用独立的临时 home 与临时 Mongo 库（`cuoti_e2e`），配置见 `playwright.config.ts`、`tests/e2e/global-setup.mjs`；启动脚本 `tests/e2e/start-java.mjs` 通过 `JAVA_HOME` 或 PATH 中的 `java` 运行 `backend-java/target/cuoti-web-server-0.1.0-SNAPSHOT.jar`。
- 只改 `web/src/**` 后需 `npm run build:web` 并提交 `public/app/`；`public/app/` 不要手改。
- 本机工具链（本仓库当前工作机）：JDK/Maven/MongoDB 在 `G:\dev-tools`（详见 `backend-java/README.md`）。

## 生产部署（Docker Compose + Caddy）

- `Dockerfile`：多阶段构建（`maven:3.9-eclipse-temurin-21` 构建 → `eclipse-temurin:21-jre-bookworm` + Chromium + 中文字体），运行 `java -jar /app/app.jar`，端口 8787（`CUOTI_WEB_PORT=8787`），`CUOTI_PUBLIC_DIR=/app/public`，数据卷 `/data`。
- `docker-compose.yml`：`cuoti`（Java 镜像）、`mongo`（mongo:7）、`caddy`（80/443，`Caddyfile` 反代 `cuoti:8787`）。`Caddyfile.hybrid` 混合路由示例已删除。
- `.env` 需要 `CUOTI_PASSWORD`、`CUOTI_SESSION_SECRET`、`DOMAIN` 等（示例见 `.env.example`）；云服务器步骤见 [CLOUD.md](CLOUD.md)。

## 预览

![总览 · 暖纸浅色](screenshots/overview.png)

![学生列表与学生详情](screenshots/students.png)

![录入](screenshots/intake.png)

![组卷](screenshots/compose.png)

![题卡](screenshots/card.png)

## 开发文档

- [backend-java/README.md](./backend-java/README.md)：Java 工程在 IntelliJ IDEA 中打开/运行/测试、模块与接口清单。
- [web/README.md](./web/README.md)：Vue 3 + TypeScript 前端结构、路由、构建与测试。
- [JAVA-MIGRATION.md](./JAVA-MIGRATION.md)：后端 Java/Spring Boot 迁移过程记录（历史）。
- [JAVA-CUTOVER.md](./JAVA-CUTOVER.md)：切流记录（已归档）。
- [API.md](./API.md)：HTTP 接口索引与字段说明。
- [ARCHITECTURE.md](./ARCHITECTURE.md)：系统边界、模块职责、数据模型与安全不变量（含历史 Node 说明，以当前 Java 实现为准）。
- [AGENTS.md](./AGENTS.md)、[AI-DEVELOPMENT.md](./AI-DEVELOPMENT.md)：开发交接总览（含历史 Node 段落，当前实现以 Java/Vue 为准）。
- [使用文档.md](./使用文档.md)：给老师的快速使用指南。
- [DESIGN-SYSTEM.md](./DESIGN-SYSTEM.md)：前端颜色、排版、间距、组件与状态标准。
- [BACKEND-STANDARDS.md](./BACKEND-STANDARDS.md)：后端模块边界、路由与响应契约、参数校验、安全、审计/导出规范。
