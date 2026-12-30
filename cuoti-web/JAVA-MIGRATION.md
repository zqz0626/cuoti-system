# 后端 Java 迁移方案（Spring Boot）

> 决策时间：**2026-12-30**。按用户要求，后端从 Node.js 渐进迁移到 **Java / Spring Boot**，以便用 IntelliJ IDEA 阅读和开发；前端继续保持 **Vue 3 + TypeScript + Vite** 不变。迁移期间 Node 后端（`server.js` + `lib/`）保留为可回退实现，未完成功能仍由 Node 承担。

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

## 3. 已完成（Phase J1 + J2）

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
| 数据导出任务（data-export） | ✅（学生范围） | `DataExportService` 移植 `buildExportPackage` 的**按学生导出默认完整资料包**：students/cards（含图片拆包）/profiles/papers/reports/documents/importedFiles、组卷与报告 PDF、manifest/README、`data_exports` 历史、`data_audit_log` 审计；ZIP（`StoreZip`）与 Node `lib/zip.js` 的 STORED 格式同构，已用 Node `previewImportPackage` 与真实 `importExportPackage` 验证可导入。暂不支持只选择题卡/组卷/报告、自定义字段、匿名/隐藏字段（提交时返回明确中文 400），这些仍走 Node |
| 数据导出目录 | ✅ | `GET /api/data/export/catalog`（`exportCatalog`）：供 Vue 后台任务页列出学生及各类资料数量；字段清单来自 Node 导出的 `export-field-groups.json`（`npm run java:sync-export-fields`） |
| 静态页面 | ✅ | `/` 旧版页面壳、`/app/` Vue 页面、`/login` 等；`public/` 原样复用 |
| 空库管理员初始化 | ✅ | Mongo 空库 + `CUOTI_PASSWORD` 时按 Node users 文档结构创建 super_admin（已有账号不动） |
| 测试 | ✅ | `mvn test` **21/21**：Node 兼容黄金向量 3 + 基础 API 集成 6 + 提示词解析 2 + AI 设置/连接测试（本地 stub 上游）4 + 后台任务集成 6（PDF 任务真实渲染并下载、数据导出 ZIP 逐项校验与历史/审计、导出目录、取消/重试/错误脱敏/跨 owner 隔离）；均使用临时库/临时 home 并清理 |
| 浏览器验证 | ✅ | 用 `scripts/dev-seed.mjs` 的临时数据启动 Java 服务：Playwright 验证 `/app/` 总览（学生=2）、学生详情、题库筛选；**AI 设置页**完成模型配置保存（密钥不回显）、默认标准只读、自定义标准/大纲新增编辑删除、设为默认、最终预览合并与页面内确认删除；**后台任务页**从 catalog 勾选学生提交数据导出、等到成功并下载 ZIP；全程控制台 0 错误。下载的 ZIP 再用 Node `previewImportPackage` 与真实 `importExportPackage`（临时库）导入验证：1 学生 / 3 题卡（同类题关联 ID 正确重映射）/ 1 组卷 / 1 报告 / 导入记录与审计各 1 条 |

**已验证可用的前端页面（Java 后端）**：新版 `/app/` 的「总览、学生、题库（只读筛选/搜索）、后台任务（catalog/提交/轮询/下载）、AI 设置（完整读写/测试连接/预览）」全部可用；旧版 `/` 只有登录/首页框架，其余旧版业务 API 仍会 404。

## 4. 未迁移清单（后续阶段）

### Phase J2：AI 设置 + 后台任务（✅ 已完成）
- ✅ `GET/POST /api/settings/ai`、`/api/settings/ai/*` 已全部迁移；`resolvePromptSettings` 已移植；测试见 `PromptSettingsTest`、`AiSettingsIntegrationTest`。
- ✅ `lib/job-queue.js` → `JobQueueService`：Mongo `generation_jobs` 原子领取、`job_files` GridFS、并发（`CUOTI_JOB_CONCURRENCY`，默认 2）、轮询（`CUOTI_JOB_POLL_MS`，默认 1000ms）、租约回收（10 分钟）、7 天过期清理、失败重试、错误脱敏；`/api/jobs` 全套接口（创建 202、列表/详情、下载、取消/重试及与 Node 相同的中文错误文案）。
- ✅ PDF：`PdfService` 用 `ProcessBuilder` 调 Edge/Chrome/Chromium（`--headless=new --print-to-pdf`），30s 超时、`%PDF-` 校验、临时目录清理；并发限制 `CUOTI_PDF_CONCURRENCY`（默认 2）；浏览器路径 `CUOTI_CHROME` / `CUOTI_EDGE`。
- ✅ `data-export` 任务：按学生导出默认完整资料包 + 导出目录接口（见第 3 节）。**范围限制**：只支持 `studentIds` 选择与默认完整字段；提交非空 `cardIds/paperIds/reportIds`、`fields` 数组或含 true 的 `privacy` 时返回明确 400（Node 版本继续支持这些选项）。
- 说明：`CUOTI_NO_SANDBOX=1` 仍可显式开启；Java 版在 Windows 上也会给 Chromium/Edge 加 `--no-sandbox`（由 JVM 启动的浏览器在部分 Windows 环境不带该参数会卡住直至超时；输入是本地生成/已登录用户提交并写入临时文件的 HTML）。

### Phase J3：工作区核心业务
- 学生、题卡、同类型题 CRUD（`/api/students`、`/api/cards`、`PATCH /api/card`、`/api/card/review`、`/api/similar/*`）；题卡图片读取 `/api/asset`。
- 组卷 `/api/papers`、`/api/paper` 系列、`/api/paper/result`。
- 报告/画像/文档/历史（`/api/reports/*`、`/api/documents`、`/api/students/profile-analyses`）。

### Phase J4：AI 分析与导出导入
- `/api/analysis`、`/api/analyze`、`/api/similar/find|analyze`、`/api/analysis/scenarios`（模型调用、超时/错误脱敏/并发上限、提示词拼装）。
- `POST /api/data/export`、`/api/data/export/profiles`、导出历史 `/api/data/export/history`、导入预览/确认、`/api/imported-files/:id`、`/api/data/transfer`；补齐 Java 版后台导出的其余选择方式（题卡/组卷/报告、自定义字段、匿名）。（`GET /api/data/export/catalog` 已在 J2 迁移。）
- 数据审计/注销归档接口（超管）。

### Phase J5：账号全功能与运维
- 注册（邮箱验证码 + 审批）、找回密码、邮箱验证码登录、身份绑定/修改邮箱、个人资料/头像（GridFS `account_avatars`）、账号管理/审批/批量操作、账号审计、`data_audit_log` 写入、登录成功审计记录（Java 目前只更新 `lastLoginAt`，尚未写 `account_audit`）。
- `CUOTI_ACCESS_LOG` 访问日志、`/api/help`、`/api/mongo/sync`（谨慎，不作为自动化测试）。
- Dockerfile 多阶段构建（Maven build → JRE 21 + Chromium；保留 Node 镜像直到切流完成）。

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

- **未迁移接口**：除 J1/J2 列表外的 API 在 Java 中会返回 404；旧版页面的大部分操作、旧版导入导出页面、工作区写操作等暂不可用 → 目前只适合演示/验证 `/app/` 的总览/学生/题库/后台任务/AI 设置与登录，不适合直接替换生产 Node。
- **后台任务范围差异**：Java 版 `data-export` 目前只支持按学生导出默认完整字段（限 `studentIds`），其它选择方式由 Node 版本承担；`pdf` 任务完全等价。两端共用 `generation_jobs` 集合与 `job_files` GridFS，但**切流期间只让一端执行任务**。Java 版 PDF 在 Windows 上也带 `--no-sandbox`（见 J2 说明）。
- **审计日志**：Java 登录暂未写 `account_audit`（`login_success`），J5 补齐；不影响登录本身。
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
```

本轮记录：`mvn test` **21/21** 通过（含后台任务 PDF/数据导出集成测试、真实 Edge 渲染与 Node 端导入验证）；Java 服务 + 种子库浏览器 smoke 通过（总览/学生/题库/AI 设置/后台任务，见第 3 节）；Node 侧 4 条 Playwright E2E 仍全部通过（后端仍为 Node）。
