# AI 开发接手手册（AI Development Handoff）

> **迁移完成状态（2026-12-30）**：Node 后端（`server.js`、`lib/`、`tests/backend`、旧启动脚本、Node Docker 配置）与旧版 `public/` 页面（`index.html`、`app.js`、登录注册页、`core/`）已删除。当前唯一后端为 Java（`backend-java/`，Spring Boot 3 + MongoDB），唯一前端为 Vue 3 + TypeScript（`web/`，构建到 `public/app/`，访问 `/app/`）；`Dockerfile`、`docker-compose.yml`、`Caddyfile` 均指向 Java 服务，`Caddyfile.hybrid`/`start-cuoti.*`/`npm run seed:dev` 等已不存在。下文如出现 Node 后端、旧版 `/` 页面、混合切流、`public/core` 等描述，均为迁移前的历史说明，不再适用；运行方式以 `README.md` / `backend-java/README.md` / `web/README.md` 为准。

> 最后核对：**2026-12-30**。`main` 基线为 `b893f13`（含架构与 AI 交接文档）；`feature/community` 为 `d94772e`；**后台任务队列、自动化测试和 Vue 3 + TypeScript 新版前端在 `feature/vue3-ts` 分支开发，尚未合并 `main`**。代码在变，定位以函数名和文件为准；本文件要在架构/约定变化时同步更新。

## 0. 可以直接贴给下一位 AI 的启动提示

```text
你在开发 cuoti-web（初中数学错题系统，独立 Node.js + MongoDB 应用；旧版原生前端 + 正在迁移的 Vue 3 + TypeScript 前端）。
请先阅读 cuoti-web/AI-DEVELOPMENT.md、ARCHITECTURE.md、AGENTS.md 与本次任务相关的
API.md / BACKEND-STANDARDS.md / DESIGN-SYSTEM.md，再开始改代码。
先运行 git status --short、git branch --show-current、git log -5 --oneline 确认现场；
不要修改用户数据，不要运行 mongo sync/force，不要打印或提交 .env、API Key、真实学生信息。
优先复用现有函数、组件和样式；改 public/ 要递增 public/sw.js 的 CACHE 版本；
改 web/ 后运行 npm run build:web；改 public/core/ 后需要重新构建 web/。
完成后运行相关测试（npm run test:backend / test:web / test:e2e）、类型检查、真实浏览器验证、文档同步，并报告改动、验证方式和提交哈希。
```

## 1. 30 秒系统事实

- **不是 DSH 插件**，是独立 Web 应用，位于 `cuoti-web/`；不要把 DSH 的页面、端口、工具混进来。
- 前端：旧版 `public/app.js`（已转为 ES Module，单文件）+ `public/styles.css`，全局 `state` + `render()` 重绘 + HTML 模板字符串，覆盖全部功能，访问 `/`；新版 `web/` 是 **Vue 3 + TypeScript + Vite**，构建到 `public/app/`，访问 `/app/`，已迁移总览/学生/题库（只读）/后台任务/AI 设置，其余页面仍回旧版。共用纯函数在 `public/core/*.js`（`text/tags/bank`），两套前端都 import 它。
- 后端：单进程 `server.js`（所有 HTTP 路由/鉴权/静态页/PDF）+ `lib/*.js` 业务模块；唯一运行依赖 `mongodb`；Vue/Vite/TS/Vitest/Playwright 是 `devDependencies`，仅用于开发/构建/测试。
- 数据：正常用 MongoDB；文件模式只作历史兼容。当前账号通过 `lib/workspace.js` 的 AsyncLocalStorage 注入 `ownerId`；普通业务数据不要绕开 `workspaceCollection` 做无 owner 查询。
- AI：每账号配置文件 `~/.cuoti-system/ai-settings-accounts/<ownerId>.json`；6 个场景 ID 冻结；API Key 永不返回前端。
- 当前导入导出：`format:"cuoti-export"`, `version:2`；学生包默认是完整结构化资料包，单独选组卷/报告仍 PDF-only，旧 v1 包兼容导入。
- 后台任务（`feature/vue3-ts`）：`lib/job-queue.js` 基于 MongoDB `generation_jobs` + GridFS `job_files`，原子领取、并发默认 2、租约回收、保留 7 天；`/api/jobs` 支持 `pdf` 与 `data-export` 两类任务；启动段在 `server.js` 注册 handler。新版 `/app/#/tasks` 已接入。
- **后端已启动 Java 迁移**（2026-12-30 用户决策）：`backend-java/` 是 Spring Boot 3.5.16 + MongoDB 的 Maven 工程（JDK 17+，IDEA 打开 `pom.xml`），与 Node 共用 Mongo 集合与 `CUOTI_HOME` 配置，并兼容 Node 的 scrypt 密码哈希与 `cuoti_session` HMAC cookie。Phase J1+J2 已完成 `/api/health`、`/api/login`、`/api/account`、`/api/auth/config`、`/api/mongo/status`、`/api/dashboard`、AI 设置全套接口（`/api/settings/ai*`，共用 Node 的账号 JSON 文件，默认提示词由 `npm run java:sync-prompts` 同步）、后台任务队列与 `/api/jobs`（Mongo `generation_jobs` + GridFS `job_files`，PDF 渲染与按学生数据导出 ZIP，导出字段清单由 `npm run java:sync-export-fields` 同步）、`/api/data/export/catalog` 与静态页；新版 `/app/` 五个页面均可在 Java 上使用。J3 第一批工作区接口也已迁移：分类数据 `/api/taxonomy`、学生新增/改年级、题卡保存/读取/编辑/复习、图片 `/api/asset`、组卷（列表/保存/删除/结果）、学习报告与文档、周报/画像汇总、同步 PDF 导出（均仅 Mongo 模式，测试见 `WorkspaceIntegrationTest`）。AI 分析与同类型题接口也已迁移：`GET /api/analysis/scenarios`、`POST /api/analysis`、`POST /api/analyze`、`POST /api/similar/find|save|analyze`（模型配置选择、提示词/标准/大纲拼装、录入草稿本地规则回退、图片抽取与 SHA-1 去重、关联错题合并；测试见 `AiAnalysisIntegrationTest`，上游为本地 stub）。学生画像历史（默认标题规则、启动回填）与 `/api/help` 已迁移（测试见 `ProfileHelpIntegrationTest`）；旧版导出页的按学生/组卷/报告/画像导出、导出/导入历史与导入 PDF 下载已迁移（测试见 `TransferExportIntegrationTest`）。数据导入预览/确认/还原（`POST /api/data/import/preview|confirm|import`）与直接复制（`POST /api/data/transfer`，仅超管，含按题目 `cardIds` 复制）也已迁移。同步导出 `POST /api/data/export`（按题目/自定义字段/匿名隐私/混选）、后台 `data-export` 的非学生选择方式也已迁移（`ExportOptionsIntegrationTest` 7 项）；数据审计详细分栏 6 个接口已全部迁移。尚未迁移：`/api/superadmin/*` 其余未列接口。`/api/mongo/sync` 已迁移（`MongoSyncIntegrationTest` 3 项；Java 只在显式调用时同步，不做启动自动导入）。超级管理员第一批已迁移：`/api/admin/users*`（注册审批）、`/api/superadmin/users*`（分页/修改/冻结/注销/批量注销+归档）、`/api/superadmin/account-requests*` 与用户侧 `/api/account/requests*`、`/api/superadmin/data-audits`、`/api/superadmin/audit/logs`（测试见 `SuperAdminIntegrationTest`）。登录与验证也已迁移：注册邮箱验证码与注册、邮箱验证码登录、找回密码、登录后修改密码（旧会话/旧密码失效）、`PATCH /api/account` 个人资料与 GridFS 头像、身份修改转账号申请、SMTP 邮件（`CUOTI_SMTP_*`，未配置时验证接口 503），登录成功补写 `login_success` 审计（测试见 `AuthVerificationIntegrationTest`）。方案、契约与阶段见 [JAVA-MIGRATION.md](./JAVA-MIGRATION.md)，**切流步骤与回退方案见 [JAVA-CUTOVER.md](./JAVA-CUTOVER.md)**；混合期用 `CUOTI_JOB_WORKER=0` 让 Java 只提供接口、不领取任务，不要双端同时执行写任务/后台任务。
- 自动化测试（`feature/vue3-ts`）：`tests/backend/*.test.mjs`（node --test，含临时 Mongo 库的真实 API 测试）、`tests/frontend/*.test.ts`（Vitest）、`tests/e2e/app.spec.ts`（Playwright，使用本机 Edge 与临时库）。命令见第 6 节。
- 运行依赖已从 `mongodb ^6.12.0` 升级到 **`mongodb ^8.0.0`**（修复 `npm audit --omit=dev` 报的 critical 驱动漏洞；`npm audit --omit=dev` 现在 0 vulnerabilities；完整 audit 仍有 5 个 dev 工具链 moderate：glob/minimatch）。
- **快照功能已移除**（2026-12-25）：没有快照 UI/审计分区/新写入；`snapshots` 集合可能有历史记录，只作为遗留处理，不要恢复。画像文档的 `snapshot` 字段是另一个概念。
- 社区只在 `feature/community`；`main` 没有 `lib/community.js` 与 `/api/community/*`。

## 2. 10 分钟交接流程

1. **看现场**：`git status --short`、`git branch --show-current`、`git log -5 --oneline`。工作区有未提交改动先弄清归属，不要覆盖。
2. **读文档**（按任务取舍）：
   - 任何任务：本文件 + [ARCHITECTURE.md](./ARCHITECTURE.md) 的目录/数据模型/安全不变量；
   - 接口/后端：[API.md](./API.md) + [BACKEND-STANDARDS.md](./BACKEND-STANDARDS.md) + AGENTS 5/8/10 节；
   - 前端/样式：[DESIGN-SYSTEM.md](./DESIGN-SYSTEM.md) + AGENTS 6/7 节；
   - 用户可见行为：`lib/docs/HELP.md`、`lib/docs/HELP-ADMIN.md`、`使用文档.md`、`README.md`。
3. **找运行实例**：先探测实际端口/进程（不能假设永远 8788）；本机可能有多个测试临时服务和真实服务并存。看 `GET /api/auth/config` 是否 200，不要直接杀无关进程。
4. **定位**：先用 `grep`/`glob` 找函数和模板，再读上下文；不要凭文件名猜行为。参考下方“代码地图”。
5. **设计最小改动**：确认是否同时影响 Mongo/文件模式、账号隔离、超管审计、导出导入、帮助、前端缓存。
6. **验证**：`npm run test:backend` / `npm run test:web` / `npm run test:e2e`（按改动范围取）→ `npm run typecheck`、`npm run build:web`（改了 `web/` 或 `public/core/`）→ 重启后端（改了 server/lib）→ 真实 API/浏览器操作 → 检查 console → 核对测试数据后清理。
7. **同步文档**：按 AGENTS 第 10 节“文档同步矩阵”和本文件第 10 节。
8. **交付**：按仓库惯例提交到当前正确分支并 push（通常 main；不要 force push）；说清楚改了什么、怎么验证、用户要刷新还是重启。

## 3. 启动、环境与安全边界

- 默认（G 盘主副本）：先启动 MongoDB（`G:\dev-tools\mongo\start-mongo.ps1`，数据目录 `G:\dev-tools\mongo\prod-data`，27017），再在 `cuoti-web/` 运行 `start-java.ps1` → `http://127.0.0.1:8080`（`/app/` Vue、`/` 旧版页面）。旧版 Node 回退：`node server.js` 默认 `127.0.0.1:8787`，或 `start-cuoti.ps1 -Port 8788`（加载 `.env`、准备 MongoDB、启动 `start-lan.ps1` 并打开浏览器）。自动化/测试时不要运行“打开浏览器”的脚本；按现有进程/端口探测后决定是否重启。
- `.env` 仅保存 `CUOTI_*` / `MONGODB_*`。本机 `.env` 的 `MONGODB_URI` 可能为空，实际 Mongo 配置看 `~/.cuoti-system/mongo.json`（`uri`/`db`）。生产账号密码、Mongo 连接串、API Key 都不打印。
- `CUOTI_MONGO_AUTOSYNC=0` 可禁止空库自动从文件同步；自动化脚本、种子脚本和临时库测试都应设置它。
- 只读探测优先：
  - `GET /api/auth/config`（服务是否活着、是否需要账号）
  - `GET /api/account`（当前登录信息；未登录 401）
  - `GET /api/dashboard`、`GET /api/settings/ai`、`GET /api/mongo/status`（需登录时带 Cookie）
- 生产真实数据不要用于试错。自动化测试已经用独立临时 MongoDB 库/临时端口/临时 `CUOTI_HOME`；`npm run test:backend` 在无 MongoDB 时部分测试会 skip，`test:e2e` 需要本地 MongoDB 且端口 8791 空闲；结束会删临时库和临时目录。测试脚本不要指向真实库。
- Windows 本机 Node 不在 PATH 时，DSH 环境下通常是 `C:\Users\zqz06\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe`；通用仓库文档里不写死该路径。
- 禁止：运行 `POST /api/mongo/sync`（尤其 `force`）、对真实账号执行注销/批量注销、打印 `.env`/API Key/真实学生姓名、提交 `data/`、`node_modules/`、`.env`、临时脚本或截图。

## 4. 代码地图（任务 → 落点）

| 任务 | 先看/改 | 备注 |
|---|---|---|
| 加/改 API | `server.js` 的路由链（鉴权后、静态兜底前）、业务 `lib/*.js`、`API.md` | 权限检查放在读请求体前；响应/错误格式见 BACKEND-STANDARDS |
| 账号/登录/验证码/审批/资料 | `lib/accounts.js`，`server.js` 账号路由 | 别直接改 `users` 旁路公开函数；`accountId` ≠ 内部 `id`（ownerId） |
| 工作区/数据模型/迁移 | `lib/mongo-store.js`、`lib/workspace.js` | owner 隔离；Mongo vs 文件双路径都要检查；迁移要幂等 |
| 题卡/同类型题 | `mongoSaveCard`/`mongoUpdateCard`、`mongoSaveSimilarItems`、`lib/similar.js`、`lib/tags.js` | 同类型题 `type:'similar'`，`relatedWrongIds` 多对多；`dedupeKey` 去重 |
| 组卷/报告/画像 | `mongoSavePaper`/`mongoRecordPaperResults`/`mongoSaveReport`/`mongoSaveProfileAnalysis`；前端 `report*`、`compose*` | 报告使用 `documents(type:'学习报告')`；画像每次追加历史 |
| 导入导出 | `lib/data-transfer.js` 的 `exportCatalog`/`buildExportPackage`/`previewImportPackage`/`importExportPackage`；`server.js` 导入导出路由；前端 `dataExport` 状态/函数（旧版） | 改格式要兼容 v1、更新 `API.md`/帮助，并考虑 `feature/community` 同步；后台 `data-export` 任务也走 `buildExportPackage` |
| 后台任务/队列 | `lib/job-queue.js`、`server.js` 的 `/api/jobs` 路由与启动段 `createJobQueue`/handler、`web/src/views/TasksView.vue`、`API.md`“后台任务” | 任务按 `ownerId` 隔离；改任务类型同时改路由校验、handler、前端 `jobTypeLabel` 和测试；`tests/backend/job-queue.test.mjs`、`jobs-api.test.mjs` 覆盖 |
| 新版前端（Vue 3 + TS） | `web/src/`：`App.vue`、`router.ts`、`api/client.ts`、`views/*.vue`、`lib/*.ts`；样式补充 `web/src/styles/app.css`；共用纯函数 `public/core/*.js` | 改完运行 `npm run typecheck`、`npm run build:web`；`public/app/` 是构建产物也要提交；未迁移页面继续回旧版 `/` |
| 数据审计/注销归档 | `lib/data-audit.js`、`server.js` 超管 audit 路由、前端 `audit*` 函数 | 只读审计、脱敏、不混合归档到工作区；快照分区已删除 |
| AI 配置/提示词/分析 | `lib/ai-config.js`、`lib/analysis-prompts.js`、`lib/analysis.js`、`lib/intake.js` | 六个场景 ID/默认项冻结；API Key 不回前端；前端预览再应用 |
| 帮助中心 | `lib/docs/HELP.md`、`lib/docs/HELP-ADMIN.md`、`lib/data.js` 的 `helpDocs`、前端帮助渲染 | 只认 `##`，不支持表格/嵌套列表/链接；修改后 `/api/help` 验证 |
| 旧版前端页面/交互 | `public/app.js` 的 `state`、`render()`、`*Html()`、事件委托；`public/index.html` | 不要恢复已删除入口；弹窗用 `modalRoot`/确认框用 `confirm-root`；`app.js` 是 ES Module，顶部 import `public/core/` |
| 样式/设计 token | `public/styles.css` 顶部 token + 后置覆盖规则；[DESIGN-SYSTEM.md](./DESIGN-SYSTEM.md) | 颜色用语义 token；不要新增第二套主题变量；改 public 升 SW 版本 |
| 社区 | 切到 `feature/community` 后看 `lib/community.js`、该分支 AGENTS/API/样式 | 不要带回 main；主分支不提供社区路由 |

### 后端关键流程速记

- 启动：`initMongo()`（连接/索引/迁移/可选自动同步）→ `initAccounts()`（账号迁移/首管理员）→ 监听端口。
- 请求：免登录入口 → `sessionUser` 校验 Cookie → `enterWorkspace(user.id)` → 路由 → 业务模块 → `{ok,data}` 或二进制；最外层 catch 统一 `{ok:false,error}`。
- 工作区数据：优先走 `workspaceCollection()`/store 函数；审计/归档/transfer 是显式跨 owner 的例外；`ownerId` 不返回给浏览器。
- AI 请求：`runAnalysis()` → `aiConfig()`/`promptSettings()` → `buildAnalysisMessages()` → 上游 `/chat/completions` → JSON 解析 → 错误包装。`/api/analyze` 本地草稿可 200 带 `aiError`。
- 导出 v2：学生选择自动关联 cards + 结构化 papers/reports/profiles/其他 documents/imported-files + 附带 PDF；导入重映射题卡引用、替换姓名、保留旧 v1 兼容；预览 token 绑定账号、30 分钟过期、导入 `exportId` 防重。
- 后台任务：`POST /api/jobs` → `enqueue` 写 `generation_jobs(queued)` → 启动后的队列 `tick()` 原子 `claimNext()`（并发上限默认 2）→ handler 返回 buffer → 写 GridFS `job_files` → 任务 `succeeded` + `result.downloadUrl`；完成/取消/失败/重试均按 ownerId 隔离，错误脱敏后保存。
- 审计归档：注销先 `archiveAndDeleteWorkspace` 到 `data_audits`/`data_audit_records` 再删工作区/账号；不会把归档混回工作区；`snapshots` 是已移除功能的历史集合，不读不展示。

## 5. 常见任务的改动配方

### 5.1 新增/修改 API

1. 在 `server.js` 的 `http.createServer` 中按 `req.method` + `url.pathname` 加分支，放在鉴权/超管校验之后、静态文件兜底之前。
2. 登录：`const current = await sessionUser(req); if (!current) return json(res, 401, {ok:false,error:'需要登录'})`。超管接口先检查 `current.role === 'super_admin'` 再读 body。
3. 复杂逻辑放 `lib/<feature>.js` 导出 async 函数；路由只读参数/调函数/写响应。
4. 响应想清楚成功/失败/状态码；新增字段写进 `API.md`；不要破坏历史扁平返回（`/api/analysis` 等）。
5. 更新 `API.md`、相关帮助/使用文档；验证未登录、普通用户、超管、错误参数、真实成功路径。

### 5.2 前端页面/交互

先判断改哪套前端：总览/学生/题库（只读）/后台任务/AI 设置已迁移到 Vue 3（`web/src/views/`，访问 `/app/`）；其余页面（录入、组卷、报告、导入导出、账号管理、数据审计）仍在旧版 `public/app.js`（访问 `/`）。只改共用规则/纯函数时改 `public/core/*.js`，它同时影响两套界面，改完要重新构建 Vue（`npm run build:web`）。

**新版（Vue 3 + TS）**

1. `web/src/App.vue` 是侧栏/顶栏外壳；`web/src/router.ts` 定义 hash 路由与标题；`web/src/api/client.ts` 统一 `apiGet/apiSend`（JSON、错误包装、401 跳 `/login`）。
2. 新视图在 `web/src/views/XxxView.vue`：加载/错误/空态、刷新（外壳用 `refreshKey` 重挂载 RouterView）、筛选、窄屏都要处理；复用 `public/styles.css` 的 `cuoti-*` 类，补充样式放 `web/src/styles/app.css`，颜色只用 canonical token。
3. 动态文本用 Vue 插值（自动转义），不要 `v-html` 拼接用户内容。
4. 回到旧版用普通 `<a href="/">`（整页导航，不是 RouterLink）。
5. 测试：纯逻辑放 `web/src/lib/*.ts` 并在 `tests/frontend/*.test.ts` 覆盖；组件测试用 `@vue/test-utils` + happy-dom；页面流程补 `tests/e2e/app.spec.ts`。
6. 运行 `npm run typecheck`、`npm run build:web`（产物 `public/app/` 要提交）；只改 `web/` 不需要递增旧版 SW 版本。

**旧版（原生 JS）**

1. 看 `public/index.html` 侧栏/顶栏结构 + `public/app.js` 的 `state`、`render()`、路由、`load*()`、事件委托。
2. 新视图要处理：`state.view`、侧栏激活/折叠态、加载/错误/空态、返回/刷新按钮、移动端/窄屏；用户文案用中文。
3. 可复用现有 `cuoti-*` 组件类；不要另起一套视觉语言。
4. 动态文本用 `esc()`；删除/危险操作走 `openConfirmDialog`（禁用 `confirm/alert/prompt`）；输入时不整页重绘丢焦点。
5. 改 `public/` 必需递增 `public/sw.js` 中 `CACHE` 版本（主/社区分支各保持自己的版本序列）；硬刷新验证 console 无异常。
6. 用户可见流程同步 `lib/docs/HELP.md`、`使用文档.md`、`README.md`（按影响）。

### 5.3 数据字段/迁移

- 只加字段时先确认已有记录默认/兼容；迁移必须幂等（参考 `migrateEmbeddedSimilars`、`backfillProfileAnalysisTitles`），不要写一次性清空。
- 修改题卡/报告/组卷 schema 时检查：Mongo store、文件模式（如适用）、审计详情、导出/导入 v2（含旧包兼容）、help/API。
- 不要改 `ownerId`/`_id` 来做复制；复制走 export/import 或 `transferExportToAccount`。
- 改数据前先只读探测；测试对象用完清理。不要运行 `sync force` 或直接删除真实用户数据。

### 5.4 改导入导出

- 当前实现见 ARCHITECTURE 5.3 / API.md 导入导出；`buildExportPackage` 的 `selection` 对 `includeStudent*`、`expandLinkedSimilar` 有默认/兼容语义；`previewImportPackage` 返回分组；`importExportPackage` 负责 v1/v2 reading、映射/重命名/合并。
- 新增包内 JSON 文件时同时处理：manifest、预览返回、UI 选择、确认 selection、导入恢复、旧包缺失文件默认空数组、帮助/API、回归测试。
- **不要回退**当前已完成的行为：选择学生导出要包含全部关联资料；v2 结构化 papers/reports 可编辑还原；旧 v1/单独 PDF-only 仍可导入只读 PDF；同名改名/引用重映射/导出防重/审计日志。
- 未来需求（尚未实现）见第 8 节，别误以为已经做了。

### 5.5 改 AI 配置/提示词

- 先读 AGENTS 5.3–5.4；6 个场景 ID、6 个默认标准、默认大纲 `default` 都有冻结/只读约束。
- 每账号配置文件用 `currentOwnerId()` 选文件；不要把密钥写入 Mongo/文档/日志；公开接口只给 `hasKey`。
- 新场景需同步 `SCENARIO_IDS`、默认标准/场景、前后端列表、帮助文档；无必要不要新增。
- 提示词/标准编辑走既有接口，不要恢复“最终提示词单独编辑框/保存为大纲”等旧 UI。

### 5.6 样式/主题/缓存

- 颜色/字号/组件使用 DESIGN-SYSTEM 的语义 token；`public/styles.css` 顶部是唯一 canonical token 区，不追加第二套变量。
- `styles.css` 的后置覆盖很重：改前搜索同名选择器；先追加小块覆盖或复用类，避免大范围重排；改后用真实浏览器看浅/深主题和窄屏。
- `public/` 改动递增 `public/sw.js` 的 `sw` 版本；只改 `lib/docs/HELP.md` 不用 bump。

### 5.7 后台任务/队列

- 新任务类型：`lib/job-queue.js` 的 `registerHandler(type, handler)`，然后在 `server.js` 启动段注册；handler 接收 `{job, updateProgress}`，返回 `{buffer, filename, contentType, meta?}`（meta 仅保存在结果里，不返回给前端）。
- 创建接口在 `server.js` 的 `POST /api/jobs` 里按白名单校验 payload；新类型要加分支并同步 `web/src/lib/job-utils.ts` 的 `jobTypeLabel`、`API.md` 和测试。
- 队列保证：`enqueue` 只在已 `start()` 时立即触发 `tick()`，否则等待轮询；`claimNext` 用 `findOneAndUpdate` 原子领取；`recoverStale` 按 `lockedAt` 回收超时任务，`cleanupExpired` 按 `expiresAt` 删除任务及 GridFS 文件。改这些行为要跑 `tests/backend/job-queue.test.mjs`。
- 任务结果文件只通过 `/api/jobs/:id/download` 下载，且必须 `ownerId` 匹配；不要把 GridFS fileId 暴露成通用下载入口。任务 payload 可能包含题卡/学生内容：成功后会被清空，失败保留到过期，不返回给前端。
- 环境变量：`CUOTI_JOB_CONCURRENCY`（默认 2）、`CUOTI_JOB_POLL_MS`（默认 1000）。

## 6. 验证流程（自动化测试 + 手工验证）

先看是否能用仓库脚本（需要 Node 与 npm；本机无 npm 时用 DSH 运行时，见第 3 节）：

1. **静态检查**：`node --check server.js`、`node --check public/app.js`、`node --check lib/job-queue.js`、`node --check public/core/*.js`；Git Bash 下展开 glob。
2. **后端测试**：`npm run test:backend`（`node --test "tests/backend/*.test.mjs"`）。`pure.test.mjs` 纯函数；`job-queue.test.mjs` 队列语义（需要 MongoDB，连不上会 skip）；`jobs-api.test.mjs` 启动临时 server + 临时 Mongo 库 + 临时 `CUOTI_HOME`，真实创建 PDF 与数据导出任务并校验下载、参数校验、冲突状态，**需要本机 Edge/Chrome**，耗时约 2–5 秒，结束自动删库。
3. **前端单元/组件测试**：`npm run test:web`（Vitest + happy-dom；`tests/frontend/`）。覆盖 `web/src/lib/core` 的标签/题库、`web/src/lib/*` 与 Vue 组件。
4. **类型检查与构建**：`npm run typecheck`（vue-tsc 检查 `web/tsconfig.json`）、`npm run build:web`（输出 `public/app/`，要提交）。只改 `web/` 或 `public/core/` 时必做。
5. **端到端测试**：`npm run test:e2e`（Playwright，`channel: 'msedge'` 用本机 Edge；WebServer 由配置启动在 8791，临时库 `cuoti_e2e`、临时 `CUOTI_HOME=tests/e2e/.tmp-e2e-home`，`global-setup/teardown` 负责清库与清理目录）。覆盖旧版首页启动与跳转、Vue 总览/学生/题库筛选/主题切换、提交数据导出并等待 PDF 与 ZIP 任务完成、真实点击下载。需要本地 MongoDB 在 27017；如果改了端口/DB 用 `CUOTI_E2E_PORT`、`CUOTI_E2E_DB`、`MONGODB_URI`。测试结束 `test-results/` 与临时目录已 gitignore。
6. **真实浏览器手工验证**（测试之外仍要做）：确认实际端口与 `/api/auth/config`；新版进入 `/app/`，旧版进入 `/`；用户可见流程在浅/深主题、窄屏下点一遍；console 应 0 未捕获异常。
7. **数据安全**：只使用测试学生/测试账号/临时 Mongo 库；完成后清理测试对象，确认真实学生/题卡数量未变。不要测注销/force sync。
8. **文档验证**：Markdown 相对链接存在；改帮助后 `GET /api/help` 内容含新标题；不要在帮助中写表格/嵌套列表/可跳转链接。
9. **CI / 依赖说明**：GitHub Actions 工作流模板在 `cuoti-web/ci/github-actions.yml`（复制到仓库根 `.github/workflows/ci.yml` 才生效）：`static`（typecheck + test:web + build:web + 构建产物一致性）、`backend`（MongoDB service + Playwright Chromium 设为 `CUOTI_CHROME` 后 `mvn test`）、`e2e`（MongoDB + 先 `mvn -DskipTests package` 构建 Java jar，再以 `CUOTI_E2E_CHANNEL=chromium` 跑 `test:e2e`）。**尚未启用/首跑**：当前 GitHub OAuth 令牌只有 `repo/gist/read:org`，缺少 `workflow` scope，推送 workflow 文件会被拒绝；用有 `workflow` 权限的凭据或 GitHub 网页添加后再验证。本机默认仍用 Edge（`msedge` channel），不下载 Chromium。`npm audit --omit=dev` 为 0（已把 mongodb 升到 `^8.0.0` 修复驱动 critical）；完整 `npm audit` 仍有 5 个 moderate，来自 dev 工具链的 glob/minimatch，不要用 `--force` 盲目修复。
10. **种子数据（学习/演示用）**：`npm run seed:dev`（`node scripts/dev-seed.mjs --reset`）只写 `cuoti_seed_*` / `cuoti_test_*` / `cuoti_dev_*` 测试库与临时 `CUOTI_HOME`（默认系统临时目录 `cuoti-seed-home`）；默认建 2 名学生、4 道错题、1 道同类型题、1 份组卷与 1 份学习报告（owner `local`）。`npm run seed:drop` 清库；`CUOTI_SEED_DB` 可改库名（必须匹配安全前缀，否则拒绝执行）、`CUOTI_SEED_HOME` 可改临时目录。脚本结束会打印启动临时演示服务的命令（`node server.js` + 临时 `CUOTI_HOME`，不要加载真实 `.env`/不要设 `CUOTI_PASSWORD`）。测试：`tests/backend/dev-seed.test.mjs`（真实临时库写入、重置幂等、非法库名拒绝、清理）。

## 7. 必须保持的约定（快速索引）

详细版本在 AGENTS 第 7 节；接手时至少记住：

- 页面名在顶栏，不在内容区重复大标题；侧栏二级导航默认全部收起，一次只展开一组。
- 题库 = 错题 + 同类型题；状态只有“待分析 / 已分析”；状态/复习次数在开启改动后才可编辑。
- AI 结果预览后再应用（报告例外）；模型错误走 `model-errors` 中文包装；不泄露密钥。
- 删除/危险操作必须页面内确认；禁止原生弹窗；按钮处理中禁用。
- 学习报告结果内联在生成页右侧；报告历史查看为只读弹窗，修改/导出/删除在列表或编辑流程。
- 学生画像分析每次 AI 生成追加历史，不覆盖；自定义标题不自动改。
- 标签每项 ≤7 字，最多 20 项（`normalizeTags`）。
- `public/` 壳改动递增 `sw.js` 版本。
- 文档同步矩阵见 AGENTS 10；架构改动同时更新本文件/ARCHITECTURE.md。

## 8. 当前未完成需求（截至 2026-12-30，尚未写代码）

上一轮用户提出、但当前 `main`（`3bb78ca`）**没有实现**的需求；下一次 AI 开发前先与用户确认范围/验收，不要声称已做：

1. 导入导出按学生/题目/组卷/报告四类拆开，各自独立校验；导出包加明显类型前缀；学生包只能从学生入口导入、组卷包只能从组卷入口导入，跨类型要拒绝（需要统一校验层，含旧 v1 兼容策略）。
2. 四个导入区各自设计独立模态框，不共用现在同一个导入预览弹窗；导入内容可逐项点开查看完整详情（题卡/组卷/报告等具体内容）。
3. 导航/布局：导入导出放到“AI 设置”上方；个人资料从侧栏移到右上角“帮助”右侧，用适当大小的头像入口；个人资料页右侧仍有空白；AI 设置页下方（截图中左右两栏底部）存在未对齐，需要修。
4. 所有 UI/行为改动要同步帮助、使用文档、README、API（如涉及）与 SW 版本；并考虑同步到 `feature/community` 分支。

实现后请删除/更新本节，并在 ARCHITECTURE 9 节同步状态。

## 9. 常见误解与坑

- **“快照”**：功能已删（`snapshots` 遗留数据仅保留处理逻辑）；但学生画像分析的 `snapshot` 字段仍然存在，与快照功能无关。不要重新加回数据审计快照分区。
- **`.env` 的 `MONGODB_URI=` 可能为空**：lib 会回退 `~/.cuoti-system/mongo.json`；写自动化脚本时不要用空 env 覆盖真实本地配置。
- **`initMongo()` 可能在空库自动执行 `syncFromFiles()`**：用临时库时设 `CUOTI_MONGO_AUTOSYNC=0`；真实环境绝不随便跑 force sync。
- **`ownerId` 与 `accountId` 不同**：路由里用 `current.id`/owner 隔离；展示数字账号 ID 用 `accountId`。
- **`student` 是姓名关联**：改名/导入同名时要同步题卡、组卷、报告、画像和文档；复制数据走导入/转移。
- **`main` 与 `feature/community` 不同**：社区功能只在 feature 分支；改公共功能要检查是否两个分支都要同步、分别验证。
- **前端现在是双轨**：旧版 `public/app.js` 已转为 ES Module（顶部 import `public/core/*.js`），必须经服务访问 `/`，不能再按“单文件经典脚本”改；新版是 `web/` 的 Vue 3 + TS + Vite，构建产物在 `public/app/`（不要手改构建产物，改 `web/src/` 后运行 `npm run build:web` 并提交）。不要再新增第三套前端。`public/core/*.js` 是两套界面共用规则，改完两套都要回归。
- **不要只跑语法检查就交付**：接口/浏览器实际验证是 AGENTS 的必需步骤。
- **本地测试脚本未跟踪**：`_mongo-build/` 内的临时 API/UI 测试和截图可能来自上一轮；不可提交，也不代表新环境一定有。

## 10. 交付清单与汇报模板

```text
本次改动：
- [文件/模块] ...
- [文件/模块] ...

验证：
- 分支 / 提交：
- 语法检查 / 类型检查 / 构建：...
- `npm run test:backend`：...；`npm run test:web`：...；`npm run test:e2e`：...
- API/浏览器：...（测试账号/临时库，是否清理）
- 文档同步：...

用户操作：
- 前端硬刷新（Ctrl+F5）；后端已重启（端口 ...）/无需重启
- 遗留或未完成事项：...
```

提交：通常验证后提交并 push 当前正确分支；提交信息英文 `type: summary`；不 force push。不要提交 `.env`、`data/`、`node_modules/`、`_mongo-build/`、真实用户数据或测试输出。

## 11. 文档地图

- [ARCHITECTURE.md](./ARCHITECTURE.md)：系统边界、模块/数据模型、流程、安全不变量、已知限制、改动落点。
- [ROADMAP.md](./ROADMAP.md)：分阶段路线图（CI、并发保护、页面迁移顺序、图片存储治理、规模化触发条件）；开始一个阶段前先看它的状态与验收。
- [JAVA-MIGRATION.md](./JAVA-MIGRATION.md)：后端 Java/Spring Boot 迁移的权威文档（当前进度以它和 `backend-java/` 为准）；IDEA 运行说明见 `backend-java/README.md`。
- [AGENTS.md](./AGENTS.md)：最详细的开发交接总览、交互约定、验证/交付要求（权威）。
- [BACKEND-STANDARDS.md](./BACKEND-STANDARDS.md)：后端书写/接口/审计/导入导出标准。
- [DESIGN-SYSTEM.md](./DESIGN-SYSTEM.md)：前端视觉/组件/样式标准。
- [API.md](./API.md)：HTTP 接口索引；[README.md](./README.md)、[使用文档.md](./使用文档.md)：功能/使用；[lib/docs/HELP.md](./lib/docs/HELP.md)、[lib/docs/HELP-ADMIN.md](./lib/docs/HELP-ADMIN.md)：应用内帮助。
- [CLOUD.md](./CLOUD.md)：部署/备份；本文件与 ARCHITECTURE 用来降低 AI 接手成本，先读它们再看细节。
