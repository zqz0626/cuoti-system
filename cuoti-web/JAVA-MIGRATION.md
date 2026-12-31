# 后端 Java 迁移方案（Spring Boot）

> **迁移完成状态（2026-12-30）**：Node 后端（`server.js`、`lib/`、`tests/backend`、旧启动脚本、Node Docker 配置）与旧版 `public/` 页面（`index.html`、`app.js`、登录注册页、`core/`）已删除。当前唯一后端为 Java（`backend-java/`，Spring Boot 3 + MongoDB），唯一前端为 Vue 3 + TypeScript（`web/`，构建到 `public/app/`，访问 `/app/`）；`Dockerfile`、`docker-compose.yml`、`Caddyfile` 均指向 Java 服务，`Caddyfile.hybrid`/`start-cuoti.*`/`npm run seed:dev` 等已不存在。下文如出现 Node 后端、旧版 `/` 页面、混合切流、`public/core` 等描述，均为迁移前的历史说明，不再适用；运行方式以 `README.md` / `backend-java/README.md` / `web/README.md` 为准。

> 决策时间：**2026-12-30**。按用户要求，后端从 Node.js 渐进迁移到 **Java / Spring Boot**，以便用 IntelliJ IDEA 阅读和开发；前端继续保持 **Vue 3 + TypeScript + Vite** 不变。迁移期间 Node 后端（`server.js` + `lib/`）保留为可回退实现，未完成功能仍由 Node 承担。

## 0. 当前工作约定（2026-12-31 起）

- **主工作副本**：`G:\work\cuoti-web`（Git 仓库根 `G:\work`，分支 `feature/vue3-ts`）。之后只在 G 盘开发；C 盘 `Desktop\work` 旧工作目录已清空（旧仓库/旧系统/安卓端已删除），原完整 `.env` 备份在 `G:\dev-tools\secrets\cuoti-web.env.original`；本机 MongoDB 已迁到 `G:\dev-tools\mongo`（`start-mongo.ps1`，数据目录 `prod-data`）。
- **后端默认只开发 Java 版**（`backend-java/`）。Node 后端（`server.js` + `lib/`）冻结：不再新增功能，只保留尚未迁移接口的实现与回退能力；接口补齐后由 Java 接管。
- **前端默认只用 Vue 3 + TypeScript**（`web/`，构建到 `public/app/`，访问 `/app/`）。旧版 `public/` 页面仅维持尚未迁移到 Vue 的功能，新页面不再写旧版。
- **日常启动**：在 `G:\work\cuoti-web` 运行 `.\start-java.ps1`（默认 `http://127.0.0.1:8080/app/`，同时托管旧页面）；可选 `-Port 8795`、`-RebuildWeb`。IDEA 直接打开 `G:\work\cuoti-web\backend-java\pom.xml`。
- **前端热更新开发**：先启动 Java 后端，再在 `cuoti-web` 运行 `npm run dev:web`；`web/vite.config.ts` 的代理默认已改为 Java 后端 `http://127.0.0.1:8080`（连 Node 时设 `CUOTI_DEV_PROXY=http://127.0.0.1:8787`）。
- **本机工具链**：`G:\dev-tools`（`jdk` JDK 21、`maven` Maven 3.9、`m2` 本地仓库、`tmp` 临时目录）。IDEA 可把 Project SDK 指向 `G:\dev-tools\jdk`，Maven 设置指向 `G:\dev-tools\maven`、本地仓库 `G:\dev-tools\m2`。
- 生产 Node 进程与真实库暂不在此轮切换：先从 G 盘 Java 后端继续开发/验证；**不要同时让 Node 与 Java 对真实库执行写操作/后台任务**，切流步骤仍见第 4 节 Phase J6。

## 1. 目标架构

```text
cuoti-web/
├─ backend-java/                 Maven 工程（用 IDEA 直接打开 pom.xml），Spring Boot 3.5.16 + MongoDB
│  ├─ src/main/java/com/cuoti/web/
│  │  ├─ config/                配置（CuotiSettings/JobSettings/MongoService/WebConfig）
│  │  ├─ security/              会话 HMAC、scrypt 兼容、鉴权 Filter、登录限流
│  │  ├─ service/               账号/看板/AI 设置/任务队列/PDF 渲染/数据导出
│  │  └─ web/                   Controller、统一 {ok,data} / {ok:false,error} 响应
│  └─ src/test/java/...         兼容性黄金向量 + 真实临时 MongoDB 集成测试
├─ public/                      浏览器静态资源（旧版 / 与新版 /app/ 均由 Java 直接托管）
├─ server.js + lib/             现有 Node 后端（迁移期间保留，可按需回退）
└─ web/                         Vue 3 + TypeScript 前端（不动）
```

- **技术栈**：Java 17+（本机用 Temurin 21 验证）、Spring Boot 3.5.16、Spring MVC、MongoDB 同步驱动（`mongodb-driver-sync`）、BouncyCastle（仅用于校验 Node `scrypt` 哈希）、Maven 3.9+。
- **不引入**：JPA/ORM（沿用 Document 访问 Mongo，和现有字段一致）、Redis、消息中间件。
- **数据完全复用**：直接读写现有 MongoDB 集合 `users`、`students`、`cards`、`papers`、`documents`、`account_counters` 等，按 `ownerId` 隔离；AI 设置继续使用 `~/.cuoti-system/ai-settings-accounts/<ownerId>.json`。**迁移不需要迁移数据本身**。
- **部署形态**：仍是单体进程；静态文件由 Spring 资源处理器提供（`public/`）。前端 `web/` 构建产物仍在 `public/app/`，Node/Java 共用。

## 2. 兼容性契约（Node ↔ Java 可共存）

| 项目 | 约定 | Java 实现 |
|---|---|---|
| 配置来源 | `CUOTI_HOME`（默认 `~/.cuoti-system`）下 `mongo.json`、`config.json`；env `MONGODB_URI` / `MONGODB_DB` 覆盖 | `CuotiConfig` |
| 会话 cookie | `cuoti_session` = `${expires}.${userId}.${sessionVersion}.${HMAC_SHA256(secret, "expires.userId.version")}`；`HttpOnly; SameSite=Strict; Path=/; Max-Age=7天` | `SessionTokens` / `SessionService` |
| 会话密钥 | `CUOTI_SESSION_SECRET`。Node 未设置时每次启动随机生成；**切换期间两端必须配置同一个密钥**才能共用登录态，否则用户需重新登录 | `CuotiSettings.sessionSecret()` |
| 密码哈希 | `scrypt(password, salt=十六进制字符串的 UTF-8 字节, keylen=64, N=16384, r=8, p=1)`，存 `salt` + `passwordHash`（hex） | `SessionTokens.scryptHash/passwordMatches`（BouncyCastle），已用 Node 生成的黄金向量校验 |
| 登录标识 | 纯数字 = `accountId`；含 `@` = `emailKey`（小写） | `UserService.login` |
| API 形状 | 成功 `{ok:true,data:...}`；失败 `{ok:false,error:"中文说明"}`；二进制接口除外 | `ApiResponse` + `GlobalExceptionHandler` |
| 鉴权口径 | 未启用账号（无 `CUOTI_PASSWORD` 且 `users` 为空）时 ownerId = `local`；有账号时未登录 API 返回 401、页面 302 到 `/login` | `AuthFilter` |
| 登录限流 | 每 IP 每分钟 10 次，成功清零 | `LoginRateLimiter` |
| 端口 | Java 默认 `8080`（`CUOTI_WEB_PORT` 可覆盖）；为了与 Node 8787/8788 并行，联调时使用不同端口或 Caddy 反代 | `application.yml` |

> 首轮集成测试已经验证：Node 生成的密码哈希在 Java 中可以通过校验；Node 签发（`secret=java-test-secret`）的会话 cookie 直接访问 Java `/api/account` 成功；Java 登录签发的 cookie 使用相同算法。

## 3. 已完成（Phase J1 + J2 + J3 + J4 部分）

| 能力 | 状态 | 说明 |
|---|---|---|
| Maven + Spring Boot 工程、打包可执行 jar | ✅ | `mvn package` 产出 `backend-java/target/cuoti-web-server-0.1.0-SNAPSHOT.jar` |
| `GET /api/health`、`GET /healthz` | ✅ | `{ok,data:{status,mongoReady,jobQueueReady,uptimeSeconds}}`；`jobQueueReady` 来自真实任务队列（启动完成且 MongoDB 可用时为 true） |
| `GET /api/auth/config` | ✅ | `authRequired/registrationMode/registrationEnabled/registrationEmailRequired/accountsReady/emailConfigured` |
| `POST /api/login` | ✅ | 账号 ID / 邮箱 + 密码，scrypt 校验，签发 cookie，pending/disabled 中文错误 |
| `GET /api/account` | ✅ | `{ok, data: 当前用户|null, authRequired, notification}`，数据字段与 Node `publicUser` 对齐 |
| `GET/POST /api/logout`、`GET /logout` | ✅ | 清除 cookie / 302 |
| `GET /api/mongo/status` | ✅ | enabled/ready/database/cards 等 |
| `GET /api/dashboard` | ✅ | 与 Node `buildMongoDashboard()` 对齐：totals、topics、causes、trend、students、similarQuestions、recent |
| AI 设置（模型配置 + 提示词/标准/大纲） | ✅ | `GET/POST /api/settings/ai` 及全部子接口：配置新增/编辑/测试连接/激活/删除；标准与大纲新增/编辑/删除、场景默认、恢复默认、旧 `/api/settings/ai/prompts` 兼容。读写**同一份** `CUOTI_HOME/ai-settings-accounts/<ownerId>.json`，API Key 只在服务端 |
| 提示词解析与默认值 | ✅ | `PromptSettingsService` 移植 `resolvePromptSettings`（六个场景、默认标准只读、副本/默认规则、场景默认回退）；默认文案来自 Node 导出的 `analysis-prompts-defaults.json`，用 `npm run java:sync-prompts` 重新同步 |
| 后台任务队列 | ✅ | `JobQueueService` 移植 `lib/job-queue.js`：Mongo `generation_jobs` 原子领取（`findOneAndUpdate`）、GridFS `job_files` 产物、并发限制、进度上报、租约超时恢复、过期清理、失败重试/错误脱敏；跨进程/多实例安全；`/api/jobs` 全套接口（列表/创建 202/查询/下载/取消/重试） |
| PDF 任务 | ✅ | `PdfService` 用 `ProcessBuilder` 启动本机 Edge/Chrome 无头打印（30s 超时、`%PDF-` 校验、临时目录清理、`CUOTI_PDF_CONCURRENCY` 公平信号量）；任务成功后产物写入 GridFS 并返回下载地址 |
| 数据导出任务（data-export） | ✅ | `DataExportService` 完整移植 `buildExportPackage`：学生/题卡（`cardIds`）/组卷/报告任意混选，自定义 `fields`（必填字段始终保留，`card.content` 展开为四个内容字段）与 `privacy`（`anonymizeName` 匿名、隐藏 grade/group/question/myAnswer/correctAnswer/analysis/images/point/cause/difficulty/date），匿名改写学生、题卡、组卷、报告、画像、其他文档、导入文件以及组卷/报告 PDF 中的姓名；产出 students/cards（含图片拆包）/profiles/papers/reports/documents/importedFiles、组卷与报告 PDF、manifest/README、`data_exports` 历史、`data_audit_log` 审计（匿名时不记 `studentNames`）；无结构化数据时退化为 PDF-only 包；ZIP（`StoreZip`）与 Node `lib/zip.js` 的 STORED 格式同构，已用 Node `previewImportPackage` 与真实 `importExportPackage` 验证可导入。集成测试见 `ExportOptionsIntegrationTest`（7 项） |
| 数据导出目录 | ✅ | `GET /api/data/export/catalog`（`exportCatalog`）：供 Vue 后台任务页列出学生及各类资料数量；字段清单来自 Node 导出的 `export-field-groups.json`（`npm run java:sync-export-fields`） |
| 学生画像历史 | ✅ | `GET/POST/PATCH/DELETE /api/students/profile-analyses`（GET/DELETE 用 query 参数 student/id）：每次分析新增 `documents` 记录（type 学生画像分析）；默认标题「日期 · 置信度{高/中/低} · 学生姓名」（Asia/Shanghai），自定义名称受 `titleCustomized` 保护；PATCH 改内容时未自定义则重算标题、传入 title 即转为自定义；启动时与 Node 一样回填旧默认标题（幂等）。列表返回包含 ownerId（与 Node 一致），新增返回去掉 ownerId |
| 应用内帮助 | ✅ | `GET /api/help`：普通用户返回内置完整说明 + 题库根目录下可选的难度标定/错因分类/使用手册；超级管理员仅返回管理员帮助；`configured`/`root` 与 Node 对齐；内置文档资源由 `npm run java:sync-help` 从 `lib/docs` 同步 |
| 旧版同步导出（导出页） | ✅ | `POST /api/data/export` 与后台任务共用 `DataExportService.buildExportPackage` 全量选项：学生/题卡/组卷/报告混选、自定义 `fields`、匿名/隐藏 `privacy`；只选组卷/报告时导出 PDF-only `cuoti-export` v2 包（`papers/paper-N.pdf`、`reports/report-N.pdf`）；`POST /api/data/export/profiles` 导出 `cuoti-profile-export` v1（manifest/README/profile-analyses.json）；文件名 `cuoti-export-<账号>-<日期>.zip` / `cuoti-profiles-<账号>-<日期>.zip`；写入 `data_exports`（kind 按 format 区分 data/profiles）与 `data_audit_log`。空选择/不存在的选中数据返回与 Node 一致的中文 400 |
| 导出/导入历史与导入 PDF | ✅ | `GET /api/data/export/history`（`{exports:[...]}`，最近 100 条）、`GET /api/data/import/history`（`{imports:[...]}`，renamedStudents/skippedCards 各截 50）、`GET /api/imported-files/{id}`（inline PDF 下载，`filename*=UTF-8''…`，仅当前账号；不存在 404「文件不存在」） |
| 分类数据 | ✅ | `GET /api/taxonomy`：年级、30 个专题（含知识点与常见错误）、错因、难度、状态、`aiEnabled`；数据来自 Node `lib/taxonomy.json` 原样复制（`npm run java:sync-taxonomy`） |
| 学生写操作 | ✅ | `POST /api/students`（新增；缺字段 400、同 owner 下重名 409；`_id` = `ownerId:姓名`、校验学生存在）、`PATCH /api/student`（只改当前年级） |
| 题卡读写 | ✅ | `POST /api/cards`（Markdown 正文模板、标签规范化、题图/错题图 data URL、难度/状态/错因默认值）、`GET /api/card`（错题附带同类型题列表；同类型题附带关联错题摘要）、`PATCH /api/card`（部分字段更新、`拓展` 归并为 `已分析`、同类型题核心字段变化时重建正文、`relatedWrongIds` 只保留有效错题）、`POST /api/card/review`（复习次数非负，并同步 `meta.review_count`） |
| 图片资源 | ✅ | `GET /api/asset`：仅读取 `config.json` 根目录内 png/jpg/jpeg/webp/gif，拒绝目录穿越；启用账号 + Mongo 时仅超级管理员可读（与 Node 一致） |
| 组卷 | ✅ | `GET /api/papers`（按 createdAt 倒序并附加 `path`）、`POST /api/paper`（items 整理、标题/日期默认值、scope all/student）、`DELETE /api/paper?path=`、`POST /api/paper/result`（记录结果并把涉及题卡复习次数 +1、同步 `meta.review_count`） |
| 学习报告与文档 | ✅ | `GET/POST/DELETE /api/reports/saved`（新建/带 id 更新同类型报告/删除；校验学生与内容）、`GET /api/documents`（按学生/类型筛选，默认不返回 content）、`GET /api/reports/weekly`、`GET /api/reports/profile`（学生汇总：totals/topics/causes/difficulty/status/weekly/weeks/months/recent） |
| 同步 PDF 导出 | ✅ | `POST /api/export/pdf`：直接调用 `PdfService` 打印并返回 PDF 字节，`Content-Disposition` 含 UTF-8 文件名 |
| AI 分析 | ✅ | `GET /api/analysis/scenarios`（6 个场景）；`POST /api/analysis`：按 `configId`/激活配置选模型、120s 超时、`CUOTI_AI_CONCURRENCY`（默认 3）并发限制、标准/大纲/占位符拼装、图片输入、代码围栏 JSON 解析、模型错误中文包装与脱敏；响应保持 Node 的扁平 `{ok,scenario,mode,model,data}`（未传 `data` 但有学生时自动用学生汇总报告作数据） |
| 录入草稿分析 | ✅ | `POST /api/analyze`：配置多模态模型时调用 AI 生成录入草稿；AI 失败/未配置且题面有文字时回退本地规则草稿并带 `aiError`；只有图片必须有模型；本地规则按年级/关键词匹配专题、知识点、错因、难度 |
| 同类型题 | ✅ | `POST /api/similar/find`（从错题正文提取题目/答案/思路与图片，调用 similar_question，规范化返回 items）、`POST /api/similar/save`（Markdown 图片抽取与角色、图片去重、标签规范化、SHA-1 去重键；重复题只合并 `relatedWrongIds`，写入 cards 的 similar 文档）、`POST /api/similar/analyze`（已有同类型题或草稿的普通题目分析，不总结错因） |
| 静态页面 | ✅ | `/` 旧版页面壳、`/app/` Vue 页面、`/login` 等；`public/` 原样复用 |
| 空库管理员初始化 | ✅ | Mongo 空库 + `CUOTI_PASSWORD` 时按 Node users 文档结构创建 super_admin（已有账号不动） |
| 数据导入还原与直接复制 | ✅ | `POST /api/data/import/preview`（原始 ZIP，返回预览 + 30 分钟内存 token，按 owner 绑定）、`POST /api/data/import/confirm`（token + 选择 + fileName；成功后 token 失效）、`POST /api/data/import`（直接导入）、`POST /api/data/transfer`（仅超级管理员；把所选数据导出后导入目标已启用账号，写入 `data_transferred` 审计）。按 Node 语义：学生重名自动改名（`（导入）`/`（导入2）`…）并深层替换姓名；题卡/组卷/报告/文档/导入文件生成新 `_id`，题卡 `relatedWrongIds`、组卷 `items`/`results`、报告/文档 `cardIds` 重映射；图片 `images/*` 还原为 data URL；PDF 字节写入 `imported_files`；同一 `exportId` 不能重复导入同一账号；写 `data_imports` 与 `data_audit_log`。数据选择与同步导出完全一致（学生/题卡/组卷/报告混选、自定义字段、匿名隐私均可）；旧版“复制题目给账号”的 `cardIds` 选择已由 Java 支持（集成测试见 `ExportOptionsIntegrationTest`） |
| 超级管理员（第一批） | ✅ | `/api/admin/users`、`/api/admin/users/review`（注册审批：通过/拒绝、移除被拒账号邮箱、写 `account_audit`）；`/api/superadmin/users`（GET 普通列表；`adminView=1` 分页筛选：accountId/状态/注册与审批时间/approvalStatus；PATCH 改显示名与冻结/恢复，禁止修改自己、直接改邮箱、改角色，无邮箱不能启用；DELETE / `delete-batch` 注销与批量注销，先归档工作区再删账号与 AI 设置/头像/验证码并写审计）；`/api/superadmin/account-requests`（pending/history 分页、review 通过/拒绝、delete / delete-batch）与用户侧 `/api/account/requests`（GET/POST/PATCH/withdraw）；`/api/superadmin/data-audits`（accounts/archives/events 摘要、archiveId 归档详情含学生/题卡/组卷/文档预览、ownerId 账号数据详情）、`/api/superadmin/audit/logs`（数据审计事件）。注销归档写 `data_audits`、`data_audit_records`、`data_audit_log`。详细审计分栏第一批已迁移：`GET /api/superadmin/audit/accounts`（账号汇总筛选/排序/分页/汇总/可选值，Node `listAccountAuditSummariesPage`）与 `GET /api/superadmin/audit/logs`（合并 `account_audit` 与 `data_audit_log`，支持 category/event/direction/dateFrom/dateTo/q 与 accountId，账号不存在时回退归档；Node `listAllAuditLogs`）。详细审计分栏其余接口（`/api/superadmin/audit/account` 账号各分栏 `overview|students|cards|papers|documents|importedFiles|logs|ai`、`/api/superadmin/audit/account-item` 去除 ownerId 的原始条目、`/api/superadmin/audit/archive` 归档分栏 `overview|students|cards|papers|documents|logs`、`/api/superadmin/audit/archive-item`）已迁移（Node `queryAccountAuditSection/getAccountAuditItem/queryArchiveAuditSection/getArchiveAuditItem`）。`PATCH /api/account`（个人资料/头像）、注册/邮箱验证码/登录码/找回密码/身份绑定、登录成功写 `account_audit` 已完成（见下一行） |
| 登录与验证（J5） | ✅ | `POST /api/register/email/send`、`POST /api/register`（approval/open 模式、邮箱验证码、账号编号从已有最大 accountId 续号、邮箱冲突 409、写 registration_created）；`POST /api/auth/login-code/send|verify`（邮箱验证码登录，成功后写 `login_code` 审计）；`POST /api/auth/password/send|reset`（找回密码，旧密码与旧会话失效）；`POST /api/account/password/email-code`、`POST /api/account/password`（登录后改密，sessionVersion+1 并下发新 cookie）；`PATCH /api/account`（显示名与 profile 字段，生日/头像裁剪校验、写 `profile_updated`）、`GET /api/account/avatar/{id}`（GridFS `account_avatars`，仅本人可读，替换头像时删除旧文件）；`POST /api/account/identities/send-code|verify` 与 Node 一致返回 403「修改邮箱需要提交申请并由管理员审核」；`POST /api/login` 补写 `login_success` 审计。验证码规则与 Node 一致：10 分钟有效、60 秒冷却、每小时最多 5 次、最多尝试 5 次、HMAC-SHA256 存 `codeHash`、使用 `account_verifications` 集合；SMTP 配置沿用 `CUOTI_SMTP_*`（未配置时注册/验证码 503、`/api/auth/config` 的 `emailConfigured=false`、`registrationEnabled=false`）。测试见 `AuthVerificationIntegrationTest`（本地假 SMTP，不依赖真实邮件服务） |
| 测试 | ✅ | `mvn test` **63/63**：Node 兼容黄金向量 3 + 基础 API 集成 6 + 提示词解析 2 + AI 设置/连接测试（本地 stub 上游）4 + 后台任务集成 6 + 工作区集成 7（分类、学生、题卡/同类型题/复习、组卷/结果、报告/文档/汇总、图片与同步 PDF）+ AI 分析集成 6（场景列表、提示词/标准/覆盖、错误包装、录入草稿 AI 与本地回退、同类型题保存/去重合并、find/analyze；模型上游为本地 stub，不调用真实付费服务）+ 画像与帮助集成 3（画像增删改查与标题规则、默认标题启动回填幂等、帮助文档）+ 导出集成 4（按学生完整包与导出历史、组卷/报告 PDF-only 包、画像导出包与 kind=profiles、导入 PDF 下载/导入历史/校验报错）+ 导入集成 3（包校验与 403/过期 token、完整资料包预览→确认还原与改名/ID 重映射/防重复导入、直接复制给账号）+ 任务 worker 开关 1 + **超级管理员集成 2**（非超管/匿名 403/401 拦截、注册审批、账号分页/修改/冻结与校验、注销归档、账号申请提交/审批/删除、数据审计摘要/归档/账号详情/审计日志）+ **登录与验证集成 1**（本地假 SMTP：注册验证码与审批、邮箱验证码登录、改密后旧 cookie/旧密码失效、找回密码、个人资料与头像上传替换、身份修改转申请）+ **审计详情集成 5**（匿名/普通用户 403、账号审计汇总的筛选/排序/分页/汇总、合并日志的筛选与账号/归档回退、账号各分栏与条目详情、归档各分栏与条目） + **导出选项集成 7**（仅按题目导出与导入还原、自定义字段+隐私隐藏+关联开关、匿名全面隐藏含 PDF/manifest/README/审计、学生+题卡+组卷+报告混选、空选择/不存在/跨账号隔离、按题目复制给账号、后台 data-export 卡题+字段+匿名）+ **Mongo 同步集成 3**（匿名 401/普通用户 403/超管可用、force 保护、文件题卡/学生导入与图片路径、周报/重组卷移出 documents、内嵌同类型题拆分与旧状态规范化、题库未配置报错）；均使用临时库/临时 home 并清理 |
| 浏览器验证 | ✅ | 用 `scripts/dev-seed.mjs` 的临时数据启动 Java 服务：Playwright 验证 `/app/` 总览（学生=2）、学生详情、题库筛选；**AI 设置页**完成模型配置保存（密钥不回显）、默认标准只读、自定义标准/大纲新增编辑删除、设为默认、最终预览合并与页面内确认删除；**后台任务页**从 catalog 勾选学生提交数据导出、等到成功并下载 ZIP；全程控制台 0 错误。下载的 ZIP 再用 Node `previewImportPackage` 与真实 `importExportPackage`（临时库）导入验证：1 学生 / 3 题卡（同类题关联 ID 正确重映射）/ 1 组卷 / 1 报告 / 导入记录与审计各 1 条。本轮另用同一套种子库对 Java 服务做真实数据 API 烟测：分类、读取题卡/同类型题、学生新增与改年级、题卡新增/编辑/复习、组卷新增/结果/删除、报告新增/删除、周报汇总、文档、同步 PDF 全部成功 |

**前端 Vue 迁移进度（Java 后端）**：新版 `/app/`（Vue 3 + TypeScript，`#/…` hash 路由）已完成全部页面——总览、学生（新增/改年级/画像分析与历史/错题记录/同类型题）、题库（筛选/题卡详情/复习次数/状态/编辑/AI 对照/找同类型题）、录入（错题 AI 草稿与保存、同类型题查找/保存/分析）、组卷（开始组卷/组卷历史/预览/保存/录结果/PDF）、报告（生成/编辑/保存/历史/PDF）、导入导出（学生/题目/组卷/报告/画像导出、字段与隐私、ZIP 导入预览确认、历史记录、超管直接复制）、个人资料（资料/头像裁剪/改密/身份绑定/账号申请）、管理概览、账号管理（信息变更/账号审批/账号状态）、数据审计（账号数据/注销归档/操作记录及各类详情）、后台任务、AI 设置、帮助，以及登录/注册/找回密码（独立无侧栏布局，路由 `#/login`、`#/register`、`#/reset-password`；旧地址 `/login`、`/register`、`/reset-password` 由 Java 302 到对应 Vue 路由；`/app/` 外壳在未登录时可加载、由前端守卫跳登录）。侧栏按旧版规则区分超级管理员（管理概览/账号管理/数据审计/个人资料/超管帮助）与普通用户（业务页面 + 导入导出 + 个人资料），本地模式（未启用账号）不显示账号相关入口。`public/styles.css` 已复制到 `web/src/styles/cuoti.css` 并由 Vite 打包（`web/index.html` 不再引用 `/styles.css`）。`mvn test` 中 `JavaApiIntegrationTest.servesVueAppAndLoginPage` 验证 `/login` 跳转与 `/app/` 资源；前端 `typecheck` 通过、`test:web` **34/34**（含 `markdown`、`data-audit`、`export-view` 等新增测试）、`build:web` 通过；用临时库（`cuoti_seed_dev`）与临时 home 启动隔离 Java 实例，Playwright 遍历全部 18 个教师端页面 + 管理端页面（超管登录、管理概览、账号管理三 tab、数据审计三 tab、个人资料）全部渲染、控制台 0 错误，并实测新增学生、题卡详情、组卷预览/保存、导出 ZIP 下载、导入预览/确认（重名改名提示）、报告未配置 AI 的中文提示与导出/导入历史。旧版 `/` 页面与 `public/app.js` 等冻结前端仍在，待最终删除（下一步清理）。目前后端仅 `/api/superadmin/*` 中未列出的少量接口仍由 Node 提供（`/api/mongo/sync` 已迁移，仅显式调用，不做启动自动导入）。**混合切流与回退步骤见 [JAVA-CUTOVER.md](./JAVA-CUTOVER.md)。**

## 4. 未迁移清单（后续阶段）

### Phase J2：AI 设置 + 后台任务（✅ 已完成）
- ✅ `GET/POST /api/settings/ai`、`/api/settings/ai/*` 已全部迁移；`resolvePromptSettings` 已移植；测试见 `PromptSettingsTest`、`AiSettingsIntegrationTest`。
- ✅ `lib/job-queue.js` → `JobQueueService`：Mongo `generation_jobs` 原子领取、`job_files` GridFS、并发（`CUOTI_JOB_CONCURRENCY`，默认 2）、轮询（`CUOTI_JOB_POLL_MS`，默认 1000ms）、租约回收（10 分钟）、7 天过期清理、失败重试、错误脱敏；`/api/jobs` 全套接口（创建 202、列表/详情、下载、取消/重试及与 Node 相同的中文错误文案）。
- ✅ PDF：`PdfService` 用 `ProcessBuilder` 调 Edge/Chrome/Chromium（`--headless=new --print-to-pdf`），30s 超时、`%PDF-` 校验、临时目录清理；并发限制 `CUOTI_PDF_CONCURRENCY`（默认 2）；浏览器路径 `CUOTI_CHROME` / `CUOTI_EDGE`。
- ✅ `data-export` 任务：与同步导出共用 `buildExportPackage` 全量选项（学生/题卡/组卷/报告混选、自定义字段、匿名/隐藏隐私与 includeStudent* 开关）+ 导出目录接口（见第 3 节）；提交空选择返回与 Node 一致的中文 400。
- 说明：`CUOTI_NO_SANDBOX=1` 仍可显式开启；Java 版在 Windows 上也会给 Chromium/Edge 加 `--no-sandbox`（由 JVM 启动的浏览器在部分 Windows 环境不带该参数会卡住直至超时；输入是本地生成/已登录用户提交并写入临时文件的 HTML）。

### Phase J3：工作区核心业务（✅ 已完成）
- ✅ 分类数据 `/api/taxonomy`；学生新增/改年级（`POST /api/students`、`PATCH /api/student`）。
- ✅ 题卡保存/读取/编辑/复习（`POST /api/cards`、`GET/PATCH /api/card`、`POST /api/card/review`）与 `/api/asset`。
- ✅ 组卷 `GET /api/papers`、`POST /api/paper`、`DELETE /api/paper`、`POST /api/paper/result`。
- ✅ 学习报告/文档/周报画像汇总（`GET/POST/DELETE /api/reports/saved`、`GET /api/documents`、`GET /api/reports/weekly|profile`）与同步 PDF `POST /api/export/pdf`。
- ✅ 学生画像历史 `GET/POST/PATCH/DELETE /api/students/profile-analyses`（默认标题规则与启动回填）与 `GET /api/help`（测试见 `ProfileHelpIntegrationTest`）；`/api/similar/*` 在 J4 完成。
- ✅ 阶段 J3 接口全部迁移；`/api/mongo/sync` 见下方 J5。

### Phase J4：AI 分析与导出导入（✅ 已完成）
- ✅ `/api/analysis/scenarios`、`/api/analysis`、`/api/analyze`、`/api/similar/find`、`/api/similar/save`、`/api/similar/analyze` 已迁移（见第 3 节）；测试见 `AiAnalysisIntegrationTest`（本地 stub 上游）。
- ✅ `POST /api/data/export`（完整选项：学生/题卡/组卷/报告混选、自定义字段、匿名/隐藏隐私；只选组卷/报告时 PDF-only 包）、`/api/data/export/profiles`、导出历史 `/api/data/export/history`、导入历史 `/api/data/import/history`、`/api/imported-files/{id}` 已迁移（见第 3 节；测试见 `TransferExportIntegrationTest`、`ExportOptionsIntegrationTest`）。
- ✅ 导入预览/确认/还原（`POST /api/data/import/preview|confirm`、`POST /api/data/import`）与 `/api/data/transfer`（仅超级管理员；选择范围与同步导出一致，含按题目 `cardIds` 复制）已迁移（见第 3 节；测试见 `TransferImportIntegrationTest`、`ExportOptionsIntegrationTest`）。
- ✅ 后台 `data-export` 的题卡/组卷/报告/自定义字段/匿名选择；旧版同步导出按题目导出、自定义字段、匿名/隐藏字段与学生混选；`/api/data/transfer` 的按题目复制；数据审计/注销归档接口（超管）均已迁移。

### Phase J5：账号全功能与运维（进行中，超级管理员第一批与登录验证已完成）
- ✅ 超级管理员：`/api/admin/users*`（注册审批）、`/api/superadmin/users*`（分页/修改/冻结/注销/批量注销 + 注销归档）、`/api/superadmin/account-requests*` 与用户侧 `/api/account/requests*`（邮箱修改/注销申请）、`/api/superadmin/data-audits`、`/api/superadmin/audit/logs`；测试见 `SuperAdminIntegrationTest`（临时库，含真实 scrypt 登录与超管/普通用户权限对比）。
- ✅ 登录与验证：`POST /api/register/email/send`、`POST /api/register`、`POST /api/auth/login-code/send|verify`、`POST /api/auth/password/send|reset`、`POST /api/account/password/email-code`、`POST /api/account/password`、`PATCH /api/account`、`GET /api/account/avatar/{id}`、`POST /api/account/identities/send-code|verify`（403 提示走账号申请）、`POST /api/login` 写 `login_success` 审计；SMTP 发送见 `MailService`（`spring-boot-starter-mail` + `CUOTI_SMTP_*`）；测试见 `AuthVerificationIntegrationTest`（本地假 SMTP）。
- ✅ 详细审计分栏第一批：`GET /api/superadmin/audit/accounts`、`GET /api/superadmin/audit/logs`（合并账号/数据审计、筛选分页、账号/归档回退）；服务见 `AuditDetailService`，测试见 `AuditDetailIntegrationTest`。
- ✅ 审计详情与归档分栏：`/api/superadmin/audit/account|account-item|archive|archive-item`（账号分栏 overview/students/cards/papers/documents/importedFiles/logs/ai 与归档分栏 overview/students/cards/papers/documents/logs；摘要、筛选、排序、分页、详情去除 ownerId）。
- ⏳ 仍缺：`/api/superadmin/*` 中其余未列接口、短信验证码通道（Node 的短信代码存在但未接入当前登录/注册流程）。
- ✅ `POST /api/mongo/sync`：文件题库 → MongoDB 同步（`MongoSyncService`：匿名 401/普通用户 403/超管可用、`force=1` 保护、按 `CUOTI_HOME/config.json` 的 root/students 扫描学生日期目录重建题卡与学生、`周报_`/`重组卷_` 旧卡移出到 `documents`、内嵌同类型题拆成独立 similar 卡并合并重复项、旧状态规范化；`/api/mongo/status` 的 `lastSync` 更新）；集成测试 `MongoSyncIntegrationTest` 3 项（临时库/临时 home，不碰真实数据）。与 Node 差异：Java 只在显式调用时同步，不实现启动自动导入（`CUOTI_MONGO_AUTOSYNC`）。
- ⏳ `CUOTI_ACCESS_LOG` 访问日志；Dockerfile 多阶段构建（Maven build → JRE 21 + Chromium；保留 Node 镜像直到切流完成）。

### Phase J6：切流
1. 两端共享同一 Mongo 与 `CUOTI_HOME`，设置相同 `CUOTI_SESSION_SECRET`；先在 8080 等旁路端口并行验证。
2. 自动对比：同一组临时数据分别请求 Node 与 Java 的 `/api/dashboard` 等 JSON 字段；补充差异测试。
3. Caddy 把 upstream 从 Node 切到 Java；保留一键切回 Node 的方式。
4. 切流期间**同一时刻只让一端执行写任务/后台任务**，避免双写冲突。
5. 稳定后归档 Node 代码与文档（或保留为 legacy 目录），更新 README/部署脚本。

## 5. 在 IntelliJ IDEA 中开发

1. IDEA → Open → 选择 `cuoti-web/backend-java/pom.xml`，作为 Maven 项目打开（IDEA 可使用自带 Maven，或本机 Maven 3.9+）。
2. Project SDK 选 **JDK 17 或更高**（本机验证 JDK 21）。Language level 17。
3. 运行 `com.cuoti.web.CuotiApplication`：
   - Working directory：`cuoti-web/backend-java`（`cuoti.public-dir` 默认 `../public` 指向 `cuoti-web/public`）；
   - 环境变量：`CUOTI_HOME`、`MONGODB_URI`/`MONGODB_DB` 或沿用 `~/.cuoti-system/mongo.json`；`CUOTI_WEB_PORT=8080`；`CUOTI_PASSWORD`（首次空库建管理员用）；`CUOTI_SESSION_SECRET`（想与 Node 共用登录态时必须两端一致）。
4. 运行测试：右键 `src/test/java` → Run 'All Tests'，或命令行 `mvn test`（需要本地 MongoDB；没有 Mongo 时集成测试自动 skip，仅运行兼容性单测）。
5. 代码入口：`CuotiApplication` → `web/*Controller` → `service/*` → `config/MongoService`；风格与原 Node 模块一一对应，命名保持英文，错误文案保持中文。

命令行（Windows，已配置 JDK/Maven）：

```powershell
cd cuoti-web/backend-java
mvn test
mvn spring-boot:run
# 或
mvn -DskipTests package
java -jar target/cuoti-web-server-0.1.0-SNAPSHOT.jar
```

> 本机验证环境说明：这台机器原本未安装 JDK/Maven，本轮临时下载到工作区根 `_java-tools/`（未被 Git 跟踪）。该环境的 `%TEMP%` 下 Java 创建 Tomcat 临时目录会 AccessDenied，因此启动/测试时需加 `-Djava.io.tmpdir=<可写目录>`（并把 `TEMP/TMP` 指向它）。普通开发机/IDEA 通常不需要。**不要提交 `_java-tools/`**。

## 6. 已知差异与风险

- **未迁移接口**：除第 3 节列表外的 API 在 Java 中会返回 404；尚未迁移的主要是 `/api/superadmin/*` 中其余未列接口、短信验证码通道（Node 的短信代码存在但未接入当前登录/注册流程）。同步导出/复制/任务全选项、详细审计分栏、登录验证等已完成；目前还不适合直接替换生产 Node 的剩余原因是旧版页面尚未全部迁到 Vue 与 Node 残留待删，请按 [JAVA-CUTOVER.md](./JAVA-CUTOVER.md) 做混合路由切流。
- **AI 分析**：`/api/analysis*`、`/api/similar/*` 按 Node 逻辑迁移（模型配置选择、提示词/标准/大纲拼装、图片角色、JSON 解析、错误中文包装与脱敏、并发上限）；`/api/analyze` 的本地规则为 Java 重写（关键词/年级匹配规则与 Node 对齐）。目前仅用本地 stub 上游做自动化验证，未对真实付费模型服务做端到端回归；切流前建议用一套真实配置各跑一次错题分析、找同类型题、同类型题分析。
- **后台任务范围**：Java 版 `data-export` 与同步导出共用 `buildExportPackage` 全量选项（学生/题卡/组卷/报告混选、自定义字段、匿名隐私），与 Node 一致；`pdf` 任务完全等价。两端共用 `generation_jobs` 集合与 `job_files` GridFS，但**切流期间只让一端执行任务**：阶段 A 由 Node 运行 worker，Java 用 `CUOTI_JOB_WORKER=0` 启动（队列初始化、`/api/jobs` 接口可用，只是不领取任务）；停掉 Node 后去掉该变量即可让 Java 接管。Java 版 PDF 在 Windows 上也带 `--no-sandbox`（见 J2 说明）。
- **工作区接口差异**：Java 版工作区接口只支持 MongoDB（不实现 Node 的文件模式回退）；`/api/cards`、`GET /api/card`、`/api/papers` 等与 Node 一样要求 `config.json` 的 root 目录存在，否则返回 409「还没有建库，先运行 /错题 建库」。Java 对校验错误统一返回 400、资源不存在 404、重名 409（Node 多数在路由外层转成 500），错误文案保持一致。`/api/mongo/sync` 已迁移（文件题库 → Mongo；Java 不做启动自动导入）。
- **审计日志**：Java 登录已写 `account_audit`（`login_success`），注册/验证码/找回密码/改密等事件与 Node 对齐（见 `AuthVerificationIntegrationTest`）。
- **文件模式**：Node 在无 Mongo 时有历史文件回退；Java 首版只支持 MongoDB（生产当前就是 Mongo），不实现文件回退。
- **时区**：`dateMs`、trend 周起点按 JVM 默认时区计算（与 Node 的本地时区一致；服务器/Docker 请保持 `Asia/Shanghai` 或用 `-Duser.timezone=Asia/Shanghai`）。
- **JSON 序列化**：Java 的 `Map` 顺序按插入顺序；字段取值/默认值与 Node 对齐，但数字类型（int/long）、空字符串/缺省字段可能有细微差别，切流前应做字段级对比（计划 J6）。
- **并发/限流**：`AuthFilter` 每次请求可能进行一次 Mongo `ping`/count；登录限流在内存中（重启重置）；多实例部署前需共享化。
- **AI 设置的细节差异**：环境变量配置（`CUOTI_AI_*`）只对当前超级管理员（无账号时为 `local`）可见，与 Node 的 `legacyEnvOwnerId` 大致一致；默认提示词资源需在 Node 修改默认提示词后运行 `npm run java:sync-prompts` 重新生成；测试连接的模型错误文案为 Java 侧近似实现（中文、脱敏），不保证逐字等于 Node `model-errors.js`。
- **密码兼容**：只读取 `salt`+`passwordHash`（或旧 `hash`）；如果未来改密码哈希算法，需要 Node/Java 双写迁移，不要单边修改。
- **双端同时运行**：共享 Mongo，但不要同时让两端执行后台任务/导出等写操作；静态资源由各自的进程提供，`public/` 是同一份。

## 7. 验证命令（当前）

```powershell
# Java 后端（在 cuoti-web/backend-java）
mvn test
mvn -DskipTests package

# Node 后端与前端测试（保持）
cd cuoti-web
npm run test:backend
npm run test:web
npm run test:e2e
npm run build:web
npm run java:sync-prompts   # 仅在 Node 侧改动了默认提示词/标准/大纲时
npm run java:sync-export-fields   # 仅在 Node 侧改动了 EXPORT_FIELD_GROUPS 时
npm run java:sync-taxonomy        # 仅在 Node 侧改动了 lib/taxonomy.json 时
npm run java:sync-help            # 仅在 Node 侧改动了 lib/docs/HELP*.md 时
```

本轮追加（用户请求“登录和验证那一套也好好完成”）记录：`mvn test` **53/53** 通过（新增 `AuthVerificationIntegrationTest` 1 项：本地假 SMTP 覆盖注册验证码与审批、邮箱验证码登录、登录后改密（旧 cookie/旧密码失效）、找回密码、个人资料与头像上传/替换/读取、身份修改转申请）；`mvn -DskipTests package` 成功。新增 Java 版：注册与注册邮箱验证码、邮箱验证码登录、找回密码、登录后修改密码、`PATCH /api/account` 与 GridFS 头像、身份修改（与 Node 一致提示走账号申请）、SMTP 邮件发送（`spring-boot-starter-mail`，沿用 `CUOTI_SMTP_*`），以及登录成功写 `login_success` 审计；账号编号计数器从已有最大 accountId 续号。

本轮（Round 10，用户请求“全部升级并补齐缺口”）记录：`mvn test` **53/53** 通过（新增 `AuditDetailIntegrationTest` 3 项）；`mvn -DskipTests package` 成功。新增 Java 版 `AuditDetailService` + 控制器：`GET /api/superadmin/audit/accounts`（账号审计汇总筛选/排序/分页/汇总/可选值）、`GET /api/superadmin/audit/logs`（合并账号与数据审计日志、中文描述、操作者/对象账号解析、筛选/分页、账号或归档回退）。同轮后续：`audit/account|account-item|archive|archive-item` 也已完成（`AuditDetailService` 扩展 + `AuditDetailIntegrationTest` 增至 5 项，`mvn test` **53/53**）。

本轮（Round 10 续）记录：`mvn test` **60/60** 通过（新增 `ExportOptionsIntegrationTest` 7 项）；`mvn -DskipTests package` 成功。同步导出 `POST /api/data/export`、后台 `data-export` 与 `/api/data/transfer` 全部改用 Node 全量 `buildExportPackage` 移植：学生/题卡/组卷/报告任意混选、自定义 `fields`（必填保留、`card.content` 展开）、隐私 `privacy`（匿名改写学生/组卷/报告/画像/文档/导入文件与 PDF 中的姓名，隐藏 12 类字段，题卡正文与同类型题正文按字段重建）、`selectedFields`/`privacy`/README 隐私说明/manifest 与审计 `studentNames`；无结构化数据时退化为 PDF-only 包。待续：`/api/mongo/sync`、旧版页面迁移 Vue、删除 Node 残留与旧 public、Docker/Caddy 指向 Java。

本轮（Round 10 续 2）记录：`mvn test` **63/63** 通过（新增 `MongoSyncIntegrationTest` 3 项）；`mvn -DskipTests package` 成功。新增 `POST /api/mongo/sync` 的 Java 版（`MongoSyncService`）：账号模式下仅超管可用（匿名 401、普通用户 403），Mongo 已有题卡未带 `force=1` 返回 409 文案，`force=1` 时按 `CUOTI_HOME/config.json` 的 root/students 扫描文件题库重建题卡（含分组目录、图片路径、同类题候选）、重建学生文档、把 `周报_`/`重组卷_` 旧卡移到 `documents`、把内嵌同类型题拆成独立 similar 卡（重复题合并 relatedWrongIds）、规范化旧状态；`/api/mongo/status` 的 `lastSync` 更新。与 Node 差异：Java 只在显式调用时同步，不实现启动自动导入（`CUOTI_MONGO_AUTOSYNC`）。剩余：旧版页面迁 Vue、移除 Node 残留与旧 public、Docker/Caddy 指向 Java。

本轮（Round 10 续 3）记录：`mvn test` **63/63** 通过；`mvn -DskipTests package` 成功。前端迁移第一批（提交 `a8d8736`）：Vue 版登录（密码登录 + 邮箱验证码登录）、注册（邮箱验证码、approval/open 模式提示、冷却）、找回密码页面；帮助页（`GET /api/help`，按二级标题切分搜索 + Markdown 渲染）；`lib/session.ts` 会话加载、`lib/markdown.ts` 旧 `markdown()` 移植、`api/client.ts` 401 跳 `#/login` 与 `apiRaw`；`web/src/styles/cuoti.css` 复制自旧 `styles.css` 并改由 Vite 打包；Java `AuthFilter` 允许 `/app/` 外壳公开加载、`PageController` 将旧登录/注册/找回地址 302 到 Vue 路由。前端 `typecheck`、`test:web` 27/27、`build:web` 通过。剩余：录入/组卷/报告/导出导入/账号/管理概览/账号管理/数据审计等页面迁 Vue（并行进行中）、删除旧 `public/` 与 Node 残留、Docker/Caddy 指 Java、最终浏览器验证。

本轮（Round 10 续 4）记录：`mvn test` **63/63** 通过；前端 `typecheck` 通过、`test:web` **34/34**、`build:web` 通过。完成旧版 `public/` 页面到 Vue 3 + TypeScript 的整体迁移：新增 `IntakeView`（错题录入 + 同类型题）、`ComposeView`/`ComposeHistoryView`、`ReportView`/`ReportHistoryView`、`DataExportView`（学生/题目/组卷/报告/画像导出、字段与隐私、ZIP 导入预览确认、历史、超管复制）、`AccountView`（资料/头像裁剪/改密/身份绑定/账号申请）、`AdminOverviewView`、`AdminAccountsView`（信息变更/账号审批/账号状态）、`DataAuditView`（账号数据/注销归档/操作记录及详情/分栏/条目）；增强 `StudentsView`/`BankView`（新增学生、改年级、画像分析与历史、题卡详情/复习次数/状态/编辑/AI 对照/找同类型题）；`App.vue` 侧栏按旧版规则区分超管/普通用户/本地模式并接入全部路由；后端由并行子代理只读参考 Java 控制器。临时库（`cuoti_seed_dev`）+ 临时 home 启动隔离 Java 实例，Playwright 遍历 18 个教师端页面与管理端页面：全部渲染、控制台 0 错误；实测新增学生、题卡详情、组卷预览/保存、导出 ZIP、导入预览/确认（重名改名提示）、报告未配置 AI 的中文提示、导出/导入历史均正常。待办：删除旧 `public/` 页面与 `public/app.js`、`core/`、旧 `styles.css`（Vue 已自带 `cuoti.css`）、Node 残留（`server.js`、`lib/`、旧启动脚本、`tests/backend`、Node Docker 配置），Docker/Caddy 指 Java，E2E 配置改 Java，文档收尾与最终验证。

本轮（Round 10 续 5，UI 细节对齐）记录：按之前约定优化新版 Vue 外壳与内部交互——侧栏二级导航默认收起、各组独立折叠/展开（点开其他分组不收起已展开的，进入页面/子页自动展开所在分组并高亮，aria-expanded/data-collapsed/caret 旋转）；学生列表补齐 6/12/24/48 分页（localStorage `cuoti-page-sizes-v5` 的 student 槽位，与错题记录 5/10/20、题库 5/10/20/50 共用；翻页/筛选后选中学生跟随当前页）；组卷/报告/导出历史的分页控件统一为旧版 `.cuoti-pager-row`/`.cuoti-pagination` 样式；新增 `lib/confirm.ts` + `components/ConfirmDialog.vue` 统一页内确认弹窗（取消/遮罩/Esc、危险操作默认聚焦取消、action 模式处理中禁用并回显错误），替换全部 14 处 `window.confirm`（组卷历史/报告历史/导出直接导入/画像删除/同类型题写回/账号申请撤回/管理端通过拒绝删除注销等），并更新 `export-view` 测试；顶栏标题跟随录入类型（错题录入/同类型题录入）、导出 tab、账号管理/数据审计 tab、超管帮助；账号按钮显示头像。新增 `tests/frontend/app-shell.test.ts`（2 项：导航折叠与标题、确认弹窗行为），前端 `test:web` **36/36** 通过、`typecheck`/`build:web` 通过，并用临时库（`cuoti_dev_navcheck`）在浏览器验证折叠、分页、页内确认与标题。随后按用户反馈把导航改为各组独立展开/收起，并对照旧版清理各页多余元素：录入页去掉内容区页头/重复标题/类型 tab（顶栏已按类型显示标题、侧栏已有子项）；导入导出页去掉多余 hero 文案与旧版没有的“直接导入”按钮；账号页只保留旧版的个人资料英雄区 + 基本信息 + 账户安全（申请处理仍在账户安全弹窗内），去掉新增的账号概览/身份绑定/账号申请列表；题库去掉顶部快捷按钮与底部提示；组卷去掉候选搜索框；报告页去掉重复的历史入口；报告历史去掉重复的生成入口；数据审计去掉重复的“数据审计”大标题；帮助页去掉文档数/题库目录提示行（单文档时不再显示切换 chips）。另修复 `PdfService`：本机 Edge 写完 PDF 后进程不退出导致「导出 PDF 超时」，现同时以「连续稳定大小的有效 PDF 已落盘」为成功依据并结束进程；`JobsIntegrationTest` 与 E2E 恢复通过。

本轮（Round 10 续 8，页面设置扩展）记录：设置 → 页面设置新增可选项——主题支持 浅色 / 深色 / 跟随系统（`lib/theme.ts` 导出 `themeMode` 与解析后的 `theme`，监听系统深浅变化；顶栏太阳/月亮图标仍可一键切换并固定为相反主题）；新增 界面密度（舒适 / 紧凑，`html[data-density="compact"]`，由 `styles/prefs.css` 缩小间距/圆角/控件高度）、减少动效（`html[data-reduce-motion="true"]` 关闭过渡与动画）、顶栏副标题显示开关、进入页面时自动展开侧栏所在分组开关；这些偏好保存在 localStorage `cuoti-ui-prefs-v1`（`lib/ui-prefs.ts`）；原有默认每页条数（`cuoti-page-sizes-v5`）保留；新增“恢复默认设置”一次性恢复主题、页面偏好与每页条数。新增 `tests/frontend/ui-prefs.test.ts`（4 项：页面偏好默认/持久化/非法值回退、主题跟随系统与顶栏切换），`app-shell.test.ts` 增加副标题与自动展开开关断言；前端 `typecheck` 通过、`test:web` **45/45**、`build:web` 通过；临时库浏览器验证跟随系统的浅/深切换、紧凑密度、减少动效、隐藏副标题、关闭自动展开（进入组卷页不自动展开）、刷新后保持与恢复默认设置，控制台 0 错误。
本轮（Round 10 续 20，代码清理与规范）记录：按用户要求“整体审核一下代码，按照代码规范开发，多余的没用的就删去”做全量清理：① 删除后台任务界面移除后的死代码 `components/StatusPill.vue`、`lib/job-utils.ts` 及其测试（2 个测试文件），`lib/core/text.js` 仅被测试引用，删除并从 `core.test.ts` 去掉对应用例；`types.ts` 删除废弃的 `JobStatus`/`JobResult`/`Job`/`ExportCatalogStudent`/`ExportCatalog`，`export-options.ts` 删除 `TransferTarget`/`SuperUserRecord`/`TransferResult`，`session.ts` 删除未使用的 `clearSession`，`export-store.ts` 删除未使用字段 `studentSubTab`/`importMode`；移除 3 处未使用的导入/局部变量（`AccountView` 的 `accountDateText`、`DataExportView` 的 `RouterLink`、`IntakeView` 的 `switchKind`/`useRouter`）。② 92 个仅在本文件内部使用的导出去掉 `export` 关键字，收敛模块对外 API。③ 按类名引用审计清理 `web/src/styles/cuoti.css` 中 1061 条旧版界面已无任何引用的规则（旧帮助布局、旧 AI 确认弹窗、旧学生索引/搜索、旧导出筛选等；443KB → 约305KB），`app.css` 删除 17 条无用规则（约11.1KB → 约8.5KB），供 PDF 内联的 `public/styles.css` 同样删除无引用规则（约446KB → 约304KB）；删除 `DataExportView.vue` 内 16 条重复的导入预览 scoped 样式。④ 删除 README 未引用的 10 张旧截图。⑤ 修复 `ci/github-actions.yml` 模板：去掉已不存在的 `test:backend`/Node 后端步骤，改为 Maven 测试（setup-java + MongoDB + Chromium）与 E2E 前构建 Java jar，并同步 `web/README.md`、`AGENTS.md`、`AI-DEVELOPMENT.md` 中的相关描述。验证：`typecheck`（含 `--noUnusedLocals --noUnusedParameters`）通过、`test:web` **42/42**、`build:web` 通过、E2E **4/4**；Java `mvn test` **63/63**、`package` 通过；全部后端接口与行为未改动。

按用户反馈“导出信息不需要隐私或者私密处理了”，移除导出页的全部隐私处理：① `ExportOptionsPanel.vue` 删除「隐私处理」分组（匿名学生姓名、隐藏年级/分组/题目/学生答案/正确答案/解析/图片/知识点/错因/难度/日期）及对应 props/emits，仅保留固定字段、可选字段与「将导出」摘要；② `export-options.ts` 删除 `ExportPrivacyKey/State/Item/Group`、`EXPORT_PRIVACY_GROUPS`、`defaultPrivacy`、`privacyHiddenFieldKeys`，`exportSummaryText` 改为只描述固定字段 + 已选可选字段；③ `export-store.ts` 移除 `privacy` 状态与 `defaultPrivacy`，`DataExportView.vue` 移除 `togglePrivacy`、导出请求体不再发送 `privacy` 字段（后端 `privacy` 参数保持兼容、未改动接口），导出设置弹窗副标题及底部提示去掉隐私字样；④ 清理不再使用的隐私相关 CSS；⑤ 更新 `export-view.test.ts`（断言请求不含 `privacy`、导出设置弹窗不再出现「隐私处理」/隐私选项）与 E2E 第 3 个用例（导出设置弹窗不含「隐私处理」）；⑥ 同步 README 与 HELP.md（导出按所选字段原样导出，不做匿名或隐藏字段处理）。验证：`typecheck` 通过、`test:web` **50/50**、`build:web` 通过；导出请求载荷确认无 `privacy` 字段，控制台 0 错误。

按用户反馈“超管自己没有这一套业务和东西，只管理账号”：① `App.vue` 超级管理员侧栏移除「导入导出」，只保留 管理概览、账号管理、数据审计；② `router.ts` 增加超级管理员角色边界：除 `/admin`、`/admin/*`、`/account`、`/settings`、`/help` 外，访问任何业务路由（含 `/overview`、`/students`、`/bank`、`/intake`、`/similar-find`、`/compose*`、`/report*`、`/export`、`/tasks`）一律回到 `/admin`；③ `DataExportView.vue` 删除超级管理员专属的「直接复制给账号」功能、接收账号加载、报表/画像按角色隐藏等分支（导出页现在只属于普通用户/本地模式，五种导出内容全部可选），`export-store.ts` 清理 transfer 状态与 `ExportBusy` 的 `transfer`；后端 `/api/data/transfer`、`/api/superadmin/users` 等既有接口未改动，仅前端不再提供入口；④ 删除 `export-view.test.ts` 的超管复制用例，新增 `admin-role.test.ts`（超管访问所有业务路由回到 /admin，管理/账号/设置/帮助可达）、`app-shell.test.ts` 增加超管侧栏断言，测试合计 **50/50**；⑤ 同步 README、web README、HELP.md、HELP-ADMIN.md（超级管理员仅管理账号，无业务数据与导入导出，旧 /tasks 也回到管理概览）。验证：`typecheck` 通过、`test:web` **50/50**、`build:web` 通过、Playwright E2E **4/4**。

本轮（Round 10 续 17，导出页固定一屏）记录：按用户反馈“尽量把页面固定住，不要出现页面的上下滑动”，导出模式改用固定高度布局：`#content:has(.cuoti-export-page.is-export-fixed)` 关闭外层滚动（`overflow: hidden; padding-bottom: 0`），`.cuoti-export-page.is-export-fixed` 占满内容区（`height: 100%; min-height: 0; overflow: hidden`），`.cuoti-export-unified` 改为 flex 列：顶部「要导出什么」+ 已勾选分类标签 + 中间挑选区（`flex: 1; min-height: 0`）+ 底部固定操作条。已勾选分类改为一次只显示一个挑选面板（标签切换），学生/题目/组卷/报告的数字列表与已选区卡片各自内部滚动；窗口较矮时中间挑选区最小高度 380px 并内部滚动，页面外框保持固定。原来占高度的「导出字段/隐私」面板和「直接复制给账号」卡片改为底部「导出设置」「复制给账号」按钮打开的弹窗（Teleport 到 body，内部滚动/固定底栏，支持 Esc 与点击遮罩关闭）；「学生关联资料」开关也移入「导出设置」弹窗（仅勾选学生时显示），学生面板高度全部留给候选与已选区。更新 `export-view.test.ts`（分类标签切换、导出设置弹窗、超管复制弹窗）与 E2E 第 3 个用例（分类标签 + 打开导出设置看到学生关联资料/导出字段）。验证：`typecheck` 通过、`test:web` **49/49**、`build:web` 通过、Playwright E2E **4/4**；临时本地实例 + 真实数据浏览器实测：1440×900 下各状态 `#content` 与导出页 `scrollHeight === clientHeight`（外层无滚动条），勾选 5 类后按分类标签切换，列表/已选区内部滚动；1366×768（含成功提示条）外层仍无滚动，仅中间挑选区内部滚动（243/380）；导出设置弹窗固定 824px 高、内容区内部滚动（393/539）；点击「导出所选」发出 1 个混合请求 + 1 个画像分析请求，控制台 0 错误。

本轮（Round 10 续 16，统一导出页）记录：按用户反馈“重新做导出，让导出什么自己选，做到一起也没关系”，把导出页从“按数据类型分成五个 tab、各自导出”改为“勾选要导出的内容 + 统一导出”：顶部新增「要导出什么」可多选卡片（学生 / 题目 / 组卷 / 学习报告 / 画像分析，显示可选数与已选数），勾选后下方才显示对应筛选与挑选面板，取消勾选会清空该类型已选条目；底部固定一条「即将导出」操作条（已选数量/各类数量摘要、清空已选、导出所选）。导出逻辑改为一次提交 `POST /api/data/export`：`studentIds/cardIds/paperIds/reportIds` 合并为一个请求、一个 ZIP；勾选画像分析时沿用既有 `POST /api/data/export/profiles` 单独成包，与原导出包一起下载（未修改任何后端接口）。`ExportOptionsPanel`（导出字段/隐私）从学生、题目面板里抽出为页面底部统一的一块；超管「直接复制给账号」也改为按当前已选的混合内容提交。旧地址 `?tab=students|wrong|papers|reports|profiles` 会打开导出并预选对应内容；`?tab=tasks` 回到导出页。更新 `web/src/lib/export-store.ts`（新增 `exportScopes`、`ExportBusy` 增加 `export`）、`DataExportView.vue`、`export-view.test.ts`（4 个用例覆盖选择面板、混合/画像导出、超管复制、三种模式）与 E2E 第 3 个用例（勾选学生后才出现挑选面板）。验证：`typecheck` 通过、`test:web` **49/49**、`build:web` 通过、Playwright E2E **4/4**；临时本地实例 + 真实数据浏览器验证：初始无面板且导出按钮禁用、勾选 5 类后按“学生→题目→组卷→学习报告→画像分析”顺序出现面板、混合选择后摘要为“学生 2 名/题目 2 道/组卷 1 份/学习报告 1 份/画像分析 1 份”、点击导出发出 1 个混合请求 + 1 个画像分析请求并提示“画像分析单独成包”、导入/历史切换正常、控制台 0 错误。

本轮（Round 10 续 15，移除后台任务界面）记录：按用户反馈“后台任务没必要添加了”，从导入导出中移除“后台任务”模式（顶层恢复为 导出 / 导入 / 历史记录 三个模式），删除 `components/TasksPanel.vue` 及学生导出区的后台导出提示；`/tasks` 旧地址改为重定向到 `/export`；侧栏和页面不再出现后台任务入口。后端 `/api/jobs` 等既有任务接口与 worker 未改动（不增删改接口，仅前端不再提供入口）。更新 `export-view` 测试（仅三种模式、旧 tasks tab 回落学生导出）、E2E 第 3 个用例（验证三种模式、无后台任务入口、`/tasks` 跳回导入导出）及 README / web README / HELP 文档；前端 `typecheck` 通过、`test:web` **49/49**、`build:web` 通过；E2E **4/4**。

本轮（Round 10 续 14，组卷/录入/AI 找同类型题 UI 重规划）记录：按用户反馈：① 组卷页把“筛选题目”从右侧栏移到页面第二行的横向筛选条（学生/类型/专题/错因/标签/状态 + 当前候选数），下方左侧保留试卷实时预览与卷名/答案/日期/范围/保存/导出，右侧依次为“已选题目”（可上移/下移/移除）与“题目”列表（智能推荐/全选/清空/勾选，`compose-selected-count` 移至已选标题处）；同时更新 scoped 样式与 max-height。② 把“AI 找同类型题”从“同类型题录入”中拆出为独立页面：新增 `/similar-find` 路由与 `SimilarFinderView.vue`（加载 dashboard 错题，支持 `?path=` 预选来源，不修改地址栏避免重挂载），侧栏“录入”分组新增“AI 找同类型题”子项（`groupForPath` 自动展开）；`IntakeView` 删除内嵌 `SimilarFinder`，同类型题录入页顶部改为“去 AI 找同类型题”提示条，并清理预览英文眉标（改为“错题预览 / 同类型题预览”）、统一“题目”小节标题；`SimilarFinder` 增加 `standalone` 属性隐藏重复标题、空态文案更新。③ 录入页视觉统一：预览纸张由暖米色改为与全站一致的淡蓝渐变卡片、面板统一 16px 圆角与轻阴影。验证：`typecheck` 通过、`test:web` **49/49**（app-shell 增加“AI 找同类型题”子项/标题断言）、`build:web` 通过；临时本地实例浏览器验证组卷横向筛选条位于第二行、右侧已选与题目列表正常、录入三页（错题/同类型题/AI 找同类型题）布局与跳转正常、同类型题录入不再内嵌 AI 查找、AI 找同类型题独立页来源选择与来源详情正常，控制台 0 错误。

本轮（Round 10 续 13，后台任务并入导入导出）记录：按用户反馈“后台任务是一个概念，而不是一个新建的导航栏”，将后台任务从左侧导航移除并并入「导入导出」页，作为与 导出 / 导入 / 历史记录 并列的第四个模式（`/export?tab=tasks`）；原 `TasksView` 的内容抽取为 `components/TasksPanel.vue`（保留 `tasks-view`、`task-message`、`job-status` 等 testid 与选择学生、后台导出 ZIP、任务列表/进度/取消/重试/下载行为），`TasksView.vue` 删除；`/tasks` 路由改为重定向到 `/export?tab=tasks`；普通用户与超级管理员侧栏均不再显示“后台任务”，学生导出区的提示改为“可切到「后台任务」”。同时更新 `export-view` 测试（新增后台任务模式断言）、`app-shell` 测试（侧栏不含后台任务）与帮助/README 文档。验证：`typecheck` 通过、`test:web` **49/49**、`build:web` 通过；Playwright E2E **4/4**（含 `/app/#/tasks` 重定向后提交后台导出并下载的用例）。

本轮（Round 10 续 12，个人资料去学校与界面重做）记录：① 个人资料页不再显示/编辑“学校”：移除查看态信息项与编辑表单中的学校输入；不修改后端接口与请求结构（form.school 仍随 PATCH 原样回传，已有学校数据保留，实测保存其它字段后 users.profile.school 仍为原值）；帮助文档同步去掉个人资料中的学校说明。② 整体 UI 重做（“清爽现代”）：调整 `web/src/styles/cuoti.css` 的浅色/深色 token（钴蓝主色 #2f6bed / 深色 #7aa5ff、柔和蓝灰背景 #f4f6fb / 深色 #0b1220、更清晰的边框与语义色）；品牌标记改为渐变钴蓝方块 + 白色图标；侧栏当前项改为强调色 + 渐变浅底 + 3px 指示条，二级子项用轻量胶囊高亮、不再叠加左指示条；侧栏新增 SVG 图标（`components/NavIcon.vue`：学生/题库/录入/组卷/报告/导入导出/后台任务/管理概览/账号管理/数据审计），账号按钮无头像时显示首字圆形占位；顶栏标题/副标题层级、卡片柔和阴影、按钮渐变主色与悬停、输入框 focus 环随 token 更新；`DESIGN-SYSTEM.md` 同步 token 表。③ 验证：前端 `typecheck` 通过、`test:web` **48/48**、`build:web` 通过；临时 auth 实例浏览器验证浅色/深色两套主题、侧栏 10 个 SVG（含分组箭头）、个人资料查看/编辑均无“学校”、保存后学校数据保留、设置/导出/学生/题库页面渲染正常、控制台仅未登录时预期 401。

本轮（Round 10 续 11，撤回接口改动）记录：按用户要求“不要擅自添加原来没有的修改接口”，撤回 `TransferImportService.previewImportPackage` 的返回字段改动与 `TransferImportIntegrationTest` 中对应断言（两文件恢复到 42667a7 基线，接口路径与请求/响应字段保持原样）。导入预览详情改由前端实现：新增 `web/src/lib/import-details.ts`，用浏览器原生 `DecompressionStream('deflate-raw')` 读取用户刚选择的数据包（ZIP）中的 `cards.json`/`papers.json`/`reports.json`/`documents.json`，按导入预览返回的顺序补全题面、答案、解析、备注、来源、标签、图片数、组卷题目、报告摘要与文档摘要，并用原题面重算列表摘要（保留负号、括号等数学符号）；解析失败时静默回退为原预览，不影响导入流程。新增 `tests/frontend/import-details.test.ts`（3 项：deflate 压缩 ZIP 解析与补全、stored 条目与缺失文件、非法 ZIP 回退），前端 `test:web` **48/48**、`typecheck`/`build:web` 通过；后端 `mvn test` **63/63**、`package` 通过；临时库用真实导出包验证：`/api/data/import/preview` 返回字段与基线一致（卡片无 questionDetail/answer/analysis，组卷无 items，报告无 summary，文档无 preview），而界面仍能展开题目/组卷/报告/文档详情且列表题面保留负号，确认导入成功、控制台 0 错误。

本轮（Round 10 续 10，间距与全站细节美化）记录：按用户截图反馈修复账户安全卡片间距——`AccountSettingsPanel` 外层改为 `display: grid; gap: 14px`，安全卡片与“退出登录”卡片不再粘连；安全操作卡片间距 16px，提示信息样式为独立横幅；`SettingsView` 页面设置 tab 统一 14px 间距，`cuoti-export-tabs` 改为 `align-self: flex-start`（分段控件按内容宽度显示，不再整行留白）。全站去除下划线：`a { text-decoration: none }`，移除 `.cuoti-md a`、`.cuoti-link`、`.cuoti-provider-link:hover`、登录页链接 hover、题卡 AI 错误链接及导出/AI 设置文字按钮的下划线，Markdown/帮助链接改用强调色区分；数据类型标签、学生详情 tab 保持无下划线选中态。全局美化：`cuoti-panel`/`cuoti-account-card` 轻阴影、按钮与侧栏过渡、`:focus-visible` 统一焦点环、`.v2-view` 淡入动效（遵守减少动效设置）、细滚动条、侧栏当前项加粗；帮助文档链接颜色。验证：`typecheck` 通过、`test:web` 45/45、`build:web` 通过；临时 auth 实例浏览器验证安全卡片与退出卡间距 14px、三张安全卡间距 16px、设置页卡片间距 14px、分段/标签控件按内容宽度显示、全站无下划线（遍历 a/button/summary/tab 的 text-decoration-line）、学生详情 tab 为胶囊且无下划线，控制台仅未登录时 `/api/account` 预期 401。
本轮（Round 10 续 9，导入预览详情与文字导航）记录：针对“导入导出的设计”和“文字导航少用下划线”的反馈：① 导入预览弹窗中题目、组卷、学习报告、其他文档每条记录新增「查看详情」（独立于勾选标签的 details 元素）：题目展示题面、答案、解析、备注、来源、标签、图片数（导出时隐藏的字段不显示）；组卷展示题目列表（题面/专题/知识点/日期）；报告展示统计周期与摘要；文档展示内容摘要。（导入预览详情后来按用户要求改为纯前端从所选 ZIP 解析补全，不再改动后端导入预览接口，见续 11。）② 文字导航去下划线：导入导出数据类型标签的选中态由下划线改为强调色+字重；学生详情的「错题记录 / 画像分析 / AI 分析」由下划线 tab 改为分段胶囊；导出页“全选/取消全选”与 AI 设置底部按钮去掉 hover 下划线。前端 `test:web` 45/45（`export-view` 增加导入详情断言）、`typecheck`/`build:web` 通过；`mvn test` 63/63、`package` 通过；E2E 4/4；临时库用真实导出包 → 导入预览验证题目/组卷/报告/文档详情展开、负号保留与无控制台错误。

本轮（Round 10 续 7，界面再精简）记录：按用户要求把「总览」从左侧导航移除——总览页保留，点击左上角「错题系统」品牌即可回到总览（超级管理员仍保留「管理概览」导航项，品牌同样指向管理概览）；路由与交互不变。同时做界面精简：导入导出「数据类型」标签改为次级文字标签（顶层 导出/导入/历史记录 仍为分段控件），拉开层级；历史记录面板去掉重复的标题/眉标，刷新并入工具栏；设置/个人资料去掉英文装饰眉标并精简说明；学生导出底部说明合并；后台任务顶部说明缩短；若干筛选说明与空态文案精简。

本轮（Round 10 续 6，整体 UI 重规划）记录：按用户要求重新规划整体界面并保持现有功能与后端接口不变。① 导航：普通用户/本地模式侧栏为 总览、学生、题库、录入（错题/同类型题）、组卷、报告、导入导出（单个链接，固定在报告下面）、后台任务（在导入导出下面）；超级管理员为 管理概览、账号管理、数据审计、导入导出、后台任务；左侧导航移除 个人资料、帮助、AI 设置，各组仍独立展开/收起。② 顶栏：只保留 太阳/月亮图标主题切换、设置、帮助、账号头像/显示名 → 个人资料；移除全局刷新与退出，退出登录移至「设置 → 账号设置」；新增 `lib/theme.ts` 供顶栏与页面设置共用主题状态。③ 新增 `SettingsView`（`?tab=account|page|ai`）：账号设置由 `AccountSettingsPanel` 承接原 `AccountView` 的账户安全、改密弹窗、邮箱/注销申请与撤回、退出登录；页面设置提供主题与默认每页条数（学生 6/12/24/48、题库 5/10/20/50、错题记录 5/10/20，读写 `cuoti-page-sizes-v5`，可恢复默认）；AI 设置内嵌原 `AiSettingsView`。`AccountView` 精简为只编辑个人资料（头像裁剪、资料表单），移除刷新/退出/账户安全。④ 导入导出重做：顶层「导出 / 导入 / 历史记录」三模式，导出再按数据类型（学生、题目、组卷、报告、画像分析）各走对应接口；画像分析从原学生子 tab 提为独立数据类型（`/api/data/export/profiles`，超管隐藏 报告/画像）；导入区只在导入模式显示；历史记录独立；保留既有导出/导入/历史/超管复制行为与 `export-tab-*`、`*-panel`、`import-preview`、`import-confirm`、`history-*` 等 testid（画像面板新增 `profiles-panel`，模式 tab 为 `export-tab-export|import|history`）；URL query 同步 `students|wrong|papers|reports|profiles|import|history`。学生导出区提示“人数较多/资料包较大时到后台任务提交后台导出”，`TasksView` 顶部说明后台任务用于耗时较长的学生完整资料包导出与 PDF 生成、轻量导出/导入请在导入导出完成。⑤ 新增 `lib/ai-run.ts` + `components/AiRunModal.vue`（挂载于 App）：AI 操作前弹出确认框，读取 `/api/settings/ai`，可临时选择模型配置、提示词大纲、分析标准并展开最终提示词预览；无可用模型时提示并给出「设置 → AI 设置」链接（`/settings?tab=ai`），录入页“AI 分析并填入”保留“用本地规则分析”兜底；确认返回 `{configId, standardId, promptOverride}`，取消不调用。已接入：错题录入 AI 分析、同类型题录入分析、同类型题查找/分析面板、题卡详情 AI 分析/找同类型题/同类型题分析、学生画像 AI 分析、报告生成；`ReportView` 删除内联“AI 生成设置”面板。⑥ 更新帮助文档（`HELP.md`、`HELP-ADMIN.md`）中导航、顶栏、设置/个人资料/导入导出/后台任务/AI 确认框说明；前端新增 `tests/frontend/ai-run.test.ts`（3 项），`app-shell.test.ts` 增加导航顺序与顶栏断言，`export-view.test.ts` 适配新模式/画像独立数据类型。验证：`typecheck` 通过、`test:web` **40/40**、`build:web` 通过；Java `mvn test` **63/63**、`package` 通过；Playwright E2E **4/4**；临时库（`cuoti_dev_uiredesign`）+ 临时 home 的隔离 Java 实例（auth 模式，演示账号）用浏览器验证超管/普通用户两套导航、顶栏图标主题切换、设置三 tab（含改密/申请/退出入口、主题与每页条数读写、内嵌 AI 设置）、个人资料页只留资料、导入导出三模式与五类数据类型（超管隐藏报告/画像）、后台任务说明、报告/录入/学生画像的 AI 确认弹窗（字段、预览与取消）等，除未登录时 `/api/account` 的预期 401 外无控制台错误。

本轮（Round 9，用户请求“修复超级管理员的权限”）记录：`mvn test` **53/53** 通过（新增 `SuperAdminIntegrationTest` 2 项：匿名/普通用户调用超管接口分别 401/403，超级管理员注册审批、账号分页筛选/修改/冻结/注销归档、账号申请提交与审批、数据审计摘要/归档/账号详情/审计日志）；`mvn -DskipTests package` 成功。新增 Java 版：`/api/admin/users`、`/api/admin/users/review`、`/api/superadmin/users`（GET 列表与 `adminView=1` 分页、PATCH、DELETE、`delete-batch`）、`/api/superadmin/account-requests`（GET 分页、`review`、`delete`、`delete-batch`）、用户侧 `/api/account/requests`（GET/POST/PATCH/`withdraw`）、`/api/superadmin/data-audits`（摘要/归档详情/账号详情）、`/api/superadmin/audit/logs`；注销时把学生/题卡/组卷/文档/快照归档到 `data_audit_records` + `data_audits` 后删除工作区数据，并写 `account_audit` 与 `data_audit_log`。其他权限端点（`/api/asset` 超管限定、`/api/help` 管理员帮助、`/api/data/transfer` 仅超管）保持不变并有测试覆盖。当时仍缺（随后已由本轮追加完成）：注册/验证码/找回/身份绑定、`PATCH /api/account`；其余仍缺：详细审计分栏接口、`/api/mongo/sync`。

本轮（Round 8，最后一轮）记录：`mvn test` **45/45** 通过（新增导入集成 3 项、任务 worker 开关 1 项）；`mvn -DskipTests package` 成功。新增 Java 版：数据导入预览/确认/直接导入（`POST /api/data/import/preview|confirm|import`）、直接复制给账号（`POST /api/data/transfer`，仅超管）、`CUOTI_JOB_WORKER=0` 任务 worker 开关（混合切流时只让一端跑 worker）；新增 `JAVA-CUTOVER.md`（阶段 A 混合路由、灰度步骤、验证清单、回退方案、未迁移缺口）与 `Caddyfile.hybrid` 示例；文档链接检查通过。仍由 Node 承担：`/api/data/export` 的按题目/自定义字段/匿名选项与 `/api/data/transfer` 的按题目选择、后台 `data-export` 的非学生选择方式、账号完整功能与审计、`/api/mongo/sync`。**未做真实数据的切流演练**；旧版页面与混合路由的浏览器端到端回归尚未执行，切流前需按 `JAVA-CUTOVER.md` 3.3 在预发环境走一遍。

Round 7 记录：`mvn test` **41/41** 通过（新增画像与帮助集成 3 项、导出集成 4 项）；`mvn -DskipTests package` 成功。新增 Java 版：学生画像历史（含默认标题与启动回填）、`GET /api/help`、旧版同步导出（按学生完整包 / 组卷报告 PDF-only 包 / 画像包）、导出与导入历史、导入 PDF 下载；并修正导出历史 `kind` 与 Node 一致（`cuoti-profile-export` → `profiles`）。

Round 6 记录：`mvn test` **34/34** 通过（新增 AI 分析集成 6 项，模型上游为本地 stub）；`mvn -DskipTests package` 成功；前端 typecheck 与 build 在 G 盘通过且无产物差异。Round 5 完成工作区集成 7 项与种子库真实数据 API 烟测。
