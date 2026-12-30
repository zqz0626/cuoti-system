# 系统架构（Architecture）

> **迁移完成状态（2026-12-30）**：Node 后端（`server.js`、`lib/`、`tests/backend`、旧启动脚本、Node Docker 配置）与旧版 `public/` 页面（`index.html`、`app.js`、登录注册页、`core/`）已删除。当前唯一后端为 Java（`backend-java/`，Spring Boot 3 + MongoDB），唯一前端为 Vue 3 + TypeScript（`web/`，构建到 `public/app/`，访问 `/app/`）；`Dockerfile`、`docker-compose.yml`、`Caddyfile` 均指向 Java 服务，`Caddyfile.hybrid`/`start-cuoti.*`/`npm run seed:dev` 等已不存在。下文如出现 Node 后端、旧版 `/` 页面、混合切流、`public/core` 等描述，均为迁移前的历史说明，不再适用；运行方式以 `README.md` / `backend-java/README.md` / `web/README.md` 为准。

> 适用代码：`main` 与 `feature/community`（以 `main` 为基线；社区差异只在 `feature/community`，见文末）。后台任务队列与 Vue 3 新版前端在 `feature/vue3-ts` 分支开发（尚未合并 `main`），下文分别标注。2026-12-30 核对。
> 本文回答“系统由什么组成、请求怎么流、数据怎么关联、改动落点在哪”。具体字段看 [API.md](./API.md)，开发约束看 [AGENTS.md](./AGENTS.md)、[BACKEND-STANDARDS.md](./BACKEND-STANDARDS.md)、[DESIGN-SYSTEM.md](./DESIGN-SYSTEM.md)。

## 1. 系统边界

`cuoti-web` 是一个给老师/教培机构内部使用的**初中数学错题管理系统**，不是多租户 SaaS，也不是 DSH 插件或移动应用。

- **前端**：有两套并存的界面。旧版是 `public/` 下的原生 HTML + CSS + JavaScript（`index.html` + `app.js` + `styles.css`，`/` 直接访问），覆盖全部功能；`public/core/` 放两套界面共用的纯函数 ES Module。新版是 `web/` 下的 **Vue 3 + TypeScript + Vite** 应用，构建输出到 `public/app/`，由服务端在 `/app/` 提供；目前已迁移总览、学生、题库（只读）、后台任务与 AI 设置，其余页面仍回旧版。登录/注册/重置密码仍是独立的原生页面。
- **后端**：单 Node.js ESM 进程 `server.js`，全部 HTTP 路由、鉴权、静态文件和 PDF 打印都在这里；业务模块在 `lib/`。唯一 npm 运行依赖是 `mongodb`；Vue/Vite/TypeScript/Vitest/Playwright 都在 `devDependencies`，只用于开发、构建和测试。
- **Java 迁移中**（2026-12-30 起）：`backend-java/`（Spring Boot 3.5.16 + MongoDB，Java 17+，Maven）是后端的新实现方向，与当前 Node 后端共用 MongoDB 集合、`CUOTI_HOME` 配置和 Node 兼容的会话/密码格式；目前完成健康检查、登录/会话、账号信息、Mongo 状态、`/api/dashboard`、AI 设置（`/api/settings/ai*`，共用 Node 的每账号 AI 设置 JSON 文件）、后台任务队列与 `/api/jobs`（`generation_jobs` + GridFS `job_files`；PDF 任务用本机 Edge/Chrome 无头打印，`data-export` 任务生成 `cuoti-export` v2 ZIP）、数据导出目录 `/api/data/export/catalog`、工作区第一批接口（`/api/taxonomy`、学生新增/改年级、题卡保存/读取/编辑/复习、`/api/asset`、组卷、学习报告与文档、周报/画像汇总、同步 PDF）、AI 分析/同类型题（`/api/analysis*`、`/api/analyze`、`/api/similar/*`，模型调用与提示词拼装）、学生画像历史（含默认标题与启动回填）、`/api/help`、旧版导出页的同步导出（按学生完整包、组卷/报告 PDF-only、画像包）、导出/导入历史与导入 PDF 下载，数据导入还原（预览/确认/直接导入）与直接复制给账号（仅超管、按学生选择），以及静态资源托管；超级管理员第一批（注册审批 `/api/admin/users*`、账号管理与注销归档 `/api/superadmin/users*`、账号申请 `/api/account/requests*` 与 `/api/superadmin/account-requests*`、`/api/superadmin/data-audits`、`/api/superadmin/audit/logs`）也已迁移。同步导出（按题目/自定义字段/匿名隐私/混选）、`/api/data/transfer` 按题目复制、后台 `data-export` 非学生选择与数据审计详细分栏 6 个接口均已迁移（`ExportOptionsIntegrationTest`、`AuditDetailIntegrationTest`）。尚未迁移：`/api/superadmin/*` 其余未列接口。`/api/mongo/sync` 已迁移（`MongoSyncIntegrationTest` 3 项；Java 只在显式调用时同步，不做启动自动导入）。登录与验证（注册邮箱验证码与注册、邮箱验证码登录、找回密码、修改密码、`PATCH /api/account` 个人资料与 GridFS 头像、SMTP `CUOTI_SMTP_*`）已迁移。详见 [JAVA-MIGRATION.md](./JAVA-MIGRATION.md) 与切流/回退方案 [JAVA-CUTOVER.md](./JAVA-CUTOVER.md)；旧版 Node `lib/` 模块说明仍适用于尚未迁移的部分。
- **数据**：正常部署走 MongoDB；无 Mongo 时的文件模式仅为历史兼容，功能不等价（详见 AGENTS 4.2/4.3）。数据按账号 `ownerId` 隔离。
- **外部依赖**：可选的 OpenAI 兼容聊天模型（AI 分析/找同类型题/报告/画像）、SMTP（验证码邮件）、本机 Edge/Chrome（PDF 导出）。AI 设置按账号保存在 `~/.cuoti-system/ai-settings-accounts/<ownerId>.json`，不存 MongoDB。
- **部署形态**：本机 Windows 脚本，或 Docker/云端 Node 服务。没有独立 worker 进程、消息中间件、缓存服务或微服务；后台任务队列是进程内 worker + MongoDB 原子领取（`generation_jobs`），同一套队列可被多个服务实例同时消费。

> 版本/仓库根：`cuoti-web/` 是 Git 根下的一个目录；工作区根是 `G:\work`（本机）。仓库内只有 `cuoti-web` 这一个项目。

## 2. 运行拓扑与启动生命周期

```text
浏览器
  │  GET 静态页 / public/app.js / api/*
  ▼
Node HTTP server.js  ──────────► SMTP / OpenAI 兼容模型 / Edge 或 Chrome
  │                                   (可选外部服务)
  ├─ lib/accounts.js ──► MongoDB users / account_* / GridFS account_avatars
  ├─ lib/workspace.js ─► AsyncLocalStorage 当前账号 ownerId
  ├─ lib/mongo-store.js ─► MongoDB 业务集合
  ├─ lib/job-queue.js ──► MongoDB generation_jobs / GridFS job_files（任务领取、结果文件）
  ├─ lib/ai-config.js ─► ~/.cuoti-system/ai-settings-accounts/<ownerId>.json
  └─ lib/data.js / paper.js / students.js ─► 文件模式（历史兼容）
```

### 启动顺序

入口脚本（`start-cuoti.ps1` / `start-lan.ps1`）先加载 `.env`，只注入 `CUOTI_*` / `MONGODB_*` 变量且不覆盖已有环境变量；随后启动 `server.js`。`node server.js` 默认 `127.0.0.1:8787`，本机日常端口为 `8788`。**操作前先探测实际端口，不要假设固定端口。**

`server.js` 末尾顺序：

1. `await initMongo()`：连接 Mongo、建索引；若当前工作区 `cards` 数量为 0 且 `CUOTI_MONGO_AUTOSYNC !== '0'`，会执行一次 `syncFromFiles()`。
2. 建索引后会运行幂等迁移：`migrateEmbeddedSimilars()`、`normalizeLegacyCardStatuses()`、`quarantineNonQuestionCards()`、`backfillProfileAnalysisTitles()`。
3. `await initAccounts(...)`：初始化账号/验证码/审批相关集合；首次无账号时可用环境变量创建超级管理员；处理旧 `users.json` 迁移、旧数据归属和旧 AI 设置迁移。
4. 无账号模式下把未归属数据归给 `local`；有账号时由请求鉴权后 `enterWorkspace(user.id)`。
5. （`feature/vue3-ts`）若 Mongo 已连接：创建 `createJobQueue({db})`，注册 `pdf` / `data-export` 两个 handler，`await jobQueue.init()` 后 `start()`；启动失败时 `jobQueue = null`，任务接口返回 503，不影响其他功能。
6. `server.listen(...)`。

`POST /api/mongo/sync` 是**破坏性**操作：会用文件数据重建错题/学生。除非用户明确确认且已备份，否则不要执行；做自动测试/种子脚本时设置 `CUOTI_MONGO_AUTOSYNC=0`。

### 进程内状态（重启会丢）

- 登录/注册/找回密码限流计数（`loginAttempts` 等 Map）。
- 导入预览缓存 `pendingImportUploads`（默认 30 分钟）；预览 token 绑定当前账号，重启后失效。
- `mongo-store.js` 的 `state`：Mongo 连接、`ready`、`cards` 计数等。
- 后台任务队列的运行态：内存中的并发计数 `running`、`active` Promise 集合、轮询/清理定时器、已注册 handler 表。任务记录、租约和结果在 MongoDB 中；进程重启后由 `recoverStale()` 回收超时的 `running` 任务并重试。
- 前端 `state`、当前视图、临时弹窗/预览状态；Service Worker 缓存是浏览器侧静态壳资源。

## 3. 后端分层与模块职责

| 文件/层 | 职责 | 关键入口 |
|---|---|---|
| `server.js` | HTTP 入口、路由、鉴权、会话 Cookie、限流、请求体读取、静态文件、PDF 打印、错误兜底 | `http.createServer` 路由链；`initMongo()` → `initAccounts()`；`readBody` / `readRawBody` / `printPdf` |
| `lib/accounts.js` | 账号、注册/登录、验证码（仅邮件）、审批、个人资料/头像、账号申请、管理员操作与账号审计 | `initAccounts`、`authenticate`、`getSessionUser`、`createRegistration`、`reviewUser`、`deleteUserBySuperAdmin`、`reviewAccountRequest` |
| `lib/workspace.js` | 用 `AsyncLocalStorage` 注入当前 `ownerId` | `enterWorkspace(ownerId)`、`currentOwnerId()` |
| `lib/mongo-store.js` | 工作区 Mongo 数据读写、索引/迁移、dashboard、题卡 CRUD、同类题、组卷、报告/画像、文件同步 | `initMongo`、`workspaceCollection`、`buildMongoDashboard`、`mongoSaveCard`、`mongoUpdateCard`、`mongoSavePaper`、`mongoRecordPaperResults`、`mongoSaveReport`、`mongoSaveProfileAnalysis` |
| `lib/data-transfer.js` | 数据导出/导入、画像单独导出、超管直接复制、导入/导出历史 | `exportCatalog`、`buildExportPackage`、`importExportPackage`、`previewImportPackage`、`transferExportToAccount` |
| `lib/job-queue.js` | 基于 MongoDB 的持久化后台任务队列：原子领取、并发控制、租约回收、过期清理、结果写 GridFS、错误脱敏 | `createJobQueue`、`enqueue`、`listJobs`、`getJob`、`getDownload`、`cancelJob`、`retryJob`、`recoverStale`、`cleanupExpired` |
| `lib/concurrency.js` | 进程内 FIFO 并发信号量：PDF 打印与 AI 请求共用实现 | `createConcurrencyLimiter` |
| `lib/access-log.js` | 访问日志格式化（仅 requestId/方法/路径/状态/耗时，不含 query、body、密钥） | `formatAccessLog` |
| `lib/data-audit.js` | 超管账号数据审计、日志、注销归档、归档查看；`data_audit_log` 写入 | `listAccountAuditSummariesPage`、`getAccountAuditOverview`、`queryAccountAuditSection`、`archiveAndDeleteWorkspace`、`queryArchiveAuditSection` |
| `lib/ai-config.js` | 每账号模型配置与提示词/标准/大纲持久化、公开脱敏摘要 | `saveAiConfig`、`publicAiConfig`、`promptSettings`、`aiConfig`、`getAccountAiAuditSummary`、`bindLegacyAiSettings` |
| `lib/analysis-prompts.js` | 六个固定场景、默认标准/大纲、消息拼装、占位符解析 | `DEFAULT_PROMPT_SCENARIO_IDS`、`DEFAULT_STANDARDS`、`buildAnalysisMessages`、`resolvePromptSettings` |
| `lib/analysis.js` | 调 OpenAI 兼容 `/chat/completions`；JSON 解析；错误转换 | `runAnalysis`、`listScenarios` |
| `lib/model-errors.js` | 模型请求/HTTP/JSON 错误的中文包装及脱敏 | formatter 函数 |
| `lib/intake.js` | 录入页 taxonomy、本地规则草稿、文件模式保存录入 | `taxonomyData`、`analyzeDraft`、`saveIntakeCard` |
| `lib/similar.js` | 同类型题结果清洗、图片/关联/去重键、正文拼装 | `normalizeSimilarItems`、`normalizeSimilarAnalysis`、`similarDedupeKey`、`buildSimilarBody` |
| `lib/tags.js` | 标签规范化（每个最多 7 字，最多 20 个） | `normalizeTags` |
| `lib/cards.js` | 判断旧的非题卡 Markdown（周报/重组卷） | `isNonQuestionMarkdown` |
| `lib/data.js` / `lib/paper.js` / `lib/students.js` | 文件模式读取、看板、帮助、题卡/组卷/学生写入 | 仅作为无 Mongo 兼容路径 |
| `lib/zip.js` | 无依赖 ZIP 读写（store 模式） | `createZip` / `readZip` |
| `lib/notify.js` | 邮件验证码发送与配置状态 | `sendVerificationMessage`、`notificationStatus` |
| `lib/community.js`（仅 `feature/community`） | 社区帖子、媒体 GridFS、评论、点赞、审核、公约 | 主分支不存在 |

**依赖方向要点**：`server.js` 只编排；业务模块依赖 `mongo-store.js` / `workspace.js` / `ai-config.js`，`data-transfer.js` 调 `data-audit.js` 记日志；`mongo-store.js` 不反向依赖 `accounts.js`（账号模块会调用 `claimUnownedData`）。新增模块时不要让 `data.js` 依赖 `server.js`，也不要在路由里绕过模块直接写复杂 Mongo 查询。

## 4. 请求生命周期

### 4.1 一次普通 API 请求

1. `new URL(req.url, ...)`；请求体上限：JSON `readBody` 默认 **12MB**，导入/ZIP 的 `readRawBody` 上限 **200MB**（实际大小受反向代理/服务器配置限制）。
2. 先处理免登录入口（`/api/auth/config`、`/api/register/*`、`/api/auth/password/*`、`/api/auth/login-code/*`、`/api/login` 等），设置 Cookie。
3. 需要账号时 `sessionUser(req)` 校验 `cuoti_session` HMAC；失败：API 返回 401，页面 302 到 `/login`。
4. 通过后 `enterWorkspace(activeUser.id)` 进入 AsyncLocalStorage 上下文；无账号模式为 `local`。
5. 路由按 `req.method` + `url.pathname` 分支调模块，返回 `json(res, 200, { ok: true, data })` 或二进制（PDF/文件/头像）。
6. 最外层 catch 返回 `{ ok:false, error }`，状态码取 `error.statusCode` 或 500。

**新路由位置**：`http.createServer` 回调内部、鉴权通过之后、静态文件兜底（`GET !startsWith('/api/')`）之前。所有需要超管的接口必须在读请求体前再次做 `role !== 'super_admin'` 校验。

### 4.2 鉴权与会话

- 会话 Cookie 名 `cuoti_session`，7 天 TTL，HMAC 使用 `CUOTI_SESSION_SECRET`（未设置时每次启动随机生成，重启即失效）。
- 登录标识：数字账号 ID（`accountId`）或已验证邮箱；还有邮箱登录验证码路径。密码 scrypt 哈希。
- 角色仅 `user` / `super_admin`；只保留一个超管（启动/审批函数会纠正角色）。
- 超级管理员能力：账号管理、注销归档/数据审计、`/api/mongo/sync`、直接数据复制。普通账号导航里有“导入导出”；超级管理员导航中隐藏导入导出入口，但 `data/export` 等接口仍按登录校验（超管仍可调用），直接复制走 `/api/data/transfer`。
- 注销账号：先 `archiveAndDeleteWorkspace()` 写入 `data_audits` / `data_audit_records`，再删除工作区数据、账号及会话/验证码/AI 设置；归档不混回当前工作区。
- 审计接口返回内容必须剥掉 `ownerId`、`apiKey`、密码/token 等敏感字段。AI 配置只返回元信息和提示词/标准/大纲，**永不返回明文 apiKey**。

### 4.3 账号与个人资料

- `lib/accounts.js` 管理账号生命周期：注册审批、登录/验证码/找回密码、个人资料（头像用 MongoDB GridFS bucket `account_avatars`）、信息变更/注销申请（`account_requests`，超管审核/批量处理）、账号审计。
- 账号的 `id` 是内部字符串（也是 `ownerId`）；`accountId` 是展示给用户的递增数字。**不要混淆 `id` 和 `accountId`**。
- 客户端的 `/api/account` 只返回 `publicUser`；编辑个人资料/修改邮箱/密码走专用接口并重新验证。

### 4.4 工作区数据访问约定

- 普通业务查询/写入必须使用 `workspaceCollection(name)` 或 `mongo-store.js` 封装（会自动附加当前 `ownerId` 过滤/写入）。`data-audit` / `data-transfer` 是显式按 `ownerId` 跨账号读取的例外；这类查询必须自己带 owner 条件并脱敏。
- 学生 `_id` 通常是 `${ownerId}:${name}`（导入学生是随机 ID）；`cards` 主键 `_id` 在不同路径下也叫 `path`/`relPath`；关联学生用姓名（`student`）而不是学生外键。改学生姓名/导入改名时必须同步更新所有引用（题卡、组卷、报告、画像、文档等）。
- 数据集合与字段详见 AGENTS 4.2 与 API 文档；运行时 `state.ready=false` 时不要假装写入成功。

## 5. 数据模型总览

### 5.1 业务集合（按 ownerId 隔离）

| 集合 | 用途 | 关键关系/字段 |
|---|---|---|
| `students` | 学生 | `_id`，`ownerId`，`name`，`grade`，`group`/`class_name`，`created_at`；姓名在工作区唯一 |
| `cards` | 错题与同类型题 | `type: 'similar'` 或无/`wrong`；`student`（同类型题可为空），`relatedWrongIds[]` 指向错题，`dedupeKey`，`topic/point/cause/difficulty/status`，`reviewCount`，`date`，`images[]`（Mongo 多为 Data URL），`body`/`meta` 冗余字段；索引 `{ownerId, relPath}` 唯一 |
| `papers` | 组卷 | `_id`/`path`，`scope: 'student'|'all'`，`student`，`date`，`title`，`answerMode`，`items[]`（`id`/`file` 指向题卡、并快照题目/答案/学生/专题），`results[]`，`completedAt` |
| `documents` | 学习报告、学生画像分析、其他学生文档 | `type` 区分：`学习报告`、`学生画像分析`，以及历史/兼容类型如 `学情周报`、`学生档案`、`学情`、`学生画像`、`学情数据`；`student`、`title`、`data`/`result`、`createdAt`/`updatedAt` 等 |
| `imported_files` | 旧版/只读导入 PDF | `_id`，`ownerId`，`kind: 'paper_pdf'|'report_pdf'`，`title`/`name`/`student`/`date`/`period`，`data`（Buffer/Binary），`createdAt`；读取走 `/api/imported-files/:id` |
| `snapshots` | **已移除的快照功能遗留** | 旧版本可能还有；不再写入、不再展示、不再作为审计分区。归档/清理代码保留对历史记录的处理，但不要恢复 UI 或新功能 |

> 文档里“学生画像分析”的 `snapshot` 字段是报告时的数据统计，不是已删除的快照功能。

### 5.2 账号/审计/导入导出集合（全局或按 ownerId 存储）

- 账号：`users`、`account_counters`、`account_verifications`、`account_audit`、`account_requests`；头像文件在 GridFS `account_avatars`。
- 审计：`data_audits`、`data_audit_records`、`data_audit_log`。
- 导入导出：`data_imports`（唯一索引 `{ownerId, exportId}`，防重复导入）、`data_exports`（导出历史）。
- 后台任务：`generation_jobs`（`_id`、`ownerId`、`type`、`status`、`progress`、`payload`、`meta`、`result{fileId,filename,contentType,size,meta}`、`error`、`attempts`、`createdAt/updatedAt/queuedAt/startedAt/finishedAt`、`lockedBy/lockedAt`、`expiresAt`；索引 `{status,createdAt}`、`{ownerId,createdAt}`）与 GridFS 桶 `job_files`（任务结果文件）。

### 5.3 数据导入导出格式（当前）

当前 `buildExportPackage()` 输出 `format: "cuoti-export"`、`version: 2`：

- 选择学生时默认带出全部关联资料：`students.json`、`cards.json` + `images/`、`papers.json`（结构化组卷）、`reports.json`（学习报告）、`profile-analyses.json`、`documents.json`（其他学生文档）、`imported-files.json` + `imports/`，以及对应 `papers/*.pdf`、`reports/*.pdf`。
- 组卷/报告结构化记录带 `exportId`、`sourceId`、`studentExportIds` 等内部字段；导入时重映射题卡 ID（组卷 `items[].id/file`、`results[].id`、报告 `cardIds`）并替换学生姓名（同名冲突时加“（导入）”）。
- 学生包内组卷/报告的附带 PDF 在结构化记录已经导入时不再重复写入 `imported_files`；**只单独选择 paperIds/reportIds 时**仍导出 PDF-only 包（`pdfOnly: true`），旧版 version 1 包也兼容只读 PDF 导入。
- 导入前用 `previewImportPackage()` + `/api/data/import/preview` 生成预览（`students/cards/papers/reports/documents/importedFiles/pdfs` 列表和 `studentId` 关联）；`/api/data/import/confirm` 用 token + selection 导入。`selection` 可显式给 `studentIds/cardIds/paperIds/reportIds/documentIds/importedFileIds/pdfFiles`。
- 导出/导入/直接复制/注销等写 `data_audit_log`；导出历史写 `data_exports`，导入历史写 `data_imports`。

详细参数与 selection 语义见 [API.md](./API.md) 的“导入导出”章节；测试/扩展这块前先读 `lib/data-transfer.js` 的 `buildExportPackage` / `importExportPackage` / `previewImportPackage`，不要另写一套打包器。

## 6. 前端架构

- **新版 Vue 3 应用（`web/`，构建到 `public/app/`，访问 `/app/`）**：`web/src/App.vue` 提供侧栏/顶栏外壳（复用 `public/styles.css` 与 canonical token，主题键仍是 `cuoti-theme-v2`），`web/src/router.ts` 使用 hash 路由（`#/overview`、`#/students`、`#/bank`、`#/tasks`、`#/settings`），`web/src/api/client.ts` 统一处理 JSON/401 跳登录，`web/src/views/*.vue` 为已迁移页面（AI 设置页在 `AiSettingsView.vue`，纯函数在 `web/src/lib/ai-prompts.ts`）。`public/core/*.js`（`text/tags/bank`）由旧版 `public/app.js`（已转为 ES Module）与 Vue 版共同 import，规则只写一处。`npm run build:web` 重新生成 `public/app/`；`npm run dev:web` 在 5174 启动 Vite 并代理 `/api` 到 `CUOTI_DEV_PROXY`（默认 `http://127.0.0.1:8787`）。未迁移页面（录入、组卷、报告、导入导出、数据审计、账号管理）继续走旧版，界面内有“旧版界面”入口。
- `public/app.js` 是单个全局脚本：顶部 `state` 对象、`esc()`、API 辅助函数；`render()` 按 `state.view` 整页重绘 `#content`；导航、表单、表格、弹窗模板都是字符串模板。
- 弹窗/确认框/灯箱有独立 root：`#modal-root`、`#confirm-root`、`#lightbox-root`。**禁止原生 `alert/confirm/prompt`**，用 `openConfirmDialog` / `openNoticeDialog` 等页面内弹窗。
- 事件：`content` 与 `modalRoot` 的委托监听；模板用 `data-*` 钩子，不用内联 onclick。若输入控件每次输入会触发 `render()`，会丢焦点；应像现有搜索框一样局部更新或恢复焦点/光标。
- 关键状态：`state.view`、`state.account`、`state.data`、`state.navCollapsed`、各列表/筛选/分页/弹窗状态、`state.reportGenerator` 与 `state.renderedView`（报告页与历史隔离）、`state.studentTab`、`state.aiRun`、`state.importPreview`、`dataAudit*`、导入导出选择集合等。
- 视图路由：`overview/students/recent/intake/compose/composeHistory/report/reportHistory/settings/help/account/dataExport/dataAudit/adminAccounts` 等，具体见 AGENTS 6.2 表。当前主导航含“导入导出”组（学生/题目/组卷/报告）、个人资料入口在侧栏/账号页；任何需求若要求调整导航（例如移到 AI 设置上方、右上角头像入口），要同步改 `index.html`、`render()`、导航事件、响应式 CSS、帮助文档和 SW 版本。
- 样式：`public/styles.css` 顶部是唯一 canonical token 区块（深浅两套暖纸主题），语义色/字号/间距/组件规则见 DESIGN-SYSTEM；该文件大量后置覆盖规则，改样式优先复用类/追加覆盖，避免大范围重排。
- 前端缓存：`public/sw.js` 的 `CACHE = 'cuoti-shell-vN'`；改任何 `public/` 应用壳资源都递增版本，否则离线回退壳可能旧。后端重启才加载 `server.js`/`lib` 改动；只改 `public/*` 硬刷新即可（有 SW 时最好 `Ctrl+F5`）。
- 帮助：`lib/docs/HELP.md` / `HELP-ADMIN.md` 是应用内 Markdown 源；只支持 `##` 为目录项，不支持表格/嵌套列表/链接等（见 AGENTS 6.2.1）。帮助正文改动不需要 bump SW；修改 `public/` 才需要。

## 7. 核心业务流程

### 7.1 AI 配置与分析

- 账号内 `ai-config.js` 读写 `ai-settings-accounts/<ownerId>.json`；模型配置含 `baseUrl`、`model`、`apiKey` 等，`publicAiConfig` 只暴露 `hasKey` 及非敏感字段。
- 六个固定场景：`intake` / `single_question` / `student_profile` / `report` / `similar_question` / `similar_analysis`。默认标准只读；自定义标准/大纲按账号保存；默认项不可修改/删除。
- 调用链：`POST /api/analysis` → `runAnalysis()` → `aiConfig()` + `promptSettings()` → `buildAnalysisMessages()` → `fetch(baseUrl + '/chat/completions')` → JSON 解析 → `model-errors.js` 包装。`POST /api/analyze` 是本地规则草稿；`/api/similar/find` 和 `/api/similar/analyze` 是同类型题专用入口。
- 前端 AI 结果默认先预览/可编辑，再应用到题卡或录入页（报告例外：直接渲染在报告页右侧）。换场景/改默认提示词前先读 AGENTS 5.3–5.4。

### 7.2 错题、同类型题、组卷、报告

- 错题保存 `mongoSaveCard`（必须有学生；题面或图片至少一个）→ `cards`；状态值目前是 `待分析`/`已分析`（旧 `拓展` 会被迁移归并），复习次数 `reviewCount` 与 `meta.review_count` 同步。
- 同类型题独立存在 `cards`（`type:'similar'`），通过 `relatedWrongIds` 多对多关联错题，`dedupeKey` 全局去重（非唯一索引）；重复保存只合并关联、不覆盖旧题。未指定学生的同类型题可以存在，导入/导出要保留 `relatedWrongIds` 映射。
- 组卷保存 `papers`，`items` 快照题干/答案/学生等（即使原始题卡后续改名也可阅读），`mongoRecordPaperResults` 记录 `results` 并递增引用 `items[].file` 的题卡复习次数。
- 学习报告存 `documents`（`type:'学习报告'`），`cardIds` 引用题卡；学生画像分析存 `documents`（`type:'学生画像分析'`），以 `student` 为主、默认标题按 Asia/Shanghai 生成，自定义标题 `titleCustomized:true` 不被启动迁移覆盖。
- 旧文档类型（`学情周报` 等）可能带 `student`，学生导出会一并带出；导入/导入预览会按 `student`/`studentExportIds` 归属。

### 7.3 数据审计与注销归档

- 账号审计只读展示：`students/cards/papers/documents/importedFiles/ai/logs` 等分区；注销归档只读展示 `students/cards/papers/documents/logs`（没有导入 PDF、AI 设置、社区数据）。两者都只允许超管访问。归档读取 `data_audit_records`，不可写回普通工作区。
- 注销不可逆，会先归档再删除（见 accounts.js / data-audit.js / AGENTS 5.2）；不要自行对真实账号调用注销/批量注销测试。
- 数据审计相关旧接口 `/api/superadmin/data-audits` 为兼容保留；新接口 `/api/superadmin/audit/*` 是当前实现。

### 7.4 社区功能（仅 `feature/community`）

`main` 下没有 `lib/community.js`、`/api/community/*`、社区视图/样式/数据审计社区分区；社区在 `feature/community` 分支开发，不合并回 `main`。社区数据不在普通工作区集合（社区集合/媒体 GridFS 桶，详见该分支 AGENTS/代码）。跨分支改动前先 `git status` 和安全切分支；只在对应分支验证，不要把社区代码/文档带回 main。

### 7.5 后台任务（PDF / 数据导出，`feature/vue3-ts`）

- 入口：`POST /api/jobs`（`type: 'pdf' | 'data-export'`）→ `jobQueue.enqueue({ownerId, type, payload, meta})` 写入 `generation_jobs`（`status:'queued'`）→ 若队列已启动，立即触发一次 `tick()`，否则仅等待轮询。
- 执行：`tick()` 在 `running < concurrency` 时循环 `claimNext()`（`findOneAndUpdate` 原子把最早的 queued 任务改为 running，并写入 `lockedBy/lockedAt`）→ 调用对应 handler → handler 返回 `{buffer, filename, contentType, meta}` → 上传结果到 GridFS `job_files` → 更新任务为 `succeeded`、`progress:100`、清空 `payload`、写 `result` 与 `expiresAt`；失败时按 `maxAttempts`（默认 2）重试，超过后标记 `failed` 并保存脱敏错误。
- 查询/控制：`GET /api/jobs`、`GET /api/jobs/:id`、`GET /api/jobs/:id/download`、`POST /api/jobs/:id/cancel`、`POST /api/jobs/:id/retry`；均按 `ownerId` 隔离，仅 owner 可读/下载/取消/重试。未启用账号的本机模式统一使用 `local` owner（与现有数据接口一致）。
- 清理：`recoverStale()` 按租约（默认 10 分钟）回收超时 running 任务；`cleanupExpired()` 删除过期任务及其 GridFS 文件（默认保留 7 天）。清理定时器与轮询同生命周期（`start()` 注册、`stop()` 清理）。
- handler 目前在 `server.js` 启动段注册：`pdf` 调 `printPdf(html, filename)`；`data-export` 调 `buildExportPackage(job.ownerId, job.payload, {sourceAccount, pdfForPaper, pdfForReport})` 并 `recordExportHistory`。
- 前端：新版 `/app/#/tasks`（`web/src/views/TasksView.vue`）可勾选学生提交 `data-export`、轮询任务状态、下载结果、取消/重试；旧版界面目前仍用同步导出，后续可切到后台任务接口。

## 8. 安全与数据不变量

- 密码/session/验证码/API Key/其他账号数据绝不打印、返回、写日志或提交；`.env` 不入库；AI API Key 只在服务端使用，前端只有 `hasKey`。
- 普通工作区查询必须有 owner 隔离；审计/归档查询要显式带 owner 条件并脱敏；图片/文件读取必须走路径校验与登录校验。
- 连接/模型错误要返回可读中文并用 model-errors 脱敏，不能把原始上游 JSON/密钥返回。
- 不能为方便测试关闭真实环境鉴权；不要运行 `syncFromFiles`/`force` 清理数据；不要修改已有用户自定义提示词/模型配置。
- 导入/导出、删除、账号注销、批量操作等写操作要写正确审计事件；导入包 `exportId` 防重，Preview token 绑定账号且有过期。
- 前端动态文本用 `esc()`；弹窗/二次确认用页面内组件；删除操作必须有确认（现有页面内 `#confirm-root`）。
- 后台任务结果只能被所属 `ownerId` 读取/下载；任务序列化不暴露 `ownerId`/`payload`/`meta`；错误信息脱敏；任务结果仅 `succeeded` 后可下载，下载流错误要销毁响应。创建任务前校验类型与 payload 白名单，不能把任意 HTML/路径/文件写入任务。

## 9. 当前已知限制与未完成需求

> 只记录接手时的真实状态；实现后请同步更新本节和相关文档。

- **上一条产品需求尚未实现**：导入导出的四个入口（学生/题目/组卷/报告）拆成各自独立校验与独立预览模态框、导出包类型前缀和跨类型拒绝、导入内容可逐项点开看详情、导航调整（导入导出移到 AI 设置上方；个人资料改为右上角帮助右侧头像入口）、个人资料页右侧空白、AI 设置页下部对齐问题。当前代码仍是共用的数据导入预览和现有布局，详见 [AI-DEVELOPMENT.md](./AI-DEVELOPMENT.md) 的“待办需求”。
- 已建立自动化测试（`feature/vue3-ts`）：后端 `node --test`（纯函数、任务队列、真实 HTTP 任务 API，使用临时 Mongo 库）、前端 Vitest（共用核心函数 + Vue 组件）、Playwright E2E（旧版首页、Vue 页面、真实 PDF/数据导出任务）。仍需要在合并前/CI 中固定运行，详见 AI-DEVELOPMENT 第 6 节。没有 GitHub Actions CI 配置。
- 前端已整体迁到 Vue 3 + TypeScript（`web/`，构建到 `public/app/`，`/app/`）：总览、学生、题库、录入、组卷、报告、导入导出、个人资料、管理概览、账号管理、数据审计、后台任务、AI 设置、帮助与登录/注册/找回密码全部由 Vue 实现（类型检查/单测/构建通过）；旧版 `public/app.js` 等冻结页面与 Node 后端待最终清理。
- Mongo 模式与文件模式不是等价功能；部分接口在无 Mongo 时返回 409/503。生产核心数据在 Mongo，不要用文件模式写入冒充真实数据。
- 旧数据迁移、兼容字段（如旧 `similar` 内嵌候选、旧文档类型、旧快照集合、旧兼容接口）仍在；不要因为“看起来没用”删除，先查引用和历史数据。
- `main` 与 `feature/community` 是并行分支：改动导出导入/架构/样式时需考虑同步到 community 分支并分别回归（保留社区差异）。
- 依赖/环境：Node 20+（本机实际可用 Node 24 runtime）、MongoDB 可达、Edge/Chrome 可用（PDF）、可选 SMTP/模型；本机 `.env` 中 `MONGODB_URI` 可能为空，Mongo 配置实际在 `~/.cuoti-system/mongo.json`。

## 10. 改动的落点速查

| 我要改…… | 首先看/改 |
|---|---|
| 新 API 路由/鉴权 | `server.js` 的路由链（鉴权后、静态兜底前）、`API.md`、对应 `lib/` 模块、`BACKEND-STANDARDS.md` |
| 后台业务查询/数据字段 | `lib/mongo-store.js`（`workspaceCollection`/store 函数）、迁移函数、`AGENTS.md` 4.2、API 文档；不要绕开 owner 隔离 |
| 账号/登录/超管 | `lib/accounts.js`、`server.js` 账号路由、`lib/docs/HELP-ADMIN.md` / 帮助、`API.md` |
| AI 配置/提示词/模型调用 | `lib/ai-config.js`、`lib/analysis-prompts.js`、`lib/analysis.js`，查 AGENTS 5.3–5.4 的冻结场景 ID 与默认项规则 |
| 导入导出 | `lib/data-transfer.js`（v2 包/预览/导入）、`API.md` 导入导出、帮助三份文档；改格式要考虑 version 1 兼容、回归和 `data_audit_log` |
| 后台任务/队列 | `lib/job-queue.js`、`server.js` 的 `/api/jobs` 路由与启动段 handler、`web/src/views/TasksView.vue`、`API.md`“后台任务”、`tests/backend/job-queue.test.mjs` / `jobs-api.test.mjs` |
| 数据审计/归档 | `lib/data-audit.js`、`server.js` 超管 audit 路由、`HELP-ADMIN.md`、不要恢复快照分区 |
| 新版前端（Vue 3 + TS） | `web/src/`：`App.vue`、`router.ts`、`api/client.ts`、`views/*.vue`、`lib/job-utils.ts`；共用纯函数在 `public/core/`；`npm run build:web` 输出 `public/app/`；测试在 `tests/frontend/`、`tests/e2e/` |
| 旧版前端页面/交互 | `public/app.js` 的 `state`、`render()`、事件委托/对应 `*Html()` 函数，`public/index.html` 导航，`DESIGN-SYSTEM.md`、`public/sw.js` 版本 |
| 样式/主题 | `public/styles.css` 顶部 token + 末尾覆盖规则；`DESIGN-SYSTEM.md`；优先现有组件类 |
| 帮助文档 | `lib/docs/HELP.md` / `HELP-ADMIN.md`（只支持受限 Markdown）；`使用文档.md`、`README.md` 按影响同步 |
| 社区功能 | 切到 `feature/community` 后读该分支 AGENTS/API 与 `lib/community.js`；不要在 main 引入社区 |

更细的 AI 接手顺序、测试步骤和待办见 [AI-DEVELOPMENT.md](./AI-DEVELOPMENT.md)。
