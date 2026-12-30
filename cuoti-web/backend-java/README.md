# cuoti-web 后端（Java / Spring Boot）

> **迁移完成状态（2026-12-30）**：Node 后端（`server.js`、`lib/`、`tests/backend`、旧启动脚本、Node Docker 配置）与旧版 `public/` 页面（`index.html`、`app.js`、登录注册页、`core/`）已删除。当前唯一后端为 Java（`backend-java/`，Spring Boot 3 + MongoDB），唯一前端为 Vue 3 + TypeScript（`web/`，构建到 `public/app/`，访问 `/app/`）；`Dockerfile`、`docker-compose.yml`、`Caddyfile` 均指向 Java 服务，`Caddyfile.hybrid`/`start-cuoti.*`/`npm run seed:dev` 等已不存在。下文如出现 Node 后端、旧版 `/` 页面、混合切流、`public/core` 等描述，均为迁移前的历史说明，不再适用；运行方式以 `README.md` / `backend-java/README.md` / `web/README.md` 为准。

这是 cuoti-web 后端的 **Java 迁移工程**。前端仍是 `web/` 下的 Vue 3 + TypeScript（构建到 `../public/app/`）；旧的 Node 后端（`../server.js` + `../lib/`）在迁移期间保留，可随时回退。完整迁移路线、兼容契约与未完成清单见 [../JAVA-MIGRATION.md](../JAVA-MIGRATION.md)。

## 在 IDEA 中打开

1. `File → Open` 选择本目录的 `pom.xml`，以 **Maven 项目**打开。
2. Project SDK 选 **JDK 17+**（本机用 Temurin 21 验证），Language level 17。
3. 运行 `com.cuoti.web.CuotiApplication`，Working directory 保持 `cuoti-web/backend-java`（`public/` 默认从 `../public` 读取）。
4. 运行测试：在 `src/test/java` 右键 Run，或命令行 `mvn test`。测试使用临时 MongoDB 库与临时 `CUOTI_HOME`；MongoDB 不可达时集成测试会自动跳过。

## 命令行

```powershell
mvn test                 # 兼容性/提示词单测 + 真实 Mongo 集成测试（63 项）
mvn spring-boot:run      # 启动，默认 http://127.0.0.1:8080
mvn -DskipTests package  # 产出 target/cuoti-web-server-0.1.0-SNAPSHOT.jar
java -jar target/cuoti-web-server-0.1.0-SNAPSHOT.jar
```

从仓库根目录启动（同时托管 `/` 与 `/app/`）：`.\start-java.ps1`（默认 8080，可 `-Port`、`-RebuildWeb`），或运行 `start-java.cmd`（内部用 `powershell -ExecutionPolicy Bypass` 调同一脚本，不受本机执行策略影响）。如果直接运行 `.ps1` 提示“在此系统上禁止运行脚本”，先执行 `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` 再重试。本机 MongoDB 已迁到 `G:\dev-tools\mongo`：数据库没在运行时先执行 `G:\dev-tools\mongo\start-mongo.ps1`（127.0.0.1:27017，数据目录 `G:\dev-tools\mongo\prod-data`），再启动 Java。

## 配置（与 Node 后端共用同一份配置口径）

| 变量 / 文件 | 说明 |
|---|---|
| `CUOTI_HOME`（默认 `~/.cuoti-system`） | 读取 `config.json`（`root`）与 `mongo.json`（`uri`、`db`）；后续 AI 设置也放在这里 |
| `MONGODB_URI` / `MONGODB_DB` | 覆盖 `mongo.json` 的连接串与库名 |
| `CUOTI_WEB_PORT` | 服务端口，默认 `8080`（Node 默认 8787；并行联调请用不同端口） |
| `CUOTI_WEB_HOST` | 目前 Spring 默认绑定所有地址；生产请通过反代/防火墙限制 |
| `CUOTI_SESSION_SECRET` | 会话 HMAC 密钥。**与 Node 使用相同值时两端可共用登录 cookie**；不设置则每次启动随机 |
| `CUOTI_PASSWORD` / `CUOTI_USERNAME` | 空库且提供密码时初始化超级管理员（与 Node `initAccounts` 行为一致） |
| `CUOTI_REGISTRATION_MODE` | `approval`（默认）/`open`/`disabled`，当前只反映在 `/api/auth/config` |
| `CUOTI_SECURE_COOKIE=1` | 会话 cookie 加 `Secure`（HTTPS 部署） |
| `CUOTI_PUBLIC_DIR` | 静态资源目录，默认 `../public` |
| `CUOTI_SMTP_HOST` / `CUOTI_SMTP_PORT` / `CUOTI_SMTP_USER` / `CUOTI_SMTP_PASS` / `CUOTI_SMTP_FROM` / `CUOTI_SMTP_SECURE` / `CUOTI_SMTP_STARTTLS` / `CUOTI_SMTP_TLS_INSECURE` / `CUOTI_SMTP_TIMEOUT_MS` | 注册/登录/改密/找回密码的邮箱验证码发送（与 Node `lib/notify.js` 同一组配置；端口默认 465/587、SECURE 默认按端口、STARTTLS 默认开启、FROM 支持 `名字 <地址>`）。未配置或缺少密码时 `emailConfigured=false`，`/api/auth/config` 的 `registrationEnabled=false`，注册与验证码接口返回 503。`/api/account` 的 `notification.emailConfigured` 同步反映 |
| `CUOTI_AI_SETTINGS_FILE` | 每账号 AI 设置的基础路径，默认 `CUOTI_HOME/ai-settings.json`（实际写入同目录下 `ai-settings-accounts/<ownerId>.json`） |
| `CUOTI_AI_BASE_URL` / `CUOTI_AI_API_KEY` / `CUOTI_AI_MODEL` | 环境变量模型配置（只对当前超级管理员；无账号时为 `local` 可见，与 Node 类似） |
| `CUOTI_JOB_CONCURRENCY` / `CUOTI_JOB_POLL_MS` | 后台任务并发数（默认 2）与轮询间隔（默认 1000ms，最小 100ms）；测试可用 Spring 属性 `cuoti.job-concurrency` / `cuoti.job-poll-ms` 覆盖 |
| `CUOTI_JOB_LEASE_MS` / `CUOTI_JOB_RETENTION_MS` / `CUOTI_JOB_MAX_ATTEMPTS` | 任务租约（默认 10 分钟）、结果保留（默认 7 天）、最大尝试次数（默认 2）；对应 Spring 属性 `cuoti.job-lease-ms` 等 |
| `CUOTI_JOB_WORKER` | 设为 `0`/`false`/`off` 时只初始化任务队列、提供 `/api/jobs` 接口但不领取任务（混合切流阶段 A 让 Node 继续执行任务）；默认开启；Spring 属性 `cuoti.job-worker` |
| `CUOTI_PDF_CONCURRENCY` | 同时打印 PDF 的浏览器上限（默认 2）；Spring 属性 `cuoti.pdf-concurrency` |
| `CUOTI_CHROME` / `CUOTI_EDGE` | 指定用于打印 PDF 的 Chrome/Edge 可执行文件；不设置时自动查找 Windows Edge 或 Linux chromium/google-chrome |
| `CUOTI_NO_SANDBOX=1` | 额外给浏览器加 `--disable-dev-shm-usage`（Linux 总是加）；Java 版在所有平台都会带 `--no-sandbox`，见下方注意 |

## 当前已实现（Phase J1 + J2 + J3 + J4 部分）

- `GET /api/health`、`GET /healthz`（`jobQueueReady` 反映真实任务队列状态）
- `GET /api/auth/config`、`POST /api/login`、`GET /api/account`、`GET/POST /api/logout`、`GET /logout`
- `GET /api/mongo/status`（含 `lastSync`）、`POST /api/mongo/sync`（文件题库 → MongoDB 同步；账号模式下仅超管，已有题卡需 `?force=1`；返回 `{cards, students}`；只在显式调用时执行，不做启动自动导入）、`GET /api/dashboard`
- `GET/POST /api/settings/ai`、`/api/settings/ai/activate`、`/api/settings/ai/delete`、`/api/settings/ai/standards`、`/api/settings/ai/standards/restore-defaults`、`/api/settings/ai/scenario-default`、`/api/settings/ai/templates`、`/api/settings/ai/prompts`、`/api/settings/ai/test`、`/api/settings/ai/outlines/default/{delete,restore}`（与 Node 同一份 AI 设置 JSON 文件，API Key 不回显）
- 后台任务：`GET/POST /api/jobs`（POST 返回 202）、`GET /api/jobs/{id}`、`GET /api/jobs/{id}/download`、`POST /api/jobs/{id}/cancel`、`POST /api/jobs/{id}/retry`。队列使用与 Node 相同的 MongoDB `generation_jobs` + GridFS `job_files`：原子领取、并发、进度、租约恢复、过期清理、失败重试、错误脱敏。内置任务类型：
  - `pdf`：`payload { html, filename }` → 无头 Edge/Chrome 生成 PDF（30s 超时）；
  - `data-export`：`payload { studentIds, cardIds, paperIds, reportIds, fields, privacy, includeStudent* }` → 生成 `cuoti-export` v2 ZIP（学生/题卡/组卷/报告混选、自定义字段、匿名/隐藏隐私；学生范围带出关联题卡/同类题/画像/组卷/报告/文档/导入文件并附组卷与报告 PDF），写入 `data_exports` 与 `data_audit_log`。
- `GET /api/data/export/catalog`：后台任务页的学生/资料目录（字段清单来自 `export-field-groups.json`）。
- 分类数据：`GET /api/taxonomy`（年级、30 个专题及知识点/常见错误、错因、难度、状态、`aiEnabled`；资源来自 Node `lib/taxonomy.json`）。
- 学生：`POST /api/students`（新增，重名 409）、`PATCH /api/student`（改当前年级）。
- 题卡：`POST /api/cards`、`GET /api/card`、`PATCH /api/card`、`POST /api/card/review`、`GET /api/asset`（前者含 Markdown 正文模板/标签规范化/默认值/同类型题摘要；`PATCH` 含 `拓展` 归并、同类型题正文重建、`relatedWrongIds` 校验；复习次数不小于 0 并同步 `meta.review_count`）。
- 组卷：`GET /api/papers`、`POST /api/paper`、`DELETE /api/paper?path=`、`POST /api/paper/result`（记录结果并使题卡复习次数 +1）。
- 学习报告/文档：`GET/POST/DELETE /api/reports/saved`、`GET /api/documents`、`GET /api/reports/weekly`、`GET /api/reports/profile`。
- 同步 PDF：`POST /api/export/pdf`。
- AI 分析：`GET /api/analysis/scenarios`、`POST /api/analysis`（返回扁平 `{ok,scenario,mode,model,data}`；按 `configId`/激活配置选模型，120s 超时，`CUOTI_AI_CONCURRENCY` 并发上限，提示词/标准/大纲/图片拼装，中文错误包装与脱敏）。
- 录入草稿：`POST /api/analyze`（配置多模态模型时调 AI；失败/未配置且题面有文字时回退本地规则草稿并带 `aiError`；只有图片必须有模型）。
- 同类型题：`POST /api/similar/find`（AI 找同类型题并规范化）、`POST /api/similar/save`（Markdown 图片抽取、SHA-1 去重键、重复只合并关联错题、写入 similar 文档）、`POST /api/similar/analyze`（已有同类型题或草稿的普通题目分析）。
- 学生画像历史：`GET/POST/PATCH/DELETE /api/students/profile-analyses`（默认标题「日期 · 置信度 · 学生姓名」、自定义标题保护、改内容重算标题、启动回填旧默认标题）。
- 应用内帮助：`GET /api/help`（普通用户：内置完整说明 + 根目录可选标准/手册；超级管理员：管理员帮助；文档资源由 `npm run java:sync-help` 同步）。
- 旧版同步导出/历史：`POST /api/data/export`（按学生完整资料包；只选 `paperIds`/`reportIds` 时为 PDF-only 包）、`POST /api/data/export/profiles`（`cuoti-profile-export` v1）、`GET /api/data/export/history`、`GET /api/data/import/history`、`GET /api/imported-files/{id}`（inline PDF 下载）。
- 数据导入还原：`POST /api/data/import/preview`（原始 ZIP → 预览 + 30 分钟 token）、`POST /api/data/import/confirm`（token + 选择 + fileName）、`POST /api/data/import`（直接导入）；学生重名自动改名并深层替换姓名，题卡/组卷/报告/文档/导入文件重映射新 `_id`，图片还原为 data URL，PDF 写入 `imported_files`，同 `exportId` 防重复导入，写 `data_imports` 与 `data_audit_log`。
- 直接复制：`POST /api/data/transfer`（仅超级管理员；把所选数据导出后导入目标已启用账号，写 `data_transferred` 审计；数据选择与同步导出一致，支持学生/题卡/组卷/报告混选，含按题目 `cardIds` 复制）。
- 超级管理员（第一批）：`GET /api/admin/users`、`POST /api/admin/users/review`（注册审批）；`GET/PATCH/DELETE /api/superadmin/users`、`POST /api/superadmin/users/delete-batch`（分页筛选、改名与冻结、注销/批量注销，先归档工作区）；`GET /api/superadmin/account-requests`、`POST .../review`、`POST .../delete`、`POST .../delete-batch` 与用户侧 `/api/account/requests`（GET/POST/PATCH）、`POST /api/account/requests/withdraw`（邮箱修改/注销申请）；`GET /api/superadmin/data-audits`（账号/归档/事件摘要、归档详情、账号数据详情）、`GET /api/superadmin/audit/logs`。所有超管接口先校验登录用户角色，非超管 403「需要超级管理员权限」；业务层再校验操作者仍是启用的超管。
- 数据审计详细分栏：`GET /api/superadmin/audit/accounts`（账号汇总筛选/排序/分页/totals/facets）、`GET /api/superadmin/audit/logs`（合并两类审计日志、筛选分页、账号/归档回退）、`GET /api/superadmin/audit/account`（section=overview|students|cards|papers|documents|importedFiles|logs|ai）、`GET /api/superadmin/audit/account-item`（原始条目，去掉 ownerId）、`GET /api/superadmin/audit/archive`（section=overview|students|cards|papers|documents|logs）、`GET /api/superadmin/audit/archive-item`。
- 登录与验证：`POST /api/register/email/send`、`POST /api/register`（approval/open 模式、邮箱验证码、账号编号从已有最大 accountId 续号）；`POST /api/auth/login-code/send|verify`（邮箱验证码登录并下发 cookie）；`POST /api/auth/password/send|reset`（找回密码，旧密码与旧会话失效）；`POST /api/account/password/email-code`、`POST /api/account/password`（登录后改密，sessionVersion+1 并下发新 cookie）；`PATCH /api/account`（显示名/profile/生日/头像裁剪，写 `profile_updated`）与 `GET /api/account/avatar/{id}`（GridFS `account_avatars`，仅本人可读，替换头像删除旧文件）；`POST /api/account/identities/send-code|verify` 与 Node 一致返回 403「修改邮箱需要提交申请并由管理员审核」；`POST /api/login` 补写 `login_success` 审计。验证码：10 分钟有效、60 秒冷却、每小时最多 5 次、最多尝试 5 次、HMAC-SHA256 存 `codeHash`，集合 `account_verifications`；SMTP 用 `spring-boot-starter-mail`（`CUOTI_SMTP_*`，见上表）。
- 静态页面：`/`、`/login`、`/register`、`/reset-password`、`/app/`（Vue 新版）
- Node 兼容：`scrypt` 密码哈希、`cuoti_session` HMAC cookie、`accountId`/`emailKey` 登录标识、`ownerId` 工作区隔离、空库管理员初始化

**数据导出完整选项**：后台 `data-export` 与 **旧版同步导出** `POST /api/data/export` 共用 `DataExportService.buildExportPackage`（对齐 Node `lib/data-transfer.js`）：学生/题卡（`cardIds`）/组卷/报告任意混选；自定义 `fields`（必填字段始终保留，`card.content` 展开为 `question/myAnswer/correctAnswer/analysis`，未选的非必填字段从题卡、meta、题卡正文与组卷 items 中移除）；`privacy` 支持 `anonymizeName` 与学生/题卡共 12 类隐藏开关（匿名改写姓名与 PDF 姓名，隐藏字段时按字段重建题卡/同类型题正文）；`includeStudentCards`、`includeStudentProfiles`、`expandLinkedSimilar`、`includeStudentRelated`、`includeStudentPapers`、`includeStudentReports`、`includeStudentDocuments`、`includeStudentImportedFiles` 开关；无学生等结构化数据时退化为 PDF-only 包；空选择返回「请至少选择一名学生、一道错题、一份组卷或一份报告」，选中数据不存在/不属于当前账号返回「所选数据不存在或不属于当前账号，请刷新页面后重试」。集成测试见 `ExportOptionsIntegrationTest`。

**工作区接口说明**：学生/题卡/组卷/报告接口只支持 MongoDB（不实现 Node 的文件模式回退）；`/api/cards`、`GET /api/card`、`/api/papers` 等与 Node 一样要求 `config.json` 的 `root` 目录存在（否则 409「还没有建库，先运行 /错题 建库」）。校验错误返回 400、资源不存在 404、重名 409（Node 多数为 500，错误文案保持一致）。`/api/asset` 只读取根目录内的 png/jpg/jpeg/webp/gif，启用账号 + Mongo 时仅超级管理员可读。

尚未迁移：`/api/superadmin/*` 中其余未列接口、短信验证码通道（Node 的短信代码存在但未接入当前登录/注册流程）；旧版 `public/` 页面迁 Vue、移除 Node 残留与旧 public、Docker/Caddy 指向 Java 为下一步收尾（详见 `../JAVA-MIGRATION.md` 第 4 节与 `../JAVA-CUTOVER.md`）。AI 分析链路目前只用本地 stub 上游做自动化测试，尚未对真实付费模型做端到端回归。默认提示词/标准/大纲来自 `src/main/resources/analysis-prompts-defaults.json`（Node 侧改默认值后运行 `npm run java:sync-prompts` 重新生成）；导出字段清单来自 `src/main/resources/export-field-groups.json`（`npm run java:sync-export-fields`）；分类数据来自 `src/main/resources/taxonomy.json`（`npm run java:sync-taxonomy`）；帮助文档来自 `src/main/resources/help/`（`npm run java:sync-help`）。

## 代码结构

```text
src/main/java/com/cuoti/web/
├─ CuotiApplication.java
├─ config/      CuotiSettings, CuotiConfig, JobSettings, MongoService, WebConfig
├─ security/    SessionTokens(Node 兼容 HMAC/scrypt), SessionService, AuthFilter, LoginRateLimiter
├─ service/     UserService, DashboardService, AccountBootstrap, AiConfigService, PromptSettingsService, PromptDefaults,
│               JobQueueService, JobHandler/JobContext/JobOutput, JobHandlerRegistrar,
│               PdfService, PdfHtml, DataExportService, ExportFieldGroups, StoreZip, BsonValues, Ids,
│               StudentService, CardService, PaperService, ReportService, TaxonomyService, AssetService,
│               WorkspaceRoots, TagUtils, Values, AnalysisPrompts, AnalysisService, AnalyzeService,
│               SimilarService, ModelErrors, ProfileAnalysisService, TransferService, TransferImportService,
│               AccountAdminService, DataAuditService, AccountAuthService, MailService
└─ web/         ApiResponse, ApiException, GlobalExceptionHandler, 控制器（Auth/Dashboard/AiSettings/Jobs/DataExport/
                Student/Card/Paper/Report/Taxonomy/Ai/ProfileAnalysis/Help/SuperAdmin/AccountRequest 等）
src/main/resources/application.yml
src/main/resources/analysis-prompts-defaults.json   Node 默认提示词导出（npm run java:sync-prompts）
src/main/resources/export-field-groups.json         Node 导出字段清单导出（npm run java:sync-export-fields）
src/main/resources/taxonomy.json                    Node 分类数据原样复制（npm run java:sync-taxonomy）
src/main/resources/help/                            内置帮助文档（npm run java:sync-help）
src/test/java/com/cuoti/web/
├─ CompatibilityTest.java      Node 黄金向量（密码哈希、会话签名）
├─ PromptSettingsTest.java     默认提示词/标准解析（不依赖 Spring）
├─ JobSettingsTest.java        后台任务 worker 开关（CUOTI_JOB_WORKER，不依赖 Spring）
├─ JavaApiIntegrationTest.java 临时 Mongo 集成测试（健康、鉴权、登录、看板、静态页、Node cookie 互认）
├─ AiSettingsIntegrationTest.java AI 设置读写、密钥不回显、默认只读、测试连接 stub 上游
├─ JobsIntegrationTest.java     后台任务集成测试（PDF 任务、data-export ZIP 校验、目录、取消/重试/错误脱敏/跨 owner 隔离）
├─ WorkspaceIntegrationTest.java 工作区集成测试（分类/学生/题卡/同类型题/组卷/报告/文档/图片/同步 PDF）
├─ AiAnalysisIntegrationTest.java AI 分析集成测试（场景、提示词/标准、错误包装、录入草稿、同类型题；本地 stub 上游）
├─ ProfileHelpIntegrationTest.java 画像历史集成测试（增删改查、标题规则、启动回填）与 /api/help
├─ TransferExportIntegrationTest.java 导出集成测试（按学生完整包、组卷/报告 PDF-only、画像包、导出/导入历史、导入 PDF 下载）
├─ TransferImportIntegrationTest.java 导入集成测试（包校验、预览→确认还原与改名/ID 重映射/防重复导入、直接复制给账号）
├─ SuperAdminIntegrationTest.java 超级管理员集成测试（匿名/非超管拦截、注册审批、账号分页与修改冻结、注销归档、账号申请、数据审计）
├─ AuditDetailIntegrationTest.java 数据审计详细分栏集成测试（账号汇总/合并日志/账号各分栏与条目/归档各分栏与条目）
├─ ExportOptionsIntegrationTest.java 导出完整选项集成测试（按题目/自定义字段/匿名隐私/混选/按题目复制/后台任务）
├─ MongoSyncIntegrationTest.java 文件题库 → Mongo 同步集成测试（权限/force、题卡与学生导入、旧文档移出、内嵌同类题拆分、旧状态规范化）
└─ AuthVerificationIntegrationTest.java 登录与验证集成测试（本地假 SMTP：注册验证码/审批、邮箱验证码登录、改密与旧会话失效、找回密码、资料与头像、身份修改转申请）
```

## 注意

- 当前 Java 版已支撑 `/app/` 的总览、学生、题库、后台任务、AI 设置，并已迁移旧版界面的学生/题卡/组卷/报告主要读写接口、画像历史、帮助、导出页的导出/历史/导入还原/导入 PDF 下载；仍只适合并行试用（例如 8080 端口）；**不要直接替换生产 Node**，请按 [../JAVA-CUTOVER.md](../JAVA-CUTOVER.md) 的混合路由（阶段 A）先切已完全迁移的接口；阶段 B 前还需完成旧版页面迁 Vue、`/api/mongo/sync` 等剩余项并做字段级对比与预发演练。
- 两个后端不要同时执行写任务/后台任务；切换前备份 MongoDB 与 `CUOTI_HOME`。
- 本机验证时若 Java 报 `AccessDeniedException: ...\Temp\tomcat...`，给 JVM 传 `-Djava.io.tmpdir=<可写目录>` 并把 `TEMP/TMP` 指向该目录（普通开发机通常无此问题）。
- Java 版调用 Edge/Chrome 打印 PDF 时会带上 `--no-sandbox`：由 JVM 启动的 Chromium 在部分 Windows 环境（例如本机验证环境）不带该参数会卡住直至 30s 超时；打印内容来自本地模板或已登录用户提交并由服务端写入临时文件的 HTML。若你的环境要求保留浏览器沙箱，可自行在 `PdfService` 调整参数。
