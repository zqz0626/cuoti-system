# cuoti-web Java 切流与回退方案（Phase J6）

> 目标：把生产流量从 Node 后端**分阶段**切到 Java 后端（Spring Boot 3 + MongoDB），
> 全程保留 Node 可回退、共用同一份数据，不双写、不双端跑任务。
>
> 当前状态（Round 8）：核心业务接口已迁到 Java（见 [JAVA-MIGRATION.md](./JAVA-MIGRATION.md) 第 3 节），
> 仍有部分接口只由 Node 提供（见本文第 5 节）。因此**推荐的切流方式是混合路由（阶段 A）**，
> 而不是一次性停掉 Node；只有第 5 节的缺口补齐并验证后，才进入阶段 B（全量 Java、停 Node）。

## 1. 切流原则

1. **单一数据源**：两端连接同一个 MongoDB（相同 `MONGODB_URI` / `MONGODB_DB`），不复制、不双写；数据目录（`config.json` 的 `root`、`CUOTI_HOME`）必须是两端都能读到的同一份。
2. **统一会话**：两端使用相同的 `CUOTI_SESSION_SECRET`，登录 cookie（`cuoti_session`，HMAC）才能互认；切换路由时用户不会掉线。`CUOTI_SECURE_COOKIE=1` 保持一致。
3. **只能一端跑后台任务**：两端都会轮询 `generation_jobs` 并领取任务。阶段 A 让 **Node 继续运行 worker**，Java 必须用 `CUOTI_JOB_WORKER=0` 启动（队列仍会初始化，`/api/jobs` 接口可读，只是不领取任务）；进入阶段 B、停掉 Node 之后，Java 去掉该变量重启即可接管任务。
4. **先只读、后写入**：先让 Java 接管健康检查、状态查询，再接管工作区读写与 AI 调用；每一步都可单独回退。
5. **灰度可回退**：路由全部集中在 Caddy 的 `@java` 匹配器里；回退就是恢复原来的 `Caddyfile` 并 reload，数据无需迁移。
6. **不碰真实数据做测试**：迁移验证只在临时库/临时 `CUOTI_HOME` 上进行（现有 45 项自动化测试即如此）；切流前的真实数据对比只做只读查询或备份后副本。

## 2. 切流前准备（阶段 0）

### 2.1 备份

- MongoDB：`mongodump --uri="<MONGODB_URI>" --db="<MONGODB_DB>" --out=/backup/cuoti-<日期>`（或在云控制台做快照）。确认备份可恢复。
- `CUOTI_HOME`（默认 `~/.cuoti-system` 或 docker 的 `/data/.cuoti-system`）：包含 `config.json`、`mongo.json`、`ai-settings-accounts/<ownerId>.json` 等；连同 `config.json` 里 `root` 指向的题库目录一起备份/确认可读。
- 记录当前 Node 版本与 `.env`（**不要**把密钥写进工单/日志/提交）。
- 确认生产环境 Node 的启动方式（systemd / pm2 / docker compose），回退时要能一键拉起。

### 2.2 构建 Java 产物

在构建机（JDK 17+、Maven 3.9+、可访问 Maven 仓库）：

```bash
cd backend-java
mvn test                 # 期望 45 项全部通过（MongoDB 不可达的集成测试会跳过，生产构建机请保证本地/临时 Mongo 可达）
mvn -DskipTests package  # 产出 target/cuoti-web-server-0.1.0-SNAPSHOT.jar
```

把 jar 与 Node 的 `public/` 目录一起部署到服务器（Java 默认从工作目录 `../public` 读取静态资源，可用 `CUOTI_PUBLIC_DIR` 指定）。IDEA 中运行方式见 [backend-java/README.md](./backend-java/README.md)。

### 2.3 启动 Java（只挂内部端口，不接流量）

```bash
export CUOTI_SESSION_SECRET='<与 Node 相同的值>'
export MONGODB_URI='<与 Node 相同的 URI>'          # 若 Node 通过 mongo.json 配置，Java 也会读取 CUOTI_HOME/mongo.json
export MONGODB_DB='<与 Node 相同的库名>'
export CUOTI_HOME='<与 Node 相同的 CUOTI_HOME>'
export CUOTI_WEB_PORT=8080                        # 与 Node 的 8787 区分，Caddy 内部转发
export CUOTI_SECURE_COOKIE=1
export CUOTI_JOB_WORKER=0                         # 阶段 A 必须：任务 worker 留给 Node
# 注册/登录/改密/找回密码的邮箱验证码需要与 Node 相同的 SMTP 配置（未配置时验证功能返回 503、registrationEnabled=false）
export CUOTI_SMTP_HOST='<SMTP 主机>'
export CUOTI_SMTP_PORT='465'
export CUOTI_SMTP_USER='<SMTP 用户名>'
export CUOTI_SMTP_PASS='<SMTP 密码或授权码>'
export CUOTI_SMTP_FROM='错题系统 <noreply@example.com>'
# 可选：CUOTI_SMTP_SECURE（默认按端口 465/587）、CUOTI_SMTP_STARTTLS（默认开启）、CUOTI_SMTP_TLS_INSECURE、CUOTI_SMTP_TIMEOUT_MS
export CUOTI_NO_SANDBOX=1                         # 仅 Linux/容器中按现有 Node 部署需要时设置
export CUOTI_CHROME=/usr/bin/chromium             # 按实际浏览器路径；或 CUOTI_EDGE
java -jar target/cuoti-web-server-0.1.0-SNAPSHOT.jar
```

Windows 本机对照：仓库根有 `start-java.ps1`（默认 8080，可 `-Port`），运行前同样要设置上述环境变量；`start-java.ps1` 会加载 `.env` 但不覆盖已有环境变量。

启动后先直连验证（**只读**）：

```bash
curl -s http://127.0.0.1:8080/api/health
curl -s http://127.0.0.1:8080/api/mongo/status
# 用 Node 已登录的 cookie 调 Java：应返回同一个账号
curl -s -H "Cookie: cuoti_session=<Node 的 cookie>" http://127.0.0.1:8080/api/account
# 用 Java 登录拿 cookie（注意：会写 lastLoginAt 与登录限流计数）
curl -s -c /tmp/java-cookie.txt -H 'Content-Type: application/json' \
  -d '{"account":"<账号ID或邮箱>","password":"<密码>"}' http://127.0.0.1:8080/api/login
curl -s -b /tmp/java-cookie.txt http://127.0.0.1:8787/api/account     # 同一个 cookie 在 Node 也有效
```

要点：`/api/health` 的 `jobQueueReady` 为 true（队列已初始化）；Java 日志应出现“后台任务 worker 已禁用（CUOTI_JOB_WORKER=0）”。**不要在 Java 与 Node 都运行 worker 的情况下提交任务。**

### 2.4 只读对比（在副本或只读请求上）

- `/api/health`、`/api/mongo/status`、`/api/account`、`/api/dashboard`、`/api/taxonomy`、`/api/papers`、`/api/documents`、`/api/reports/saved`、`/api/settings/ai` 等 GET 接口分别请求 Node 与 Java，比较 JSON（字段名、空值、数字类型、时间格式）。Java 的日期统一为 ISO 字符串（`yyyy-MM-dd'T'HH:mm:ss.SSS'Z'`）。
- 重点页面：`/app/` 总览/学生/题库/后台任务/AI 设置（Vue 3），以及旧版 `/` 的学生/题卡/组卷/报告/画像/AI 分析/帮助/导出页手测。
- **AI 链路必须用真实模型配置各跑一次**：错题分析、找同类型题、同类型题分析、录入草稿（本地 stub 只验证了 Java 侧逻辑与错误包装）。
- PDF：用真实组卷/报告各导出一次（Java 用本机 Edge/Chrome 无头打印；Windows 上带 `--no-sandbox`，见 README）。
- 数据导入还原：用一份**副本库**导出的 ZIP 走「选择文件 → 预览 → 勾选 → 导入」，核对人数/题卡/组卷/报告/画像/导入文件计数与重名改名；不要拿生产库做测试。

## 3. 阶段 A：混合路由切流

### 3.1 路由划分

用仓库根目录的 [Caddyfile.hybrid](./Caddyfile.hybrid) 作为起点：`@java` 匹配到的请求转给 Java（示例 `cuoti-java:8080`），其余全部给 Node（示例 `cuoti:8787`）。

| 归属 | 接口 |
|---|---|
| **Java**（已完全迁移、契约对齐） | `/api/health`、`/healthz`、`/api/auth/config`、`/api/login`、`/api/account`、`/api/logout`、`/logout`；`/api/mongo/status`、`/api/mongo/sync`、`/api/dashboard`；`/api/settings/ai*`；`/api/jobs*`（接口；worker 仍由 Node 执行）；`/api/taxonomy`；`/api/students`、`/api/students/profile-analyses`、`/api/student`；`/api/cards`、`/api/card`、`/api/card/review`、`/api/asset`；`/api/papers`、`/api/paper`、`/api/paper/result`；`/api/reports/saved`、`/api/reports/weekly`、`/api/reports/profile`、`/api/documents`、`/api/export/pdf`；`/api/analysis`、`/api/analysis/scenarios`、`/api/analyze`、`/api/similar/*`；`/api/help`；`/api/data/export`（完整选项：按题目/自定义 `fields`/匿名隐藏 `privacy`/学生与其他范围混选）、`/api/data/transfer`（含按题目 `cardIds` 复制）、`/api/data/export/catalog`、`/api/data/export/history`、`/api/data/export/profiles`、`/api/data/import`、`/api/data/import/preview`、`/api/data/import/confirm`、`/api/data/import/history`、`/api/imported-files/*`；超级管理员：`/api/admin/users`、`/api/admin/users/review`、`/api/superadmin/users`（含 `delete-batch`）、`/api/superadmin/account-requests`（含 `review`/`delete`/`delete-batch`）、`/api/superadmin/data-audits`、`/api/superadmin/audit/logs`（完整筛选/分页/合并日志）、`/api/superadmin/audit/accounts`（账号审计汇总筛选/排序/分页）、`/api/superadmin/audit/account|account-item|archive|archive-item`（审计详情与归档分栏）；用户侧 `/api/account/requests`（GET/POST/PATCH）与 `/api/account/requests/withdraw`；登录与验证：`POST /api/register`、`/api/register/email/send`、`/api/auth/login-code/send|verify`、`/api/auth/password/send|reset`、`PATCH /api/account`、`GET /api/account/avatar/*`、`POST /api/account/password`、`/api/account/password/email-code`、`/api/account/identities/send-code|verify`（与 Node 一致 403 提示走账号申请） |
| **Node**（阶段 A 保留） | `/api/superadmin/*` 中其余未列接口；旧版 `/` 页面、Vue `/app/` 静态资源及登录/注册/重置密码页面壳（旧页面迁 Vue 后删除）；同步导出完整选项、按题目复制、后台 `data-export` 与 `/api/mongo/sync` 已由 Java 提供 |
| **共享数据** | 两端读写同一 MongoDB 集合与 GridFS（`generation_jobs`/`job_files`）；`CUOTI_HOME/ai-settings-accounts/<ownerId>.json`、`config.json`/`mongo.json` 共用；登录 cookie 互认 |

说明：

- `/api/data/export`（含按题目/自定义字段/匿名/混选）、`/api/data/transfer`（含按题目复制）、后台 `data-export` 的完整选项已在 Java 实现并通过集成测试（`ExportOptionsIntegrationTest`），该接口可以整体走 Java；`/api/data/export/profiles` 与 `/api/data/import*`、`/api/imported-files/*` 也已按旧前端调用方式验证。
- `/api/jobs*` 的 HTTP 接口在 Java 上可用，但任务由 Node 进程的 worker 领取执行（`generation_jobs` 格式兼容）。如果阶段 A 想更保守，也可以把 `/api/jobs*` 从 `@java` 中移除，走 Node。
- 静态页面（`/`、`/app/`、`/login` 等）阶段 A 仍由 Node 提供；页面里发起的 `/api/*` 请求会按路径被 Caddy 分流。

### 3.2 切换步骤（建议按 3 个小步灰度）

1. **只读流量**：先把 `/api/health`、`/healthz`、`/api/mongo/status`、`/api/account`、`/api/auth/config`、`/api/dashboard` 放进 `@java`（其余先留 Node），`caddy reload`。
   - 观察 24h：5xx、登录态异常、看板数据与 Node 对比。
2. **AI 设置与只读/低风险接口**：加入 `/api/taxonomy`、`/api/settings/ai*`、`/api/papers`、`/api/documents`、`/api/reports/*`、`/api/help`、`/api/data/export/catalog`、`/api/data/export/history`、`/api/data/import/history`、`/api/jobs*`（worker 仍 Node）。观察 AI 设置读写/测试连接、预览。
3. **写入与 AI 调用**：加入学生/题卡/组卷写入、`/api/reports/saved`、`/api/export/pdf`、`/api/analysis*`、`/api/analyze`、`/api/similar/*`、`/api/students/profile-analyses`、`/api/data/export/profiles`、`/api/data/import*`、`/api/imported-files/*`。观察错误率、任务队列、PDF 成功率、导入计数。

每次 reload 命令（按部署方式选一种）：

```bash
caddy reload --config /etc/caddy/Caddyfile               # 裸机/容器内
docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile   # docker compose 部署
```

### 3.3 切流后验证清单

- [ ] 未登录访问受保护接口 401；`/api/auth/config` 与登录页行为正常。
- [ ] 登录：Node 页面登录 → `/api/account`（Java）返回同一用户；退出 `/api/logout` 后 cookie 失效。
- [ ] `/app/` 总览、学生、题库筛选、后台任务（提交 `data-export`、轮询、下载 ZIP）、AI 设置（读取/保存/测试连接/预览）正常。
- [ ] 旧版 `/`：学生增改、题卡新增/编辑/复习、组卷/结果、报告保存/删除、周报/画像汇总、同步 PDF。
- [ ] 画像历史列表/保存/改名/删除；`/api/help` 返回内置说明与根目录附加文档。
- [ ] AI：真实模型错题分析、找同类型题、同类型题保存/分析、录入草稿（含仅图片）。
- [ ] 导出：按学生导出 ZIP、同步导出完整选项（按题目/自定义字段/匿名/混选走 Java）、组卷/报告 PDF-only、画像包、导出/导入历史；导入预览→勾选→确认导入、导入 PDF 下载、同一导出包重复导入被拒。
- [ ] 超级管理员：旧版 `/` 的超管概览/账号管理/数据审计——注册审批通过/拒绝、账号改名与冻结、注销并归档、账号申请分页与审批、数据审计摘要/归档详情/账号详情；普通用户访问超管接口返回 403「需要超级管理员权限」，未登录返回 401。
- [ ] 登录与验证（需配置 `CUOTI_SMTP_*`）：注册邮箱验证码 → 提交注册（approval 模式为待审批）→ 超管审批 → 密码登录；邮箱验证码登录；登录后修改密码（旧会话/旧密码失效）；找回密码（旧会话/旧密码失效）；个人资料保存与头像上传/替换/读取；修改邮箱提示走账号申请。
- [ ] 后台任务：Node worker 正常领取并完成（`/api/jobs` 列表/下载/取消/重试），未出现双端同时执行任务。
- [ ] 日志：Java 无未处理异常；Caddy 无 502/504；MongoDB 无异常增长；错误率与 Node 基线相当。

## 4. 回退方案

### 4.1 混合期回退（阶段 A，分钟级）

1. 恢复原来的 `Caddyfile`（仅 `reverse_proxy cuoti:8787`），或从 `Caddyfile.hybrid` 中删掉 `@java`/`handle @java` 两段；
2. `caddy reload`（同 3.2 的命令）；
3. 用 3.3 的前几项复验：登录、`/api/account`、看板、工作区读写、后台任务。

因为 Caddy 直接切回 Node，且两端共用同一个 MongoDB 与 `CUOTI_HOME`，**无需数据回滚**：Java 期间写入的文档（含 `importedFrom` 等附加字段）与 Node 兼容；Java 写入的 `data_imports`、`data_exports`、`data_audit_log` 记录 Node 也可读取。回退后 Java 可保留运行（`CUOTI_JOB_WORKER=0`，无流量）便于排查，也可直接停掉。

### 4.2 阶段 B 之后回退（如果已经停掉 Node、启用 Java worker）

1. 先停 Java 进程（避免与 Node 双 worker；先确认没有运行中的任务，或等待 `running` 变为 0）；
2. 用同一份 `.env`/`CUOTI_HOME`/MongoDB 重新启动 Node 服务；
3. Caddy 指回 Node（`Caddyfile` 原版），reload；
4. 验证清单同 3.3；检查 `generation_jobs` 中是否有 Java 期间写入的进行中任务，必要时通过 Node 的 `/api/jobs` 重试/取消。

数据兼容性说明：Java 的导入/画像/导出写入与 Node 使用相同集合和字段语义；Java 额外写入的 `importedFrom`、`data_imports.importedBy` 等字段 Node 会原样保留但不依赖。Java 版后台 `data-export` 与同步导出已支持完整选项（学生/题卡/组卷/报告混选、自定义字段、匿名隐私），Node 读 Java 生成的任务结果没有格式差异（ZIP v2 STORED）。切流前建议用副本库做一次「Java 写入 → Node 读取」与「Node 写入 → Java 读取」的双向抽样验证。

### 4.3 回退触发条件（任一满足即回退）

- 登录失败率明显上升 / 大量用户被登出 / cookie 不互认；
- 5xx 或 Caddy 502/504 超过基线的可接受阈值，或出现数据不一致（看板、题卡、组卷、报告数量/内容不符）；
- AI 调用、PDF 导出、后台任务连续失败，或任务出现双端同时执行；
- 导入出现重复/错名/丢数据，或旧版页面关键操作报错。

## 5. 仍未迁移 / 阶段 B 前置条件（截至 Round 10 如实列出）

- **旧版同步导出完整选项（已迁移）**：`POST /api/data/export` 的按题目（`cardIds`）导出、自定义 `fields`、匿名/隐藏 `privacy`、学生与其他范围混选，与后台 `data-export` 共用 `DataExportService.buildExportPackage`；空选择/不存在的选中数据返回与 Node 一致的中文 400。
- **直接复制 `/api/data/transfer`（已迁移）**：按学生/题卡/组卷/报告任选（含旧版“复制题目给账号”的 `cardIds`），仅超级管理员。
- **后台 `data-export` 任务（已迁移）**：学生/题卡/组卷/报告混选、`fields`、`privacy`、`includeStudent*` 开关均已支持；阶段 A 的 worker 可由 Java 执行（去掉 `CUOTI_JOB_WORKER=0`，同一时刻只允许一端跑 worker）。
- **超级管理员（已迁移）**：注册审批（`/api/admin/users*`）、账号分页/修改/冻结/注销/批量注销与注销归档（`/api/superadmin/users*`）、账号申请提交与审批（`/api/account/requests*`、`/api/superadmin/account-requests*`）、数据审计摘要/归档详情/账号详情（`/api/superadmin/data-audits`）、审计事件与详细审计分栏 6 个接口（`/api/superadmin/audit/accounts|logs|account|account-item|archive|archive-item`）；测试见 `SuperAdminIntegrationTest`、`AuditDetailIntegrationTest`。
- **登录与验证（已迁移）**：注册与注册邮箱验证码、邮箱验证码登录、找回密码、登录后修改密码、`PATCH /api/account`（个人资料/头像 GridFS）、身份修改（与 Node 一致 403 提示走账号申请）、`POST /api/login` 写 `login_success` 审计已迁到 Java；SMTP 邮件发送用 `spring-boot-starter-mail`，配置沿用 `CUOTI_SMTP_*`（未配置时注册/验证码 503）；测试见 `AuthVerificationIntegrationTest`（本地假 SMTP）。**仍缺**：`/api/superadmin/*` 其余未列接口、短信验证码通道（Node 的短信代码未接入当前登录/注册流程）。
- **运维/数据接口（已迁移）**：`POST /api/mongo/sync` 已迁到 Java（`MongoSyncService`、`MongoSyncIntegrationTest` 3 项，临时库/临时 home）；与 Node 差异：Java 只在显式调用时同步，不实现启动自动导入（Node 的 `CUOTI_MONGO_AUTOSYNC` 空库自动导入）；真实库上仍属破坏性操作，执行前先备份并确认。
- **验证状态**：Java AI 链路只用本地 stub 上游验证，**未对真实付费模型做端到端回归**；Java 版 PDF 在 Windows 上带 `--no-sandbox`；时区按 JVM 默认时区（服务器请保持 `Asia/Shanghai` 或 `-Duser.timezone=Asia/Shanghai`）；登录限流在内存中（多实例前需共享化）。

只有以上缺口全部迁移并通过 3.3 验证后，才进入阶段 B：

1. 选低峰窗口，确认 `/api/jobs` 无 `running` 任务（或等待完成），停止 Node 进程；
2. 去掉 Java 的 `CUOTI_JOB_WORKER=0` 重启（让 Java worker 接管 `generation_jobs`）；或保留 worker 在单独进程，但同一时间只允许一端运行；
3. 把 Caddy 全量指向 Java（或保留 `Caddyfile.hybrid` 但把剩余路径补齐后删掉 Node 上游）；
4. 按 3.3 全量验证，观察至少一个业务周期；回退预案见 4.2。

## 6. 本机已验证事实（供切流参考）

- Java 自动化测试：`mvn test` **48/48** 通过（G 盘工具链，本地 MongoDB + 临时库/临时 home，不触碰真实库）；`mvn -DskipTests package` 成功。
- 自动化覆盖：Node 兼容黄金向量、基础 API/鉴权/Node cookie 互认、AI 设置、后台任务、工作区 CRUD、AI 分析（stub 上游）、画像历史与帮助、同步导出/历史/导入 PDF 下载、导入预览→确认还原（改名、ID 重映射、PDF 恢复、防重复导入）、直接复制给账号（服务级）、任务 worker 开关、超级管理员权限拦截与注册审批/账号管理/注销归档/账号申请/数据审计、登录与验证（本地假 SMTP：注册验证码与审批、邮箱验证码登录、改密/找回密码后旧会话失效、个人资料与头像）。
- Node 侧 `npm run test:web` / `npm run build:web` 等验证仍以 Node 为后端；旧版导出/导入页与 `/app/` 混合路由下的浏览器端到端回归**尚未**在本次迁移中完整执行，切流前请按 3.3 在预发环境走一遍。
