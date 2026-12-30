# cuoti-web 开发交接指南（给 AI Agent）

> **迁移完成状态（2026-12-30）**：Node 后端（`server.js`、`lib/`、`tests/backend`、旧启动脚本、Node Docker 配置）与旧版 `public/` 页面（`index.html`、`app.js`、登录注册页、`core/`）已删除。当前唯一后端为 Java（`backend-java/`，Spring Boot 3 + MongoDB），唯一前端为 Vue 3 + TypeScript（`web/`，构建到 `public/app/`，访问 `/app/`）；`Dockerfile`、`docker-compose.yml`、`Caddyfile` 均指向 Java 服务，`Caddyfile.hybrid`/`start-cuoti.*`/`npm run seed:dev` 等已不存在。下文如出现 Node 后端、旧版 `/` 页面、混合切流、`public/core` 等描述，均为迁移前的历史说明，不再适用；运行方式以 `README.md` / `backend-java/README.md` / `web/README.md` 为准。

> **主工作副本（2026-12-31 起）**：`G:\work\cuoti-web`（Git 分支 `feature/vue3-ts`）。后端默认只开发 **Java / Spring Boot**（`backend-java/`，IDEA 打开 `pom.xml`）；前端默认只用 **Vue 3 + TypeScript**（`web/`）。Node 后端（`server.js` + `lib/`）冻结为未迁移功能的实现与回退参考，不再新增功能；旧版 `public/` 页面只维持尚未迁移到 Vue 的功能。一键启动：在 `cuoti-web` 运行 `.\start-java.ps1`（默认 `http://127.0.0.1:8080/app/`）；前端热更新 `npm run dev:web` 默认代理到 Java 后端 8080。C 盘旧副本仅作参考/回退。

本文件是 `cuoti-web`（初中数学错题系统网页版）的权威开发说明。**接手顺序：先看 [AI-DEVELOPMENT.md](./AI-DEVELOPMENT.md) 的交接流程，再看 [ARCHITECTURE.md](./ARCHITECTURE.md) 的系统结构，然后按任务读本文件、[API.md](./API.md)、[DESIGN-SYSTEM.md](./DESIGN-SYSTEM.md)、[BACKEND-STANDARDS.md](./BACKEND-STANDARDS.md)；功能行为再看 [README.md](./README.md) 和 [使用文档.md](./使用文档.md)。**

> 本文档按 **2026-12-30** 当前代码梳理。规模参考：`server.js` 约 1,590 行、`public/app.js` 约 13,100 行、`public/styles.css` 约 5,250 行；行数会变化，定位代码以函数名和章节为准。最后两章是验证清单和快速索引。

## 1. 先记住这些事实

- **这不是 DSH 插件**，而是独立运行的浏览器应用。不要修改 DSH、DSH Web GUI 或其他项目目录来解决本应用的问题。
- 仓库根目录是工作区根目录；本应用在 `cuoti-web/`。提交前用 `git status --short` 确认范围，通常只提交 `cuoti-web/`。
- 技术栈（`feature/vue3-ts`，主工作副本 `G:\work\cuoti-web`）：
  - 后端默认：**Java / Spring Boot 3.5.16 + MongoDB**（`backend-java/`，Java 17+，Maven，可直接用 IDEA 打开 `pom.xml`）。
  - 前端默认：**Vue 3 + TypeScript + Vite**（`web/`，构建到 `public/app/`，访问 `/app/`）。
  - 旧版保留：Node 后端 `server.js` + `lib/*.js` 与 `public/` 原生页面已冻结（不再新增功能），只保留尚未迁移接口与回退能力；两套共用的纯函数在 `public/core/*.js`。
- **后端正在迁移到 Java**（2026-12-30 用户决策）：`backend-java/` 是 Spring Boot 3.5.16 + MongoDB（Java 17+，Maven，可直接用 IDEA 打开 `pom.xml`）。当前已实现健康检查、登录/会话（与 Node 的 scrypt 哈希和 `cuoti_session` HMAC cookie 兼容）、`/api/account`、`/api/mongo/status`、`/api/dashboard`、AI 设置全套接口（模型配置/标准/大纲/测试连接，共用 Node 的 `ai-settings-accounts/<ownerId>.json`）、后台任务队列与 `/api/jobs`（`generation_jobs` + GridFS `job_files`，`pdf`/`data-export` 任务）、数据导出目录 `/api/data/export/catalog` 与静态页托管；新版 `/app/` 的总览、学生、题库、后台任务、AI 设置均可在 Java 后端使用。数据导出任务当前只支持按学生导出默认完整字段（其它选择方式由 Node 继续提供）。工作区第一批接口也已迁移：`/api/taxonomy`、`POST /api/students`、`PATCH /api/student`、`POST /api/cards`、`GET/PATCH /api/card`、`POST /api/card/review`、`GET /api/asset`、`GET /api/papers`、`POST/DELETE /api/paper`、`POST /api/paper/result`、`GET/POST/DELETE /api/reports/saved`、`GET /api/documents`、`GET /api/reports/weekly|profile`、`POST /api/export/pdf`（仅 Mongo 模式；测试见 `WorkspaceIntegrationTest`）。AI 分析与同类型题接口也已迁移：`GET /api/analysis/scenarios`、`POST /api/analysis`、`POST /api/analyze`、`POST /api/similar/find|save|analyze`（模型配置选择/提示词拼装/录入草稿本地回退/图片抽取与 SHA-1 去重/关联错题合并；测试见 `AiAnalysisIntegrationTest`，上游为本地 stub）。学生画像历史（默认标题规则、启动回填）与 `/api/help` 也已迁移（测试见 `ProfileHelpIntegrationTest`）；旧版导出页的按学生/组卷/报告/画像导出、导出/导入历史与导入 PDF 下载已迁移（测试见 `TransferExportIntegrationTest`）。数据导入预览/确认/还原（`POST /api/data/import/preview|confirm|import`）与直接复制（`POST /api/data/transfer`，仅超管，含按题目 `cardIds` 复制）也已迁移。同步导出 `POST /api/data/export`（按题目/自定义字段/匿名隐私/混选）、后台 `data-export` 的非学生选择方式也已迁移（`ExportOptionsIntegrationTest` 7 项）。尚未迁移：`/api/superadmin/*` 其余未列接口（数据审计详细分栏 6 个接口已全部迁移）。`/api/mongo/sync` 也已迁移（`MongoSyncIntegrationTest` 3 项；Java 只在显式调用时同步，不做启动自动导入）。超级管理员第一批已迁移：`/api/admin/users*`（注册审批）、`/api/superadmin/users*`（分页/修改/冻结/注销/批量注销+归档）、`/api/superadmin/account-requests*` 与用户侧 `/api/account/requests*`、`/api/superadmin/data-audits`、`/api/superadmin/audit/logs`（测试见 `SuperAdminIntegrationTest`；所有超管接口非超管一律 403「需要超级管理员权限」）。登录与验证也已迁移：注册邮箱验证码与注册、邮箱验证码登录、找回密码、登录后修改密码（旧会话/旧密码失效）、`PATCH /api/account` 个人资料与 GridFS 头像、身份修改转账号申请、SMTP 邮件（`CUOTI_SMTP_*`，未配置时验证接口 503），登录成功补写 `login_success` 审计（测试见 `AuthVerificationIntegrationTest`）。详见 [JAVA-MIGRATION.md](./JAVA-MIGRATION.md)；**切流与回退步骤见 [JAVA-CUTOVER.md](./JAVA-CUTOVER.md)**（阶段 A 混合路由：Java 用 `CUOTI_JOB_WORKER=0` 启动，Node 继续跑任务 worker）。二者共用同一 MongoDB/`CUOTI_HOME` 与 `CUOTI_SESSION_SECRET`；不要双端同时执行后台任务。
  - 唯一 npm **运行**依赖是 `mongodb`；Vue/Vite/TypeScript/Vitest/Playwright 在 `devDependencies`，仅用于开发/构建/测试；
  - 不要再引入第三套前端或新的 UI 框架；后台任务队列基于现有 MongoDB（`lib/job-queue.js`），不引入 Redis/消息中间件。
- 默认地址：Java 后端 `http://127.0.0.1:8080`（`/app/` 新版界面、`/` 旧版界面，`CUOTI_WEB_PORT` 可改）；旧版 Node `node server.js` → 8787（`start-cuoti.ps1 -Port 8788` 用 8788）。
- 本机日常启动：MongoDB 在 `G:\dev-tools\mongo`（先运行 `G:\dev-tools\mongo\start-mongo.ps1`，27017，数据目录 `G:\dev-tools\mongo\prod-data`），然后 `start-java.ps1`（或 `start-java.cmd`，默认 8080）。**操作前先探测实际端口与 `/api/health`、`/api/dashboard`**。
- 仓库内只保留 `cuoti-web` 这一个项目。
- 分支约定：`main` 保持通用稳定功能；社区功能在 `feature/community` 分支开发，不合并回主分支。其他功能用 `feature/<name>` 分支；提交/分支规范见 `BACKEND-STANDARDS.md`。

## 2. 启动与调试

在 `cuoti-web/` 目录执行。

### 本机（Windows，带本地 MongoDB）

```powershell
# 1) MongoDB（已在运行可跳过）
& 'G:\dev-tools\mongo\start-mongo.ps1'

# 2) 默认：Java 后端 + /app/（Vue 构建产物）+ /（旧版页面），默认 8080
.\start-java.ps1
```

- 前端热更新：`npm run dev:web`（Vite，默认 5174，`/api` 代理到 Java 8080；连旧 Node 设 `CUOTI_DEV_PROXY=http://127.0.0.1:8787`）；构建：`npm run build:web` → `public/app/`。
- 旧版 Node 回退：`.\start-cuoti.ps1 -Port 8788`（会找 `G:\dev-tools\mongo` 或 `CUOTI_MONGOD` 启动 MongoDB，随后调用 `start-lan.ps1` 启动 `server.js`）；或 `node server.js`（默认 8787）。
- 已有服务时先判断是否需要重启；Java 代码改动后重启 Java 进程，Node 代码改动后重启 Node 进程。

### 前台开发

```powershell
# Java（等效于 start-java.ps1；默认 8080）
cd backend-java
mvn spring-boot:run

# 旧版 Node（回退；默认 8787）
node server.js
```

或在 Docker / Linux 环境使用 `docker compose`（见 [CLOUD.md](./CLOUD.md)）。

### 调试顺序

1. `GET /api/dashboard`：确认服务、数据和 Mongo/文件模式；
2. `GET /api/settings/ai`：确认模型配置、场景标准和大纲（**不会返回 API Key**）；
3. `GET /api/mongo/status`：确认实际存储模式；
4. 浏览器验证交互；
5. 修改 `server.js` / `lib/*.js` 后重启服务；只改 `public/*` 时通常刷新即可。

> 端口/脚本：Java 默认 8080（`start-java.ps1`）；旧 Node `start.ps1` / `node server.js` 默认 8787，`start-cuoti.ps1 -Port 8788` 使用指定端口。MongoDB 本机在 `G:\dev-tools\mongo`（`start-mongo.ps1`）。以当前脚本、环境变量和实际代码为准；改完行为记得同步相关文档。

## 3. 目录与职责

> 当前默认后端是 `backend-java/`（Java，见 [backend-java/README.md](./backend-java/README.md)），默认前端源码是 `web/`（Vue 3 + TS，见 [web/README.md](./web/README.md)）。下面的 `server.js` / `lib/` / `public/` 说明是旧版 Node 后端与旧版界面（冻结、仅回退/未迁移接口）。

```text
cuoti-web/
├─ backend-java/              [默认] Java 后端：Spring Boot 3 + MongoDB（见 backend-java/README.md）
├─ web/                       [默认] 前端源码：Vue 3 + TypeScript + Vite → 构建到 public/app/（见 web/README.md）
├─ server.js                  [旧版 Node，冻结] HTTP 服务、鉴权、静态文件、全部路由
├─ lib/                       [旧版 Node，冻结]
│  ├─ job-queue.js            MongoDB 持久化后台任务队列（generation_jobs + GridFS job_files）
│  ├─ data.js                 文件模式：读题卡、看板、帮助文档、题卡图片
│  ├─ mongo-store.js          MongoDB 模式：集合初始化、读写、迁移
│  ├─ ai-config.js            模型配置 + 提示词设置持久化、测试连接
│  ├─ accounts.js             账号、scrypt 哈希、验证码与审批（Mongo）
│  ├─ workspace.js            AsyncLocalStorage 当前账号 ownerId 上下文
│  ├─ data-transfer.js        工作区数据导出 ZIP、导入还原与旧版只读 PDF 兼容
│  ├─ data-audit.js           注销归档与数据审计
│  ├─ zip.js                  无依赖 store ZIP 读写
│  ├─ notify.js               SMTP 邮件验证码发送（旧短信适配器未启用）
│  ├─ analysis.js             调用 OpenAI 兼容 /chat/completions
│  ├─ analysis-prompts.js     六种场景、默认标准/大纲、占位符、消息拼装
│  ├─ similar.js              同类型题 AI 结果规范化、图片/关联/去重键
│  ├─ intake.js               分类数据、录入草稿（本地规则）、保存录入
│  ├─ cards.js                非题卡 Markdown（周报/组卷文档）识别
│  ├─ model-errors.js         模型请求的中文错误包装（HTTP/网络/返回格式）
│  ├─ paper.js                文件模式组卷、结果回写、复习次数
│  ├─ students.js             文件模式新增学生
│  ├─ taxonomy.json           专题/知识点/错因/难度等选项
│  └─ docs/HELP.md            应用内“帮助”的完整说明
├─ public/
│  ├─ index.html              页面外壳：侧栏、顶栏、#content、#modal-root、#confirm-root、#lightbox-root
│  ├─ app.js                  旧版全部前端逻辑、状态、模板、事件委托（ES Module，约 13,100 行）
│  ├─ core/text.js|tags.js|bank.js  旧版与 Vue 版共用的纯函数（转义/数字、标签、题库筛选搜索排序）
│  ├─ app/                    Vue 3 构建产物（index.html + assets/*），由服务端 /app/ 提供，不要手改
│  ├─ styles.css              全部样式（含大量后置覆盖，约 5,250 行 / 450KB）
│  ├─ sw.js                   Service Worker，缓存版本在 CACHE 常量
│  ├─ login.html / manifest.webmanifest / icons/
├─ web/                       Vue 3 + TypeScript + Vite 源码（App.vue、router.ts、api/client.ts、views/*.vue、lib/*.ts、styles/app.css）
├─ tests/backend/*.test.mjs   node --test：纯函数、任务队列、真实 HTTP 任务 API（临时库）
├─ tests/frontend/*.test.ts   Vitest：core 函数、Vue lib/组件
├─ tests/e2e/app.spec.ts      Playwright：旧版首页、Vue 页面、后台任务与下载
├─ vitest.config.ts / playwright.config.ts / vite 配置在 web/vite.config.ts
├─ scripts/mongo-sync.js      手动同步入口
└─ scripts/dev-seed.mjs       学习/演示用种子数据（只写测试库与临时 CUOTI_HOME）
```

其他关键文档：

- [API.md](./API.md)：接口请求示例和字段；
- [AI-DEVELOPMENT.md](./AI-DEVELOPMENT.md)：AI 接手流程、代码地图、改动配方、验证与当前待办；
- [ARCHITECTURE.md](./ARCHITECTURE.md)：系统边界、模块职责、生命周期、数据模型与安全不变量；
- [ROADMAP.md](./ROADMAP.md)：现代化路线图（阶段计划、当前进度、验收与暂不做清单）；
- [JAVA-MIGRATION.md](./JAVA-MIGRATION.md)：后端 Java 迁移方案、已完成模块、兼容契约、后续阶段与 IDEA 使用说明；
- [DESIGN-SYSTEM.md](./DESIGN-SYSTEM.md)：颜色、排版、组件和交互标准（浅色/深色 token 唯一说明）；
- [BACKEND-STANDARDS.md](./BACKEND-STANDARDS.md)：后端模块边界、路由/响应契约、参数校验、安全与文档规范；
- [lib/docs/HELP.md](./lib/docs/HELP.md)：**应用内帮助**读取的文档；
- [使用文档.md](./使用文档.md)：给老师看的功能说明；
- [CLOUD.md](./CLOUD.md)、`Dockerfile`、`docker-compose.yml`：云部署与鉴权。

## 4. 数据存储（改数据相关功能前必读）

### 4.1 本地设置文件

`CUOTI_HOME` 默认是 `~/.cuoti-system`（Windows 即 `%USERPROFILE%\.cuoti-system`）。

| 文件 | 内容 | 注意 |
|---|---|---|
| `config.json` | `{ "root": "<错题库目录>" }` | 文件模式下用来找题卡；Mongo 模式下仍可能用于辅助路径 |
| `mongo.json` | `{ "uri": "mongodb://...", "db": "cuoti" }` | 没有 `MONGODB_URI` 时据此启用 Mongo |
| `ai-settings-accounts/<ownerId>.json` | `configs`、`activeConfigId`、`prompts`（每账号独立） | **含明文 API Key，绝不能输出到日志、提交到 Git 或返回给前端；旧全局 `ai-settings.json` 启动时迁给超级管理员** |
| `users.json` | 旧版文件账号（Mongo `users` 为空时启动导入一次） | 现行账号在 Mongo；旧文件不再写入；不返回哈希 |

相关环境变量：`CUOTI_HOME`、`CUOTI_USERS_FILE`、`CUOTI_AI_SETTINGS_FILE`、`CUOTI_AI_BASE_URL`、`CUOTI_AI_API_KEY`、`CUOTI_AI_MODEL`、`MONGODB_URI`、`MONGODB_DB`、`CUOTI_MONGO_AUTOSYNC`、`CUOTI_WEB_HOST`、`CUOTI_WEB_PORT`、`CUOTI_USERNAME`、`CUOTI_PASSWORD`、`CUOTI_REGISTRATION_MODE`、`CUOTI_SESSION_SECRET`、`CUOTI_SECURE_COOKIE`、`CUOTI_CHROME`、`CUOTI_EDGE`、`CUOTI_NO_SANDBOX`。

验证码发送：`CUOTI_SMTP_HOST/PORT/SECURE/STARTTLS/USER/PASS/FROM`；完整清单见 `.env.example`。

> 直接运行 `node server.js` 不会自动读取 `.env`；`start.ps1` / `start-lan.ps1` 会读取并注入，Docker Compose 也使用它。

PDF 导出需要本机有 Edge/Chrome（可用 `CUOTI_CHROME` / `CUOTI_EDGE` 指定）；Linux 会自动添加 `--no-sandbox` 相关参数，`CUOTI_NO_SANDBOX=1` 可在其他环境手动启用；云部署请使用带 Chromium 的 `Dockerfile`。

### 4.2 MongoDB 模式（当前主要模式）

- 启用条件：`MONGODB_URI` 或 `~/.cuoti-system/mongo.json` 中有 `uri`。
- 集合：`students`、`cards`、`papers`、`documents`，以及账号 `users`、`account_counters`、`account_verifications`、`account_audit`。`documents` 常见 `type`：`学习报告`、`学生画像分析`、隔离导入的 `学情周报` / `组卷快照`，以及旧的档案、画像、学情摘要和说明文档；`buildMongoDashboard()` 每次根据 `students/cards` 实时计算。
- `cards` 主要字段包括 `relPath`、`student`、`grade`、`topicId/topic/point/cause/status/difficulty`、`reviewCount`、`date`、`images`、`meta`、`body`、`similar` 等；题卡图片在 Mongo 模式常以 Data URL 保存。同类型题另有 `dedupeKey`（全局去重键：规范后的题目文本，无文字时用第一张题目图片 URL；不是数据库唯一索引）、`relatedWrongIds` 等。
- 题库中的 `cards` 现在同时存两类题：错题（`type: 'wrong'` 或旧数据缺省）与同类型题（`type: 'similar'`）。同类型题用 `relatedWrongIds` 数组关联多道错题（多对多；同类型题的 `student` 可以为空），其上还有 `question/answer/analysis/similarity/images/body` 等字段。图片可带 `role: 'question' | 'solution'`。重复保存同类型题时只把新的 `relatedWrongIds` 合并进已有项，不会用新内容覆盖旧题；无效的关联 id 会被静默过滤。
- 旧版嵌在错题 `similar` 数组里的同类题候选由 `migrateEmbeddedSimilars()` 在启动时拆成独立同类型题（幂等，原 `similar` 字段保留）；不要删除旧字段或重建集合。按学生统计/dashboard 的错题查询必须继续排除 `type:'similar'`。
- `initMongo()`：连接到 `cards` 数量为 0 且 `CUOTI_MONGO_AUTOSYNC !== '0'` 时，会自动执行一次 `syncFromFiles()`（不是“只在第一次连接”）；`CUOTI_MONGO_AUTOSYNC=0` 可关闭。
- `POST /api/mongo/sync` 是“用文件重建 Mongo”的破坏性操作：`syncFromFiles()` 会删除不在文件中的错题、清空并重建 `students`，并继续保留 `similar` 题；Mongo 已有卡片时除非 `?force=1` 会拒绝。已修复其中按看板摘要 60 张/学生截断的问题（现用 `buildDashboard({ cardLimit: Infinity })` 取全量）；仍**不要拿真实数据尝试 force/重建**，除非用户确认且已备份。
- `mongoEnabled()` 只表示“配置了 Mongo URI”，不代表已连接成功；以 `/api/mongo/status` 的 `ready` 为准。`enabled=true, ready=false` 时列表接口可能返回空数组、写接口会抛“MongoDB 未连接”，dashboard 会尝试回退文件数据。
- Mongo 模式仍依赖 `config.json` 中的 `root`（`dashboardRoot()` 来自文件配置）：`POST /api/cards`、`/api/papers`、`/api/card`、`/api/paper*`、`/api/asset` 等接口会先检查 root，缺失时返回 409“还没有建库”；`GET /api/card` 与 `/api/dashboard` 在 Mongo 读取失败时可能回退文件。不要假设“Mongo 启用后完全不读文件”。
- 学生写入两种模式校验不同：Mongo `mongoAddStudent()` 只要求姓名/年级非空、尽力建目录并写 `students`；文件模式 `addStudent()` 限制年级为 `七上…九下` 并校验姓名中的文件系统非法字符。改学生相关行为时两边都要看。
- 新增、编辑学生/题卡/组卷/复习次数等写操作优先走 Mongo 实现；部分接口在没有 Mongo 时明确返回 409（如周报、画像、文档、PATCH 题卡/学生、报告历史、学生画像历史、全部 `/api/similar/*`）。这是现有设计，不要无意破坏。

### 4.3 文件模式

没有启用 Mongo 时，`lib/data.js` 从 `config.json` 的 `root` 读取 Markdown 题卡（frontmatter + 正文），`lib/paper.js` 等负责文件写入。文件模式是历史兼容路径，不是全部功能的等价替代：

- 文件模式可用：看板、看题卡、错题录入（**必须有 `question` 文字**，只传题图不能保存）、组卷、复习次数增减、PDF 导出等；`saveIntakeCard()` 不保存 `answerImage`，只检查题图大小（>8MB 拒绝，仅 png/jpeg/jpg/webp/gif），并会写 Markdown。
- 文件模式返回 409：`PATCH /api/card`（编辑题卡/状态）、`PATCH /api/student`（改当前年级）、`/api/reports/weekly|profile|saved`、`/api/documents`、`/api/students/profile-analyses`、全部 `/api/similar/*`。前端会根据 `state.data.similarQuestions` 等数据判断隐藏入口。
- Mongo 模式下的 `POST /api/cards` 接受只传图片（无 `question`），可存题图和学生错误答案图片；图片以 `name/path` 存、不带 `role`，单图 8MB 校验只存在于文件模式，请求总大小仍受 `readBody` 12MB 限制。

### 4.4 测试数据与真实数据

- **用户数据是真数据**。用户已有自己的学生、题卡、模型配置、自定义标准和大纲。不要删除、重置或重命名它们。
- 手工测试需要新增标准/大纲/配置时，测试后删除自己创建的对象，并核对 `/api/settings/ai` 与 `/api/dashboard` 恢复。
- 不要运行 `resetAiPrompts`、恢复默认、清空配置、清空题卡等破坏性操作，除非用户明确要求。

## 5. 后端开发规则

### 5.1 路由

- 路由都写在 `server.js` 的 `http.createServer` 大处理函数里，按 `req.method` + `url.pathname` 分支匹配。
- 典型分支：

```js
if (req.method === 'POST' && url.pathname === '/api/xxx') {
  const payload = await readBody(req)
  json(res, 200, { ok: true, data: await doXxx(payload) })
  return
}
```

- 成功通常 `{ ok: true, data }`，失败 `{ ok: false, error }`；抛出的错误会被最外层 catch 转成 500。例外：`POST /api/analysis` 直接返回 `runAnalysis()` 的扁平对象 `{ ok, scenario, mode, model, data }`；`POST /api/analyze` 在提供文字题而 AI 失败时会以 200 返回本地规则草稿并附带 `aiError`（只传图片时抛错）；`POST /api/export/pdf` 返回二进制 PDF。
- `readBody` 上限 12MB，包含图片 Data URL 时要留意大小。
- 新路由加在静态文件兜底（`GET !startsWith('/api/')`）之前；需要鉴权的 API 必须在鉴权检查之后添加。
- 改完接口同步更新 [API.md](./API.md)，AI 行为变化同步 [lib/docs/HELP.md](./lib/docs/HELP.md)。

路由分组速查（以 `server.js` 当前实现为准）：

| 范围 | 路由 |
|---|---|
| 登录 / 账号 | `GET /api/auth/config`、`POST /api/register/email/send`、`POST /api/register`、`POST /api/login`、`POST /api/auth/login-code/send`、`POST /api/auth/login-code/verify`、`POST /api/auth/password/send`、`POST /api/auth/password/reset`、`GET /logout`（重定向）、`GET /api/logout`（JSON）、`GET/PATCH /api/account`、`POST /api/account/password`、`POST /api/account/identities/send-code`、`POST /api/account/identities/verify`、`GET /api/admin/users`、`POST /api/admin/users/review`、`GET/PATCH/DELETE /api/superadmin/users`、`GET /api/superadmin/data-audits`、`GET /api/data/export/catalog`、`POST /api/data/export`、`POST /api/data/import`、`POST /api/data/transfer`、`GET /api/imported-files/:id` |
| 数据审计详情 | `GET /api/superadmin/audit/accounts`、`GET /api/superadmin/audit/account`（`section=overview|students|cards|papers|documents|importedFiles|ai|logs`）、`GET /api/superadmin/audit/account-item`、`GET /api/superadmin/audit/logs`、`GET /api/superadmin/audit/archive`、`GET /api/superadmin/audit/archive-item`；旧的 `GET /api/superadmin/data-audits` 继续兼容 |
| 看板 / 帮助 / 状态 | `GET /api/dashboard`、`GET /api/help`、`GET /api/mongo/status`、`POST /api/mongo/sync`、`GET /api/taxonomy` |
| AI 设置 | `GET/POST /api/settings/ai`、`POST /api/settings/ai/activate`、`POST /api/settings/ai/delete`、`POST /api/settings/ai/prompts`、`POST /api/settings/ai/standards`、`POST /api/settings/ai/standards/restore-defaults`、`POST /api/settings/ai/scenario-default`、`POST /api/settings/ai/templates`、`POST /api/settings/ai/test`（另有两个默认大纲 delete/restore 兼容路由，见 5.3） |
| AI 分析 / 同类型题 | `GET /api/analysis/scenarios`、`POST /api/analysis`、`POST /api/analyze`、`POST /api/similar/find`、`POST /api/similar/save`、`POST /api/similar/analyze` |
| 学生 | `POST /api/students`、`PATCH /api/student`、`GET/POST/PATCH/DELETE /api/students/profile-analyses` |
| 题卡 / 图片 | `POST /api/cards`、`GET/PATCH /api/card`、`POST /api/card/review`、`GET /api/asset` |
| 组卷 / PDF | `GET /api/papers`、`POST /api/paper`、`DELETE /api/paper`、`POST /api/paper/result`、`POST /api/export/pdf` |
| 报告 / 文档 | `GET/POST/DELETE /api/reports/saved`、`GET /api/reports/weekly`、`GET /api/reports/profile`、`GET /api/documents` |
| 后台任务（`feature/vue3-ts`） | `GET/POST /api/jobs`、`GET /api/jobs/:id`、`GET /api/jobs/:id/download`、`POST /api/jobs/:id/cancel`、`POST /api/jobs/:id/retry` |

### 5.2 鉴权与安全

- 账号存 Mongo `users`、`account_counters`、`account_verifications`、`account_audit`（`initMongo()` 后 `initAccounts()` 建索引；`users` 为空时从旧 `users.json` 导入一次），密码 scrypt 哈希；`CUOTI_REGISTRATION_MODE=approval`（默认）/`open`/`disabled`。首次没有管理员时由 `CUOTI_USERNAME`/`CUOTI_PASSWORD` 创建管理员（仅内部用户名；登录用数字 ID）；之后 env 不再覆盖账号密码。数字 `accountId` 从 1 自增：`initAccounts` 为缺 ID 的旧账号补号（管理员优先，再按创建时间），`allocateAccountId` 用 `account_counters`；注册不再需要用户名（`username` 仅内部兼容），必须邮箱验证码（`sendRegistrationEmailCode` 只给未注册邮箱发码，`createRegistration` 写入邮箱、`emailVerifiedAt`、`accountId`），手机号不参与任何注册/登录验证；找回密码只接受已验证邮箱；拒绝申请会释放邮箱。
- 验证码只存 HMAC-SHA256（purpose+target+code，密钥 `CUOTI_SESSION_SECRET`）在 `account_verifications`：10 分钟过期、60 秒冷却、每小时 5 次、最多 5 次尝试；绑定后写 `email/emailVerifiedAt`，已验证邮箱唯一；密码登录只接受数字 `accountId` 或已验证邮箱（不再接受 `usernameKey`），或已验证邮箱一次性验证码（`sendLoginCode`/`verifyLoginCode`）。手机号不参与任何验证或登录（旧 `phone*` 数据/索引保留但不读取、不写入）；`lib/notify.js` 当前只启用 SMTP；未配置服务返回 503。
- 角色只有 `user`/`super_admin`；只保留一位 `super_admin`，旧 `admin` 启动时降为 `user`，多余的 `super_admin` 也降为 `user`。`updateUserBySuperAdmin` 只能改显示名、邮箱、状态（`active` 必须有邮箱，`rejected` 释放邮箱，改邮箱校验唯一并标记已验证；传入不同 `role` 返回 400），`deleteUserBySuperAdmin` 先归档数据再删除账号并失效未用验证码，两者都禁止操作自己；`reviewUser`、`/api/admin/*`、`/api/mongo/sync` 都只允许 `super_admin`。左侧 `#admin-accounts-nav`、`#data-audit-nav` 仅超级管理员显示。
- 工作区隔离：普通请求在鉴权后 `enterWorkspace(activeUser.id)`（未启用账号时为 `local`）；`mongo-store.js` 的运行时数据访问全部通过 `workspaceCollection(name)`，自动按 `ownerId` 过滤并写入。初始化/迁移发生在无 owner 上下文时返回原始 collection；`claimUnownedData(superAdmin.id)` 把既有数据归到超级管理员，`syncFromFiles` 按当前 owner 同步。新增业务查询不要绕过 `workspaceCollection`，也不要恢复 dashboard/card 的文件回退（Mongo 不可用应 503）。学生 `_id` 用 `ownerId:name`（导入用随机 id）；`cards` 索引 `{ownerId, relPath}`、`students` 索引 `{ownerId, name}`。
- 数据导出/导入在 `lib/data-transfer.js`：`buildExportPackage(ownerId, selection, {sourceAccount, pdfForPaper, pdfForReport})` 生成 ZIP（必导字段、学生/错题 JSON、图片；选择学生默认导出全部关联资料：错题/同类型题、结构化 `papers.json`/`reports.json`/`profile-analyses.json`/`documents.json`/`imported-files.json` 及组卷/报告 PDF；单独选择组卷/报告仍只有 PDF）。导入时还原结构化记录并重映射题卡/学生引用，同名加“（导入）”；学生包内已结构化导入的组卷/报告不再把附带 PDF 重复写入 `imported_files`，旧版包和单独 PDF 仍只读存放；同 `exportId` 重复导入拒绝；`transferExportToAccount` 仅超级管理员用来直接把所选数据复制给目标账号（原账号保留）。导出/导入/直接复制写 `data_audit_log`。注销时 `archiveAndDeleteWorkspace` 把 `students/cards/papers/documents` 等工作区数据保存到 `data_audits`/`data_audit_records` 后再删除，`/api/superadmin/data-audits` 可查看归档；不要把归档数据混回超级管理员工作区。`previewImportPackage` 按学生分组返回 cards/papers/reports/documents/importedFiles/pdfs，导入预览选择学生时应联动选中该学生的全部关联资料。
  - 启用账号时（设置 `CUOTI_PASSWORD` 或 Mongo 有账号），除 `/api/login`、`/api/register`、`/api/auth/password/*`、`/api/auth/config`、`/login`、`/register`、`/reset-password` 外所有 API/页面要求有效会话；token 含用户 id 与 `sessionVersion`，7 天，改密码/重置密码递增版本使旧会话失效；登录/注册/找回密码有按 IP 限流。`/api/admin/*`（审批注册）和 `/api/mongo/sync` 只允许 `super_admin`。
- `start.ps1` / `start-lan.ps1` 会从 `.env` 加载 `CUOTI_*`/`MONGODB_*`（不覆盖已有环境变量），`.env` 已被忽略、不要提交；本地脚本把 401 当作“服务已在运行”。Cookie 由 `CUOTI_SESSION_SECRET` 做 HMAC；未设置时每次启动随机生成，重启后旧登录失效。HTTPS 场景使用 `CUOTI_SECURE_COOKIE=1`。
- **永远不要把 `apiKey` 返回给浏览器**。前端只拿 `hasKey`，密钥继续留在服务端；`testAiConfig` 也只在服务端使用密钥。
- 读文件必须走根目录内路径校验（`resolveInside` / `readAsset`）；只允许题卡图片扩展名。
- 前端拼接 HTML 时对动态文本使用 `esc()`；不要把用户/模型返回内容直接当 HTML 拼进模板。

### 5.3 AI 配置与提示词（重要契约）

- 每账号独立持久化在 `ai-settings-accounts/<ownerId>.json`（`settingsFile()` 用 `currentOwnerId()` 选文件）；旧全局文件由 `bindLegacyAiSettings(superAdmin.id)` 迁移，`CUOTI_AI_*` 环境变量只对超级管理员显示；注销账号会删除其 AI 设置文件。数据导出和审计归档不包含 AI 设置。`resolvePromptSettings()` 是读取提示词的唯一解析入口。
- **六个内置场景 ID 固定**：`intake`（录入分析）、`single_question`（错题分析）、`student_profile`（学生画像）、`report`（生成报告）、`similar_question`（寻找同类型题）、`similar_analysis`（同类型题分析）。新增场景需要同时改 `SCENARIO_IDS`、默认标准/默认场景、前后端列表和帮助文档。
- **六个默认标准只读**：`std_intake`、`std_question`、`std_profile`、`std_report`、`std_similar`、`std_similar_analysis`。默认大纲 ID 是 `default`。后端 `saveAiPromptStandard` / `saveAiPromptTemplate` / `deleteAiPromptTemplate` 都会拒绝修改或删除默认项；前端只能编辑/删除自定义项。
- 每个场景有默认标准选择（`scenarioDefaults`）；自定义标准可以是 `scenario` 或 `all`。删除自定义标准时要清理指向它的 `scenarioDefaults`。
- 自定义大纲新增/编辑/删除走 `/api/settings/ai/templates`；**新增**时前端预填默认大纲内容（名称带“副本”），**编辑**时回填该大纲自身内容。**最终提示词不再提供单独编辑框，也不再提供“保存为大纲”按钮**；修改提示词应操作右侧大纲或点“+ 新增大纲”。
- 默认大纲 `default` 只读且不可删除；界面上隐藏默认大纲的编辑/删除按钮，相关删除/恢复入口仍在代码中但没有 UI 按钮（`/api/settings/ai/outlines/default/delete` 始终拒绝，`/restore` 只做兼容清理），不要通过前端文档或按钮假设它能删改。
- `saveAiPromptSettings` 等旧接口/旧字段中有些属于历史兼容，`resolvePromptSettings` 对内置场景已使用默认提示词，不要再基于旧 `scenarios[id].prompt` 或 `globalStandards` 做新功能。
- `testAiConfig(configId, draft)` 同时支持：
  - 已保存配置：`configId`；`apiKey` 留空可沿用已保存密钥；
  - 未保存草稿（新增配置）：传 `baseUrl`、`model`、`apiKey`；前端“测试连接”必须可用，不能因为还没有 `configId` 就禁用。
  - 校验顺序为：API 地址+模型名 → API Key。上游报错会转换为可读中文提示，并保留状态码或错误代码（见第 7 节模型错误包装）。
- 模型配置由 `saveAiConfig` 管理：新增/更新后会自动成为当前配置；`activateAiConfig` 切换；`deleteAiConfig` 删除后回退。不要破坏用户已有配置。
- 同类型题专用接口：`POST /api/similar/find`（从一道错题调用 `similar_question` 场景，返回可写入的 `items`）、`POST /api/similar/save`（校验/去重/合并 `relatedWrongIds` 后写入题库；可带可选顶层 `student`，没有 `sourcePath`/`relatedWrongIds` 时也可手动直接录入）、`POST /api/similar/analyze`（对同类型题调用 `similar_analysis` 普通题目分析，只返回题目/思路/答案，不总结错因；带 `path` 时分析已有卡，不带 `path` 时可传 `question/image/...` 草稿供录入页填充）。纯解析与规范化在 `lib/similar.js`；Mongo 持久化在 `lib/mongo-store.js` 的 `mongoSaveSimilarItems` / `migrateEmbeddedSimilars`。目前新同类型题功能仅支持 MongoDB，文件模式返回 409。
- 同类型题去重/关联的细节：`dedupeKey` 全局跨学生生效（无唯一索引，仅应用层 `findOne`）；重复保存只合并 `relatedWrongIds`，不覆盖题目/标签等旧内容；非法 `relatedWrongIds` 静默过滤，非法 `sourcePath` 才报错；新题学生/年级按“学生年级 → options.grade → source grade”回退。**已知限制**：`PATCH /api/card` 改同类型题正文时不会重算 `dedupeKey` 和 `meta`，之后相同内容再次保存无法命中旧键。
- 学习报告：`POST/GET /api/reports/saved` 存 `documents` 的 `type:'学习报告'`（`mongoSaveReport/List/Delete`），前端 `reportResultHtml/reportHistoryPageHtml/openReportEditor/saveReportToLibrary/exportReportPdf`；保存/更新要求学生在 `students`、`result` 对象、带 `id` 必须同类型存在，删除只匹配该类型。
- 学生画像：`mongoSaveProfileAnalysis` 要求学生存在，`snapshot` 仅 count/unanalyzed/reviewTotal；PATCH 带 result 替换内容，只带 title 改名；`backfillProfileAnalysisTitles()` 每次启动识别旧默认标题重写，自定义不动。

### 5.4 分析请求链路

```text
前端 AI 弹窗（scenario + standardId + configId + promptOverride + 题目/图片/数据）
  → POST /api/analysis
  → runAnalysis()
  → aiConfig(configId) + promptSettings()
  → buildAnalysisMessages()
       selectedStandardText()：按 standardId 选标准
       composeUserText()：把标准替换进 {{standard}}；没有该占位符时把标准加在最前面
       normalizeImages()：图片最多 8 张；场景可要求必需图片角色
  → fetch(baseUrl + /chat/completions)，超时 120s
  → 解析模型返回的 JSON
```

- `lib/analysis.js` 只支持 OpenAI 兼容 `/chat/completions` 的聊天模型；视觉输入依赖模型本身支持 `image_url`。
- 模型返回必须是 JSON；解析失败会抛错。提示模型只输出 JSON 的规则在 `analysis-prompts.js`。
- `buildIntakePrompt` 用于保存前的录入草稿；`/api/analyze` 使用本地 `lib/intake.js` 的规则/模型草稿逻辑。
- `POST /api/analysis` 的后端请求参数只有 `promptOverride`（完整提示词文本）、`standardId`、`configId` 等，**没有 `templateId`**；前端的“选中大纲/模板”会先合成完整文本，再以 `promptOverride` 发送。`promptOverride` 不保存到配置。无效或不属于该场景的 `standardId` 会静默回退到默认/首个可用标准，而不是报错。
- `POST /api/analysis` 当前没有把 `source` / `topicsText` 传进 `buildAnalysisMessages()`，所以通用场景里的 `{{source}}` 会变为空、`{{topics}}` 会变为“（未提供）”；`/api/analyze` 会计算专题，`/api/similar/find` 会传 `source`。不要在文档里保证所有占位符在每个接口都有值。
- `POST /api/analysis` 直接返回 `runAnalysis()` 的扁平对象（见 5.1）；`POST /api/analyze` 在 AI 失败且题面有文字时会返回 `mode:'local'` 的本地规则草稿并带 `aiError`，模型结果没有可用 JSON 时前端仍会保留错误提示。
- 占位符清单（前后端各有一份，改一处要同步）：
  `standard`、`student`、`grade`、`question`、`answer`、`correctAnswer`、`note`、`point`、`cause`、`source`、`count`、`start`、`end`、`topics`、`data`、`images`。
  后端 `buildValues()` 填真实值；前端**最终提示词预览**只替换 `{{standard}}`，其余占位符保留原样，用于看结构。

### 5.5 文件与 Mongo 双路径

`server.js` 许多写接口会 `mongoEnabled() ? mongoXxx() : fileXxx()`。新增/修改写操作时：

1. 先确认当前模式；不要只实现一边就当作完成；
2. 如果功能只能 Mongo 支持，像 `PATCH /api/student` 一样返回明确 409 和说明；
3. 读取路径注意 `dashboardRoot()` 的 root 前置条件、Mongo dashboard 是实时聚合以及文件回退的差异；
4. 改完后检查 `/api/mongo/status`、刷新后的 dashboard 和对应详情。

## 6. 前端开发规则

### 6.1 运行方式

- **新版 Vue 3 + TS**：源码在 `web/`，构建产物在 `public/app/`，访问 `/app/`（hash 路由 `#/overview`、`#/students`、`#/bank`、`#/tasks`、`#/settings`）。开发用 `npm run dev:web`（Vite 5174，代理 `/api` 到 `CUOTI_DEV_PROXY`，默认已改为 Java 后端 `http://127.0.0.1:8080`；如临时连 Node 后端，设 `CUOTI_DEV_PROXY=http://127.0.0.1:8787`）；改完源码运行 `npm run build:web` 并提交 `public/app/`。共用纯函数从 `public/core/*.js` import，颜色/组件沿用 `public/styles.css` 的 `cuoti-*` 类和 canonical token，补充样式在 `web/src/styles/app.css`。未迁移页面继续使用旧版。
- **旧版**：`public/app.js` 现为 **ES Module**（`<script type="module">`），顶部 import `public/core/text.js|tags.js|bank.js` 并定义 `state`、`esc`、`fmt` 等；没有组件框架。`node --check public/app.js` 可检查语法；必须经服务访问 `/`，不能按经典脚本直接打开。
- `render()` 按 `state.view` 把整个 `#content.innerHTML` 重绘成模板字符串。
- 弹窗、卡片查看、AI 分析弹窗在 `#modal-root` 中单独渲染（如 `renderAiRunModal()`、`openAiStandardModal()`、`openCard()`）；不要直接把弹窗塞到 `#content`。确认框由 `#confirm-root` 控制，图片灯箱由 `#lightbox-root` 控制，均独立于 `modalRoot`。
- 事件使用委托：
  - `content.addEventListener('click' / 'input' / 'change', ...)`；
  - `modalRoot.addEventListener('click' / 'submit' / 'input' / 'change', ...)`；
  - 顶栏刷新、主题、帮助按钮有独立监听。
  - 模板里用 `data-...` 属性做钩子，通过 `event.target.closest('[data-xxx]')` / `matches(...)` 判断，不要写内联 `onclick`。
- 状态更新 + `render()` 会丢失 DOM 焦点；文本输入通常只更新 `state`，不要在每次 `input` 后全量 `render()`。搜索框若必须重绘，要像现有代码一样恢复焦点和光标位置。
- 事件委托很容易放错容器：`content` 里的输入框不会触发 `modalRoot` 上的监听，反之亦然。新增控件时先确认它渲染在哪个 root 下，再决定监听器。
- 不是所有内容区控件都走委托：`render()` 里还给 `#page-search`、`[data-student-filter]`、`[data-error-filter]`、`[data-error-tag]`、`[data-bank-*]` 等直接绑定事件；部分局部刷新（例如 `refreshStudentSearchResults()`）只重绘工具栏附加区、列表和详情，不重新执行 `render()`。新增控件时先确认它是否会被局部重建，必要时改为委托或在重建后重新绑定。
- 还有一些运行期字段（如 `reviewEdit`、`currentCard`、`helpActive`、`reviewPending`）在初始 `state` 字面量里没有显式声明，而是首次使用时出现；不要依赖它们已初始化，新增字段请尽量初始化并补充到本节。

### 6.2 页面与关键状态

| `state.view` | 页面 | 主渲染/加载函数 |
|---|---|---|
| `overview` | 总览 | `overviewHtml()`；`loadDashboard()` |
| `students` | 学生 | `studentsHtml()` / `studentLayoutHtml()`；`studentGroupFilters()`、`visibleStudents()`、`openNewStudentModal()`、`createIntakeStudent()` |
| `recent` | 题库 | `errorsPageHtml()` / `renderErrorsResults()`；`bankCards()`、`bankSearchText()` |
| `intake` | 错题录入 / 同类型题录入 | `intakePageHtml()`；`setIntakeKind()`、`saveIntake()` |
| `compose` | 开始组卷 | `composePageHtml()` / `generatePaper()`；`loadHistoryPaper()` |
| `composeHistory` | 组卷历史 | `composeHistoryPageHtml()`；`loadPaperHistory()` |
| `report` | 生成报告 | `reportPageHtml()`；`runReportAi()`、`reportResultHtml()`、`captureReportGeneratorState()` / `restoreReportGeneratorState()` |
| `reportHistory` | 报告历史 | `reportHistoryPageHtml()`；`loadSavedReports()`、`loadSavedReport()` |
| `settings` | AI 设置 | `aiSettingsPageHtml()`；`loadAiSettings()`、`saveAiSettings()` |
| `help` | 帮助 | `helpHtml()`；`loadHelp()` |
| `account` | 账号与个人资料 | `accountPageHtml()`；`loadAccount()`、`openAccountView()`（不再渲染注册审批） |
| `adminAccounts` | 账号管理（仅超级管理员） | `adminAccountsPageHtml()`；`loadSuperUsers()`、`openSuperUserEdit()`、`saveSuperUserEdit()`、`deleteSuperUser()` |
| `dataExport` | 数据导出 / 导入（普通教师；超级管理员端已隐藏） | `dataExportPageHtml()`；`loadExportCatalog()`、`startExportPackage()`、`handleExportImportFile()` |
| `dataAudit` | 数据审计（仅超级管理员） | `dataAuditPageHtml()` 新实现；账号列表 `auditAccountsPageHtml()` / `loadAuditList()`，账号详情 `auditAccountDetailHtml()` / `loadAuditSection()`，归档详情 `auditArchiveDetailHtml()`，全局日志 `auditGlobalEventsPageHtml()` / `loadAuditGlobalLogs()`，逐条详情 `auditItemPageHtml()` / `openAuditItem()` |

- 侧栏“组卷”下是“开始组卷 / 组卷历史”，“报告”下是“生成报告 / 报告历史”；`render()` 维护 `data-active` 和组高亮。历史页不重复显示大标题；查看报告/试卷是 `modalRoot` 弹窗，不切换主视图，可在背景保留历史页。
- `#personal-nav` 指向 `account`，顶栏 `#account-button` 隐藏；待审批行的 `data-super-user-review` 复用 `reviewAccount()` 并刷新 `superUsers`；`dataExport` 仅超管显示 `data-transfer-target/start`。
- 页面加载：`loadDashboard()` → `GET /api/dashboard` → `state.data`。
- AI 分析弹窗状态在 `state.aiRun`；标准/大纲的查看、编辑、删除、新增、预览开关都在这里；顶部模型配置下拉用 `data-ai-run-config-toggle/option`（自定义菜单）。
- 刷新按钮（`#refresh`）不整页 reload，而是按视图重拉数据（AI 设置、录入+taxonomy、帮助、报告、组卷历史、学生 AI 页签、账号资料）；显示“刷新中…”，结束后短暂显示“已刷新”（**当前 500ms**）或“刷新失败”。新增缓存数据要把重载挂到这里。
- 搜索：学生页 `searchMatches()` 搜学生姓名/年级/分组 + 错题的年级/分组/日期/专题/知识点/错因/来源/难度/状态/标签（不搜题干/答案/解析）；搜索模式隐藏年级/分组筛选。题库 `bankSearchText()` 搜学生/专题/知识点/错因/来源/日期/状态/标签/类型 + 同类型题的题目/答案/解析；错题摘要没有题干字段，不按分组/年级文字搜索。
- 报告生成：`reportPageHtml()` 以 `${student.name}|${state.reportRange}` 作为 `reportKey`；学生或时间范围改变会重置 `reportSelected` 为当前范围全部错题并清空 `reportResult`；至少 1 道才能点生成。报告只使用所选学生在时间范围内的**错题**（不含同类型题）。生成后直接写入 `reportResult` 并内联显示；编辑/保存/导出在报告底部 `reportResultToolbarHtml()`。
- 题库（原“错题”）：视图 id 仍是 `recent`，UI 标题/侧栏叫“题库”；`bankCards()` 合并错题与 `state.data.similarQuestions`，有“类型”列和 `data-bank-type` 筛选；同类型题可用性看 `Array.isArray(state.data.similarQuestions)`。题卡支持 AI 找同类型题/关联错题。
- 录入（`state.intakeKind` 为 `wrong | similar`）：左侧“录入”二级导航切换，`data-intake-kind` 高亮；类型只显示在顶栏标题，内容区无 `.cuoti-intake-head`。同类型题学生/`relatedWrongIds` 可为空，直接走 `/api/similar/save`，图片 role=`question/solution`；“分析并填入”走 `similar_analysis`，错题走录入分析。
- 顶栏 `#page-search-slot` 始终隐藏；学生/题库检索框由 `pageSearchFieldHtml()` 放在各页工具栏。学生搜索用 `refreshStudentSearchResults()` 局部更新 `#student-index-toolbar-extra`、`#student-index-body`、`#student-detail`，不能替换输入框；`#card-nav-search` 是弹窗内导航搜索。
- 键盘：全局 `keydown` 的 ←/→ 只在题卡查看器弹窗打开（`.cuoti-card-modal`）且焦点不在 input/textarea/select/contenteditable 时调用 `navigateCard()`；Esc 从最上层开始关闭（确认框、灯箱、AI/报告/试卷/编辑弹窗、题卡）。不要让方向键在编辑表单里切走题卡。

### 6.2.1 帮助中心与文档约定

- 内建帮助唯一来源是 `lib/docs/HELP.md`，经 `GET /api/help` 返回 `docs`（`lib/data.js` 的 `helpDocs()`）。如果配置的错题库根目录存在 `_系统/标准/难度标定.md`、`错因分类.md`、`使用手册.md`，会追加为额外文档；此时目录会显示文档分组标题。
- `splitHelpDoc()` **只认行首 `## 标题`** 为目录项/搜索结果；`###` 只是当前 `##` 章节里的子标题，不能作为独立搜索结果定位。小节 id 按顺序生成 `help-<docId>-<N>`，不要写 `#help-...` 链接；标题用纯文本（不要放反引号、加粗、链接）。
- `markdown()` 支持标题、代码块、引用、列表、分隔线、强调、图片；**不支持表格、嵌套列表，也不把 Markdown 链接渲染成可点击链接**。帮助里不要写 `[..](#..)` 交叉引用，用纯文字（如“见「模型配置」小节”）。
- 帮助搜索只索引 `##` 标题 + 去 Markdown 的正文纯文本 + 代码块；`HELP_SEARCH_RELATIONS` 做同义词扩展（新增主题时同步维护）。结果显示摘要并高亮摘要中的命中词；点击后清空搜索并跳到对应 `##` 顶部，**正文不再次高亮**。帮助搜索输入有 composition 保护，其他搜索框没有。
- 修改 HELP.md 无需改 `sw.js`（`/api/help` 不缓存）；帮助页由 `showHelp()` 切到 `state.view='help'`，刷新按钮会重载。新标题要含老师会搜索的词，且记住 `###` 不是独立搜索结果。

### 6.3 样式

- 颜色、排版、间距、组件与状态的标准见 [DESIGN-SYSTEM.md](./DESIGN-SYSTEM.md)；`public/styles.css` 顶部是唯一的 canonical theme token 区块（`--cuoti-bg` 等），不要在后面再追加第二套主题变量。状态色用 `--cuoti-success/-warning/-danger/-soft` 等语义 token，不要新增硬编码状态色。
- 目标主题是暖纸浅色 + 深色两套固定色，不要跟随外部/DSH 主题；变量定义在 `styles.css` 顶部的 `:root` 和 `html[data-theme="light"]`。
- `styles.css` 已经很大，且**靠文件末尾的后置规则覆盖前面的规则**。新增 UI 修改时优先追加 CSS（或用已有类），不要大范围重排/删除旧样式；同名选择器可能存在多条，改完用浏览器实测 computed style。
- 常用类：`.cuoti-btn`、`.cuoti-primary`、`.cuoti-ai-*`、`.cuoti-ai-standard-editor`、`.cuoti-ai-outline-editor`、`.cuoti-ai-final-preview`、`.cuoti-ai-select-*`。默认控件外观（`select` 箭头、搜索框图标、滚动条）是全局后置样式，紧凑控件有单独覆盖（例如 `.cuoti-page-size select`）。
- 避免破坏：
  - 放大后的可读性字号；
  - 浅色/深色对比度；
  - 手机/窄屏布局；
  - 原生 `<select>` 的弹层是系统 UI，不能靠 CSS 美化成卡片；需要卡片式选项时参照模型配置下拉的自定义实现。

### 6.4 前端缓存

- 服务端静态文件是 `cache-control: no-store`，但 `public/sw.js` 在 `location.protocol === 'http:'` 时注册（HTTPS 部署不注册、没有离线壳）；它使用 network-first，在线时取网络并更新缓存，离线时回退到 `CACHE` 中的壳资源，安装时预缓存 `SHELL` 列表。
- 每次改 `public/` 下的应用壳资源，**把 `sw.js` 的 `CACHE` 常量版本递增**（`cuoti-shell-vN` → `vN+1`），让已安装的 Service Worker 安装新的预缓存并清理旧缓存；不递增不会让在线页面长期停在旧版本（network-first），但会影响离线回退快照。
- 修改后建议按 `Ctrl+F5`/硬刷新验证。分享给用户的最后一步写明刷新方式。

### 6.5 已知限制与安全注意（改动前先核对）

- 学生分组/班级只能创建时填写，页面无编辑入口；`PATCH /api/student` 只改 `grade`。`/api/mongo/sync` 与空库自动导入按文件覆盖重建错题/学生，可能删掉 Mongo 独有数据；先备份，不对真实数据跑 `force`。`mongoEnabled()` 只表示已配置，连接状态看 `/api/mongo/status` 的 `ready`；Mongo 模式仍依赖 `config.json` root，并有文件回退。
- 以下历史行为未修：报告历史自动保存失败时 `reportError` 不展示；绕过遮罩切视图会残留 viewer 状态；只改卷名不会解除组卷 `savedPath`；同类型题 `PATCH` 不重算 `dedupeKey`/`meta`；自定义场景/恢复默认等若干事件处理无 UI 入口（死路径）。

## 7. 当前必须保持的交互约定（不要无意回退）

这些是最近明确确认过的产品行为，改相关区域时请保留：

1. AI 弹窗与 AI 设置页一样支持分析标准/提示词大纲的查看、搜索、新增、编辑、删除；默认项只读，编辑区格式一致，不新增一套编辑器样式。
2. 最终提示词**预览**保留，**默认收起**；展开显示分析标准与所选大纲合并后的内容（其余占位符保留）。
3. 最终提示词不再可单独编辑，也没有“保存为大纲”；创建/修改提示词使用大纲池的编辑或“+ 新增大纲”。
4. 模型配置下拉是卡片式自定义菜单（不是原生 `<option>` 列表）。
5. 新增配置时“测试连接”必须能直接测当前未保存的草稿；缺少字段要给出明确错误，不能静默无反应。
6. 顶栏“刷新”刷新当前视图的数据；“已刷新”提示持续 0.5 秒。
7. AI 设置页与弹窗的说明文案、按钮文案和空状态尽量一致；中文界面不要混入开发调试文案。
8. 帮助中心：搜索框固定在页面顶部（页面内不再显示“帮助中心”大标题）；左侧目录随右侧正文滚动实时高亮（scrollspy），目录自身保持当前项可见；搜索必须支持中文输入法（composition 期间不能整页重绘）、相关词/多关键词和相关度排序。搜索结果显示摘要并高亮摘要中的命中词，点击结果清空搜索并跳到对应 `##` 章节顶部，**正文不再次高亮**；`###` 不是独立搜索结果/目录项。解析和 Markdown 约束见 6.2.1。
9. 侧栏“题库”同时管理错题与同类型题；同类型题可以不指定学生，并支持与错题多对多关联。`AI 找同类型题` 必须先预览再写入；AI 返回的题目/解答图片必须保存并在题卡中分组显示。
10. 录入页支持直接录入同类型题：不选学生、不关联错题也可以保存；同类型题不显示/不提交错因和“我的答案”，第二张上传图作为解答图片；同类型题录入分析使用普通题目分析场景。
11. 题库表格的“状态”列只有 **待分析 / 已分析**，并且和复习次数共用 `state.reviewEdit` 防误改开关：默认显示只读 pill，点面板右上角、“点一行看题卡”左侧的“开启改动”后才显示 `<select data-card-status>`。改状态走 `PATCH /api/card`，成功后本地更新卡片状态并同步错题的 `unanalyzed` 统计，避免重新打开题卡再编辑。文件模式不渲染该选择器；旧 `拓展` 状态由 `normalizeLegacyCardStatuses()` 归并为 `已分析`。
12. 页面名称已经显示在顶栏 `view-title`（如“生成报告”“AI 设置”），内容区不要再重复同样的 `<h1>` 或英文 kicker；内容区只保留用途说明和操作区。
13. 学习报告：右侧报告用“总览 / 关键指标 / 主要发现 / 建议与下一步 / 不确定的点”卡片布局，指标卡不能再用窄列挤压长文本；报告内容（含指标、发现及证据）必须可通过“编辑报告”修改；报告要能保存（MongoDB），并在左侧“报告 → 报告历史”里重新打开，且能导出 PDF。已保存报告在编辑弹窗点“应用修改”后由 `saveReportEditForm()` 调用 `saveReportToLibrary('修改已保存')` 自动更新，工具栏不再长期显示“更新到报告库”；新报告或保存失败时按需显示“保存报告 / 保存修改”。保存报告仅 Mongo 支持，编辑和 PDF 导出不受影响。已保存报告的查看弹窗是只读的（`savedReportId` 存在时不渲染 `reportResultToolbarHtml`）；报告历史行提供查看/修改/导出 PDF/删除，导出走 `loadSavedReport(id, { export: true })` 后调用 `exportReportPdf()`。生成结果直接内联显示，不再打开查看弹窗；`reportViewerModalHtml()` 里未保存分支的工具栏只是历史兼容，无正常入口。
14. 题库支持年级筛选 chips，以及类型 `bankType`、状态 `bankStatus`、专题 `bankTopic`、知识点 `bankPoint`、错因 `bankCause`、标签 `errorTag` 筛选；所有条件与搜索取交集并重置分页。筛选项来自 `bankCards()` 的当前字段（未分类/未填写也作为选项），状态仅“待分析 / 已分析”；已选值失效时 `normalizeBankFilters()` 自动归回 `all`。
15. 标签长度：每个标签最多 **7 个字（按 Unicode 码点，`Array.from` 截断）**，去重、最多 20 项。后端统一走 `lib/tags.js` 的 `normalizeTags()`（`mongoSaveCard`、`mongoUpdateCard`、`normalizeSimilarItem`、文件模式 `saveIntakeCard`），前端用 `normalizeTagList()`；录入和题卡编辑的标签输入框要提示“每个最多 7 个字”。题库表格仅在 `options.showType` 时显示“标签”列（chips），总览的最近错题表不加该列。
16. 题库日期排序：`state.bankSort` 只有 `desc`（默认）/ `asc`，`bankCards()` 按 `date` 应用方向并保留学生、专题的稳定次级排序。题库表头“日期”右侧的 `<button data-bank-sort>` ↑/↓ 切换排序并重置 `errorPage`；总览最近错题表不显示排序按钮。
17. 二级导航：侧栏“录入”组只包含“错题 / 同类型题”两个子项（`data-intake-kind` 区分），点击子项时 `setIntakeKind()` 更新 `state.intakeKind` 并切换高亮；页内不再放切换按钮。“组卷”组只包含“开始组卷 / 组卷历史”两个子项，“报告”组只包含“生成报告 / 报告历史”两个子项；“导入导出”组包含“学生 / 题目 / 组卷 / 报告”四个子项（超级管理员端不显示报告和导入导出）（学生画像分析直接并入“学生”页内，不是单独导航或页签）。上述四组以及账号管理、数据审计分组共用同一套侧栏二级导航样式与交互，分组标题是 `<button data-nav-toggle>`（`aria-expanded` / `aria-controls`），点击切换 `state.navCollapsed[group]`，子菜单 `[data-nav-sub]` 用 `hidden` 收起，展开状态只保存在当前页面内存中，**每次打开/刷新页面时所有分组都默认全部收起**（`state.navCollapsed` 初始全部为 `true`），不写入 `localStorage`；本次会话内点击分组标题可展开，再点一次收起；**同一时间只展开一个分组**，点击某个子项后只保留所属分组展开，切换到不分组的一级页面时自动全部收起。`render()` 同时设置 `.cuoti-nav-group` 的 `data-active` 和 `data-collapsed`，折叠时保留当前子项的激活判断与组高亮。组卷开始页不再有“历史”按钮和行内历史面板；报告生成页不再内嵌报告列表。历史页的查看都是独立弹窗，不切换主视图：组卷历史每行只有“查看 / 删除”，`viewHistoryPaper()` 设置 `state.paperViewer` 并调用 `refreshPaperViewerModal()`（`.cuoti-paper-viewer-modal`）；弹窗里的“编辑试卷”调用 `loadHistoryPaper()` 回到 `compose`，也可导出或删除。报告历史点一份由 `loadSavedReport(id)` 在 `reportHistory` 上打开只读 `.cuoti-report-viewer-modal`（`state.reportViewerOpen = true`，复用 `state.reportResult`；`savedReportId` 存在时不渲染 `reportResultToolbarHtml`），不显示生成器选择面板；报告历史行提供“查看 / 修改 / 导出 PDF / 删除”（`data-report-load` / `data-report-edit-saved` / `data-report-export-saved` / `data-report-delete`），修改走 `loadSavedReport(id, { edit: true })`，导出走 `loadSavedReport(id, { export: true })` 后调用 `exportReportPdf()`。查看弹窗支持右上角 ×、点击遮罩、Esc 关闭。删除都必须先弹出页面内确认框（`openConfirmDialog`），禁止使用 `window.confirm`；`deleteSavedPaper()` 走 `DELETE /api/paper?path=...`，`deleteSavedReport()` 走 `DELETE /api/reports/saved?id=...`，成功后更新本地列表、关闭对应弹窗。已删除“更新到报告库”“载入编辑”等旧按钮文案。
18. 学生页不显示底部汇总（原 `.cuoti-page-summary`：“N 位学生 · N 道错题 · N 道待分析 · 累计复习 N 次”）；`studentsHtml()` 只渲染学生列表和详情布局。学生列表顶部 `studentIndexHtml()` 的 `.cuoti-student-index-top` 里，搜索框右侧有 `[data-new-student]` “+ 新学生”按钮（沿用 `openNewStudentModal()` / `createIntakeStudent()`）；创建成功且当前在 `students` 视图时，会清空 `query` / `studentFilter` / `studentGroupFilter`、切回 `records` 页签、计算新学生所在 `studentPage` 并把 `selectedStudent` 设为该学生；搜索模式下该按钮也必须保留。学生分组筛选：`state.studentGroupFilter` 为 `'all' | 分组名 | '__none__'`，`studentGroupFilters()` 用学生实际分组生成带计数的选项；`studentIndexToolbarExtraHtml()` 在存在命名分组时渲染 `[data-student-group-filter]` 下拉（没有命名分组则隐藏），`visibleStudents()` 同时应用年级和分组条件、可叠加，值失效时自动回到 `'all'`；`content` 的 change 委托处理分组变更并重置 `studentPage` / `studentRecordPage`；搜索模式仍只显示全部搜索结果（沿用年级筛选的现有行为），搜索框 placeholder 明确提示支持分组搜索。
19. 宽屏布局：`intake`、AI 设置、报告生成、组卷历史和报告历史的最大宽度已放宽到 **1480px**；查看报告/查看试卷弹窗宽 **1180px**（小屏为视口减 32px），弹窗内部滚动；查看报告里的报告纸张铺满弹窗宽度，试卷纸张最大 1000px 居中。生成报告页在 `min-width: 1000px` 时左右两栏为 `430px minmax(0, 1fr)`，右栏报告卡 `max-height: calc(100vh - 196px)` 内部滚动；≤999px 取消右栏内部滚动，900px 以下仍为单栏。所有放在 `.cuoti-backdrop` 里的弹窗必须垂直居中并和上下留出间距：桌面 `.cuoti-backdrop { align-items: center; padding: 36px 18px; }`、`.cuoti-backdrop > .cuoti-modal { max-height: calc(100vh - 72px); }`；≤900px 时上下 16px、`max-height: calc(100vh - 32px)`，并让 `.cuoti-card-shell` 同步缩到 `calc(100vh - 32px)`，避免卡片查看器被裁切。
20. 非题卡文档与组卷顺序：`lib/cards.js` 的 `isNonQuestionMarkdown()` 识别 `周报_*.md` / `重组卷_*.md`；`lib/data.js` 的 `readStudentCards()` 跳过它们。Mongo 的 `initMongo()` / `syncFromFiles()` 会执行 `quarantineNonQuestionCards()`，把历史上误导入 `cards` 的这些文档保存到 `documents`（`type: '学情周报' | '组卷快照'`，`content` 保留正文）后从 `cards` 删除；`buildMongoDashboard()` 也排除它们。`generatePaper()` 必须用 `selectedComposeItems(null)` 保留右侧“已选题目”的顺序，不能再从 `composeAll(null).filter(...)` 重建顺序。
21. 历史检索与学生/题库检索布局：组卷历史、报告历史的检索筛选状态分别在 `state.paperHistoryQuery/DateFrom/DateTo` 与 `state.reportHistoryQuery/DateFrom/DateTo`；`historyFiltersHtml()` 输出 `[data-history-query]`、`[data-history-date="paper|report:from|to"]`、`[data-history-clear]`，检索字段要包含名称及关联内容（试卷：名称/学生/专题/知识点/学科题目元数据；报告：名称/学生/周期/摘要/指标/发现/建议），生成日期按本地日期比较（试卷 `date`/`createdAt`，报告 `createdAt`）。输入通过 `renderHistoryResults()` 局部刷新列表与计数，避免输入框失焦；清空筛选走内容区事件。学生页检索框在左侧列表顶部的 `.cuoti-student-list-search`，下方紧接 `.cuoti-student-grade-grid` 两列年级按钮；`studentIndexHtml()` 只负责 index 部分，`studentLayoutData()` 计算结果，`refreshStudentSearchResults()` 局部更新结果区以保持输入框和输入法焦点。**`#student-index-body` 必须保持 `flex:1; min-height:0; display:flex; flex-direction:column; overflow:hidden`，其内 `.cuoti-student-index-list` 保持 `flex:1; min-height:0; overflow:auto`；否则学生列表会被外层裁切且无法滚动。** 学生搜索结果详情加 `.cuoti-search-detail`（底部 20px 留白；结果多时列表内部滚动），分页行底部留白 12px。题库页 `.cuoti-bank-toolbar-main` 第一行依次是 `.cuoti-bank-search` 检索框、年级 chips、靠右的 `.cuoti-error-count`；`.cuoti-error-tools` 第二行用六列等宽 grid 排列 `类型/状态/专题/知识点/错因/标签` 下拉（≤1100px 三列，≤700px 两列），工具栏使用透明背景、无边框内边距，不要再加外层卡片或整行大搜索框；下拉 label 如需 inline 排列必须 `white-space: nowrap`，避免 select 挤窄 label 导致中文逐字换行。
22. 模型错误统一用 `lib/model-errors.js` 的 formatter（HTTP/网络/格式/空响应/无效 JSON），保留状态码/错误码、中文原因与下一步，未知详情脱敏 `sk-`/`Bearer`；不要直接抛原始 provider JSON。
23. 学生画像分析历史：每次 `runStudentProfileAi()` 收到模型结果后先保留到 `state.studentAiResults`，再调用 `saveStudentProfileAnalysis()` POST 到 `/api/students/profile-analyses`；后端 `mongoSaveProfileAnalysis()` 在 `documents` 集合插入 `type: "学生画像分析"`、`kind: "student_profile_analysis"` 的新文档（**每次新增，不能覆盖旧记录**），字段含 `student/grade/title/titleCustomized/summary/confidence/model/snapshot/result/createdAt/updatedAt`；`title` 默认由后端 `defaultProfileAnalysisTitle()` / 前端 `studentProfileDefaultTitle()` 生成“日期 · 置信度{高/中/低} · 学生姓名”（日期按 Asia/Shanghai），`backfillProfileAnalysisTitles()` **每次启动**运行，把摘要式和旧版“日期 · 低 · 姓名”自动标题迁移成当前默认格式，不改 `titleCustomized: true` 的自定义名称。`GET ?student=` 按 `createdAt` 倒序返回全部历史，`PATCH` 可改 `result` 或只传 `title` 重命名（`mongoUpdateProfileAnalysis()`：改内容时若未自定义名称会按新置信度重算默认标题，自定义名称保留），`DELETE ?id=` 仅删除该类型文档；文件模式返回 409。前端状态为 `state.studentProfileHistory[name] = {loading, loaded, error, items}`、`studentProfileSelected[name]`（记录 `_id` 或特殊值 `__unsaved__`）、`studentProfileSaveError[name]`、`studentProfileDeletePending`、`studentProfileSearch`、`studentProfileSort`（对象 `{time, confidence, order}`；`time` 默认 `desc`、`order` 默认 `['time']`；两项各支持 `'' / 'desc' / 'asc'` 三态，新启用加入 `order`，关闭后移除）；`studentProfileHistoryFilteredItems()` 按 `order` 多键排序，先启用者优先，置信度分值 high=3 / medium=2 / low=1，`studentProfileSortNote()` 显示同时启用时的主次顺序。学生详情三个页签 `state.studentTab` 为 `records / profile / ai`：`studentAnalysisHtml()` 只渲染规则统计（错因、专题、难度、复习、趋势、画像建议自动规则）；`studentAiAnalysisHtml()` 只渲染“AI 分析”按钮和“历史 AI 分析”列表（不显示最近摘要卡、不放说明文案），完整内容只在查看弹窗中显示。`studentProfileHistoryHtml()` 支持按名称/摘要/分析内容搜索、时间/置信度排序和删除；重命名只放在查看弹窗的编辑状态里，`renderStudentProfileViewerModal()` 的编辑表单有 `[name="profileTitle"]`，`saveStudentProfileViewerEdit()` 只在名称变化时发送 `title`，未改名称的自动命名记录仍可随置信度变化更新默认名称。列表搜索和排序通过 `refreshStudentProfileHistoryResults()` 局部刷新以保持输入焦点；点击 `[data-student-profile-select]` 打开查看弹窗、`[data-student-profile-delete]` 确认后删除、`[data-student-profile-retry]` 强制重读；`isStudentProfileActive()` 和刷新按钮只在 AI 页签加载画像历史。保存失败仍要显示本次内存结果并提示未保存（`[data-profile-viewer-preview]` 查看），不能把模型结果丢掉。
24. 统一确认弹窗：**前端禁止使用浏览器原生的 `window.confirm` / `window.alert` / `window.prompt`**。页面已有独立于 `modalRoot` 的 `#confirm-root`，通过 `openConfirmDialog({title, message, confirmLabel, onConfirm})`、`openNoticeDialog({title, message})`、`closeConfirmDialog()`、`confirmDialogYes()` 控制，状态在 `state.confirmDialog`；确认层 z-index 1200，可叠在报告/试卷查看弹窗之上而不破坏底层弹窗。删除函数本身（`deleteSavedPaper`、`deleteSavedReport`、`deleteStudentProfileAnalysis` 等）只执行操作，不再弹确认；列表/弹窗里的删除按钮先调用对应的 `requestDeleteSavedPaper` / `requestDeleteSavedReport` / `requestDeleteStudentProfileAnalysis` 等包装函数打开确认框，确认后再 await 删除。取消、Esc、点遮罩可关闭且不执行操作；确认处理中按钮禁用并显示“处理中…”，完成后关闭并把焦点还给原触发按钮。AI 设置自身的删除/重置弹窗（`openAiDeleteModal`）已经是页面内 UI，可继续使用；新增任何删除或错误提示都不允许原生弹窗。
25. AI 结果先预览再编辑：除生成报告外的 AI 场景返回后要先进入页内模态框查看，确认前不能覆盖题卡或录入表单。`intake` / `similar_analysis`（录入草稿）用 `state.intakeAiPreview` + `openIntakeAiPreview()` / `renderIntakeAiPreviewModal()` / `saveIntakeAiPreviewEdit()` / `applyIntakeAiPreview()`，默认只查看，点 `[data-intake-ai-edit]` 进入编辑，`[data-intake-ai-apply]` 才写回录入；`single_question` 的 `state.cardAiCompare.editing` 初始 false（`renderCardAiCompare()` 先显示 AI 结果，`[data-ai-compare-edit]` 才显示原有对比编辑表单）；`similar_question` 的 `state.similarPreview.editing` 与 `selected` 控制预览/编辑与勾选（编辑字段用 `data-similar-edit-field`）；`similar_analysis` 的 `state.similarAnalysisPreview.editing` 控制预览/编辑（字段 `data-similar-analysis-field`）；`runReportAi()` 完成后只写入 `state.reportResult`，**不打开查看弹窗**（`state.reportViewerOpen = false`），由 `submitAiRun()` 关闭配置弹窗后 `render()` 直接把报告显示在生成报告页右侧；编辑/保存/导出按钮在报告内容下方的 `reportResultToolbarHtml()` 页脚，不再放在头部，也不显示“报告已保存”横幅；`runStudentProfileAi()` 保存成功后打开 `state.studentProfileViewer` 的“学生画像分析”弹窗（`openStudentProfileViewer` / `renderStudentProfileViewerModal` / `saveStudentProfileViewerEdit` / `closeStudentProfileViewer`），带“编辑”按钮，可修改摘要、置信度、证据和各项列表并 PATCH 回历史记录。画像历史列表点击 `selectStudentProfileAnalysis()` 也打开该弹窗；AI 分析页签不显示内联完整 AI 结果（只有历史列表，历史行按钮和摘要、`[data-profile-viewer-preview]` 的未保存结果才可打开弹窗），保存编辑走 `PATCH /api/students/profile-analyses`（`mongoUpdateProfileAnalysis()`）。各场景的 `submitAiRun()` 关闭配置弹窗前判断是否已有结果弹窗，不能在结果打开后又把 modalRoot 清空。
26. 报告生成与报告历史状态隔离：`state.reportGenerator` 保存生成页的 `{student, range, key, selected, result, message, error}` 深拷贝快照，`state.renderedView` 记录上次渲染的视图。`render()` 开头在 `state.renderedView === 'report' && state.view !== 'report'` 时调用 `captureReportGeneratorState()`，在 `state.renderedView !== 'report' && state.view === 'report'` 时调用 `restoreReportGeneratorState()`；切到报告历史、设置、帮助等任何视图再回来都保留生成页状态。报告历史里的 `loadSavedReport()` / 编辑 / 导出仍暂时使用 `state.reportResult` 等状态，但离开/进入报告生成时必须由上述快照恢复，不能把历史报告带进生成页；首次从未进入生成页时使用默认 `state.reportGenerator`。新增加直接修改 `state.reportStudent/reportRange/reportResult` 的导航路径时，也要保证经过 `render()`（或手动 capture/restore）维持隔离。

28. 数据审计（超级管理员）：`state.dataAuditTab` 仍为 `accounts/archives/events`；新前端使用 `state.auditList/auditListFilter`、`auditGlobalLogs/auditGlobalFilter`、`auditArchiveFilter`、`auditSection/auditSectionData/auditSectionFilters/auditSectionLoading`、`auditItem/auditItemLoading`。账号详情按 `overview/students/cards/papers/documents/importedFiles/ai/logs` 分区，筛选/搜索/分页由服务端 `lib/data-audit.js` 的 `queryAccountAuditSection()` 处理；点击行 `data-audit-item-open` 通过 `GET /api/superadmin/audit/account-item` 查看完整原始字段（去掉 ownerId）。归档详情对应 `queryArchiveAuditSection()` / `getArchiveAuditItem()`，归档区没有导入 PDF 和 AI。AI 分类只显示配置元信息和提示词/标准/大纲，`getAccountAiAuditSummary()` 不返回 apiKey；页面文案和测试不得要求明文密钥。账号操作日志合并 `account_audit` 与 `data_audit_log`；密码登录成功新增 `login_success` 记录，旧的 `GET /api/superadmin/data-audits`（含旧 `preview`）与 `legacyDataAuditPageHtml` 保留用于兼容，不要删除。

29. 账号管理（信息变更 / 账号审批 / 账号状态）每个页面内部都有「操作区 / 信息区」内嵌导航（`data-admin-account-pane`，`state.adminAccountsPane = operations|information`）；点击只在当前页面切换，不再把两个区域上下同时渲染，切换时重置批量模式、选择和编辑状态。筛选条件按页面分别只有：信息变更=账号 ID + 提交时间（待处理/已处理各有独立 filter）；账号审批=账号 ID + 注册时间（待审批/已拒绝各有独立 filter）；账号状态=账号 ID + 注册时间。后端 `listUsersAdmin` 支持 `registeredFrom/registeredTo`、`pendingFrom/pendingTo`、`rejectedFrom/rejectedTo`；旧的类型/状态/角色下拉筛选不再出现在账号管理 UI，但后端兼容参数保留。批量操作是模式：`state.adminHistoryBatchMode` / `state.superUserBatchMode` 默认 false，普通列表不显示勾选框，也不显示全选/批量按钮组；点击「批量删除」或「批量注销」后才进入模式、显示勾选框与「全选本页」「退出批量」，并隐藏单条删除/编辑；`data-super-user-batch-enter` 会从操作区切到信息区并开启模式。确认删除/注销成功或退出模式后清除选择并退出模式。列表刷新仍通过 `refreshAdminRequestLists()` / `refreshSuperUserDataViews()` 局部更新当前 host。

## 8. 修改后的验证清单

仓库已有自动化测试（`feature/vue3-ts` 起）；仍要配合真实浏览器/接口验证。命令在 `cuoti-web/` 执行，需要 Node 与 npm（本机无 npm 时使用 DSH 运行时，见 AI-DEVELOPMENT 第 3 节）。

### 必做

```powershell
node --check server.js
node --check public/app.js
node --check lib/job-queue.js
npm run typecheck        # 改了 web/ 或 public/core/
npm run test:backend     # tests/backend/*.test.mjs（node --test，需 MongoDB；无库时部分 skip）
npm run test:web         # tests/frontend/*.test.ts（Vitest）
npm run test:e2e         # tests/e2e（Playwright + 本机 Edge + 临时库，需 MongoDB；会占用 8791）
npm run build:web        # 改了 web/ 或 public/core/，产物 public/app/ 要提交
```

CI 工作流模板在 `cuoti-web/ci/github-actions.yml`（复制到仓库根 `.github/workflows/ci.yml` 启用，需具备 `workflow` scope 的 GitHub 凭据；尚未首跑）：`static`（typecheck / test:web / build:web / 构建产物一致）、`backend`（MongoDB + Playwright Chromium 跑 test:backend）、`e2e`（MongoDB + `CUOTI_E2E_CHANNEL=chromium` 跑 test:e2e）。本机默认用 Edge；并发/稳定性相关环境变量见 `.env.example`（`CUOTI_JOB_CONCURRENCY`、`CUOTI_PDF_CONCURRENCY`、`CUOTI_AI_CONCURRENCY`）。

按改动范围至少运行相关测试；`test:backend` 的 `jobs-api` 与 `test:e2e` 会真实调用本机 Edge/Chrome 生成 PDF、创建并删除临时 Mongo 库/临时 `CUOTI_HOME`，不会触碰真实数据；无 MongoDB 时 `test:e2e` 会直接失败并有明确提示。如改了其他 lib 文件也做 `node --check`。

- 后端改动 → 重启 Node → 调相应 API 看 HTTP 状态和 JSON；
- 前端改动 → 旧版浏览器硬刷新 `/`，新版访问 `/app/`（改 `web/` 先 `npm run build:web`）→ 操作真实交互（不是只看代码）；
- 后台任务改动 → 验证创建/轮询/下载/取消/重试与 owner 隔离；`generation_jobs`/`job_files` 只在测试库中检查；
- 涉及 AI 设置：确认 `GET /api/settings/ai` 中默认六项标准仍在，用户自定义大纲/配置未丢失；
- 涉及数据：用测试对象验证后清理，确认学生/题卡数量未变；
- 查看浏览器控制台：应为 0 个未捕获异常。
- 涉及帮助/文档：`GET /api/help` 的 `docs[0].content` 应包含新标题；在帮助页搜一次新主题，确认目录能跳到对应 `##`、没有 Markdown 表格/嵌套列表等不支持的写法。只改 `lib/docs/HELP.md` 不用递增 SW 版本；改 `public/` 才需要。

### 好用的快速探针

```text
GET /api/dashboard
GET /api/settings/ai
GET /api/mongo/status
GET /api/analysis/scenarios
GET /api/help
```

有密码时先通过 `/login` 登录，或本地用无密码服务测试；不要为了测试关闭真实环境的密码保护。

## 9. 明确不要做

- 不要提交、打印或回传 `ai-settings.json` 里的 API Key；不要把 `.env` 或用户数据加入提交。
- 不要改动/删除用户已有配置和自定义提示词（例如用户自己创建的大纲）。
- 不要运行破坏性的恢复默认、清空、Mongo `sync force`，除非用户明确要求。
- 不要在未验证时声称“完成”或“测试通过”；至少执行真实接口或浏览器操作。
- 不要为了省事绕开鉴权、路径校验或密钥脱敏。
- 不要用“新建一套样式/编辑器”的方式修 AI 界面问题；优先复用现有组件和类。
- 不要把后台任务结果、GridFS fileId、任务 payload 暴露给非 owner 或前端列表；不要绕过 `/api/jobs/:id/download` 的 owner 校验；不要在任务错误/日志里输出 API Key、`.env` 或学生隐私。
- 不要手改 `public/app/` 构建产物或把 Vue/Vite 加进 `dependencies`；`public/core/*.js` 改动后要同时回归旧版与新版。
- 不要把 DSH 的页面/端口/工具当成这个应用的页面；它只通过本机 HTTP 服务访问 `cuoti-web`。

## 10. 交付约定

- 改动保持小而聚焦，先读再改；多文件修改用清晰的分块或补丁。
- 用户通常要求直接改代码并交付可运行结果；该仓库的协作惯例是验证后提交到 `main` 并 push（除非用户另有要求，不要强推或改写历史）。提交信息用英文、`type: summary` 风格（如 `fix: ...`、`ui: ...`）。
- 交付说明：改了什么、如何验证、提交哈希、用户需要怎样刷新/重启（前端硬刷新；后端重启服务）。
- 文档同步矩阵：
  - 用户可见操作/流程/按钮/筛选/空状态 → `lib/docs/HELP.md`（帮助中心，必须同步）；`README.md` 功能摘要、`使用文档.md` 按影响同步；
  - API 路由、字段、响应形状、错误行为 → `API.md`；
  - 前端状态/页面入口/交互约定 → 本文件第 5–7 节；长期限制 → 6.5；
  - AI 场景/提示词/模型配置 → 本文件 5.3–5.4 + `HELP.md` 的 AI 章节；
  - `public/` 应用壳改动（含 `public/core/`）→ `sw.js` 的 `CACHE` 版本一起递增；`public/app/` 是 `npm run build:web` 产物，改 `web/` 后重新构建并提交；
  - 后台任务/队列改动 → `API.md`“后台任务”、`ARCHITECTURE.md` §7.5、本文件 5.1、`AI-DEVELOPMENT.md` 5.7 与 `tests/backend`；
  - 迁移/云部署/环境变量 → `CLOUD.md`、启动脚本注释（如涉及）。
- 改完文档要反向检查：在仓库搜旧按钮名、旧数量（如“四套”）、旧流程词（如“查看报告弹窗”）和“本地”，确认没有遗留矛盾；不要把已移除入口写进新的帮助或交接说明。

## 11. 快速找代码

- 账号 / 注册：`lib/accounts.js`（`initAccounts`、`authenticate`、`createRegistration`、`sendIdentityCode`、`verifyIdentityCode`、`requestPasswordReset`、`resetPassword`、`reviewUser`）与 `lib/notify.js`；前端 `loadAccount()`、`accountPageHtml()`、`sendIdentityCode()`、`verifyIdentityCode()`、`loadAdminUsers()`、`reviewAccount()`，独立页 `public/login.html` / `register.html` / `reset-password.html`。
- 题库 / 同类型题：`bankCards()`、`runSimilarAi()`、`renderSimilarPreviewModal()`、`saveSimilarPreview()`、`runSimilarAnalysisAi()`、`renderSimilarAnalysisPreviewModal()`、`saveSimilarAnalysisPreview()`、`data-ai-similar-find`、`data-ai-similar-analyze`；后端 `lib/similar.js`、`mongoSaveSimilarItems()`、`mongoGetCardDoc()`、`migrateEmbeddedSimilars()`；
- 学习报告 / 历史：`reportPageHtml()`、`reportResultHtml()`、`reportHistoryPageHtml()`、`loadSavedReports()`、`loadSavedReport()`、`openReportEditor()`、`saveReportToLibrary()`、`exportReportPdf()`、`deleteSavedReport()`、`captureReportGeneratorState()` / `restoreReportGeneratorState()`、`composeHistoryPageHtml()`、`paperViewerModalHtml()`、`refreshPaperViewerModal()`、`viewHistoryPaper()`、`deleteSavedPaper()`；后端 `mongoSaveReport()`、`mongoListReports()`、`mongoDeleteReport()`、`mongoDeletePaper()`、`deletePaper()`。

最后：任何拿不准的数据改动，先读代码、先只读接口探测、再用最小测试对象验证。保护用户数据优先于“改得快”。
