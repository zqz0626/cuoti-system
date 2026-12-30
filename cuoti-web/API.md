# API

> **迁移完成状态（2026-12-30）**：Node 后端（`server.js`、`lib/`、`tests/backend`、旧启动脚本、Node Docker 配置）与旧版 `public/` 页面（`index.html`、`app.js`、登录注册页、`core/`）已删除。当前唯一后端为 Java（`backend-java/`，Spring Boot 3 + MongoDB），唯一前端为 Vue 3 + TypeScript（`web/`，构建到 `public/app/`，访问 `/app/`）；`Dockerfile`、`docker-compose.yml`、`Caddyfile` 均指向 Java 服务，`Caddyfile.hybrid`/`start-cuoti.*`/`npm run seed:dev` 等已不存在。下文如出现 Node 后端、旧版 `/` 页面、混合切流、`public/core` 等描述，均为迁移前的历史说明，不再适用；运行方式以 `README.md` / `backend-java/README.md` / `web/README.md` 为准。

手机 WebView、网页或其他客户端都走同一套 HTTP API。

## 接口约定

- 成功统一返回 `{ "ok": true, "data": ... }`，失败统一返回 `{ "ok": false, "error": "中文原因" }`；HTTP 状态码遵循 400 参数错误 / 401 未登录 / 403 无权限 / 404 不存在 / 409 冲突 / 503 服务不可用。历史特殊响应（分析扁平对象、PDF 二进制等）在对应章节单独说明。
- 需要登录的接口使用会话 Cookie；超级管理员接口额外检查角色；分页接口的 `pageSize` 由服务端限制范围。
- 日期查询参数使用 `YYYY-MM-DD`，范围含首尾；筛选参数、排序字段必须是接口文档列出的值。
- 新接口或参数变更必须同步本文件，并遵循 [BACKEND-STANDARDS.md](./BACKEND-STANDARDS.md) 的接口文档格式；不要把 API Key、密码哈希、验证码、会话令牌、`ownerId` 等敏感字段返回给客户端。
- 社区接口不在主分支，在 `feature/community` 分支开发；主分支部署不提供 `/api/community/*`。

## 登录（云服务器启用密码时）

```http
POST /api/login
content-type: application/json

{"username":"1 或 已验证邮箱","password":"..."}
```

未启用账号时登录接口直接跳过；启用后 `username` 字段（兼容字段名）填**数字账号 ID**或已验证邮箱，不再接受用户名；账号 ID、邮箱或密码错误统一返回 401。账号存储需要 MongoDB（`GET /api/auth/config` 的 `accountsReady`）；未连接时返回 503。初始管理员只在没有管理员时由 `CUOTI_USERNAME` / `CUOTI_PASSWORD` 创建，登录仍用系统分配的账号 ID。

成功后服务器下发 Cookie：

```text
cuoti_session=...
```

后续请求带上这个 Cookie。浏览器会自动带；脚本要保存 Cookie。

退出：

```http
GET /logout
```

## 注册与账号

`GET /api/auth/config` 不需要登录，返回 `{ authRequired, registrationMode, registrationEnabled, registrationEmailRequired, accountsReady, emailConfigured }`。`registrationMode` 可选 `approval`（默认，管理员审批）/ `open` / `disabled`；`registrationEnabled` 还要求邮件发送服务已配置。

注册必须验证邮箱（手机号不参与任何验证）：

```http
POST /api/register/email/send
content-type: application/json

{"email":"teacher@example.com"}
```

向未注册的邮箱发送 6 位注册验证码。无论邮箱是否已注册都返回相同的 `{ sent: true, message }`（已注册邮箱不会发送）；未配置邮件服务返回 503，关闭注册返回 403，频率过高返回 429。注册验证码 10 分钟有效、60 秒冷却、最多 5 次尝试。

```http
POST /api/register
content-type: application/json

{"displayName":"张老师","email":"teacher@example.com","emailCode":"123456","password":"至少8位","contact":"..."}
```

- `email` 和 `emailCode` 必填，必须与 `/api/register/email/send` 发出的验证码匹配；验证成功后账号立即写入 `email/emailVerifiedAt`。成功返回 `201` 和 `{ pending, message, accountId }`；默认模式下 `pending: true`，账号需管理员批准。密码 8–128 个字符。
- 注册不再需要用户名；系统自动分配唯一数字 `accountId`，从 1 开始递增（已有账号升级时按顺序补发，计数器在 `account_counters` 集合）。邮箱重复返回 409；验证码错误/过期返回 400；关闭注册或邮件服务未配置返回 403/503；同一来源注册请求过多返回 429。管理员拒绝申请后会释放该邮箱，可重新注册。

登录成功后返回 `{ ok: true, data: { user } }`，并设置 `cuoti_session` Cookie。只有状态为 `active` 的账号能登录；待审批账号返回 403，已拒绝/不可用账号返回 401。

### 验证码登录（不需要密码）

```http
POST /api/auth/login-code/send
content-type: application/json

{"identifier":"已验证邮箱"}
```

只向状态为 `active` 且已绑定该已验证邮箱的账号发送 6 位验证码；无论账号是否存在都返回相同的 `{ sent: true, message }`。非邮箱标识返回 400；未配置邮件服务返回 503，接口按 IP 和目标限制发送频率。

```http
POST /api/auth/login-code/verify
content-type: application/json

{"identifier":"已验证邮箱","code":"123456"}
```

验证通过后设置 `cuoti_session` Cookie 并返回 `{ user }`；验证码规则与绑定验证码相同（10 分钟、60 秒冷却、最多 5 次尝试）。

登录后：

```http
GET /api/account
PATCH /api/account
content-type: application/json

{"displayName":"张老师","birthday":"1990-01-01","avatar":"data:image/png;base64,...","contact":"...","bio":"..."}
```

`GET` 返回当前账号（含 `accountId/username/displayName/role/status/profile/email/emailVerifiedAt/createdAt/updatedAt`；`accountId` 是登录 ID，`username` 只是内部兼容字段，不再用于登录），同时在顶层 `notification` 返回邮件发送服务配置状态；`PATCH` 只能改自己的资料。`profile` 现在包含 `birthday`（`YYYY-MM-DD`，可为空）、`avatar`（头像地址或 Data URL；PNG / JPG / WebP 最大 4MB，GIF 最大 20MB 并保留动画）和 `avatarCrop`（可空的 `{left,top,width,height}` 归一化裁切范围）。数据 URL 头像保存后会转存到账号头像存储并返回 `/api/account/avatar/<id>` 地址；年龄由前端根据生日计算，不单独存储。`subject` 字段可在个人资料页填写；`school` 字段后端仍兼容保存，但个人资料页不再显示；手机号不参与验证或登录。

头像图片通过 `GET /api/account/avatar/<id>` 返回，需要当前账号已登录，且只能读取自己账号的头像文件；GIF 头像以原始字节返回，保留动画。

```http
POST /api/account/password/email-code
```

向当前账号已经验证的邮箱发送修改密码验证码（用途 `password_change`）。没有已验证邮箱返回 400，未配置邮件服务返回 503；返回 `{ channel, target（脱敏）, expiresInMinutes: 10, resendAfter: 60 }`。

```http
POST /api/account/password
content-type: application/json

{"currentPassword":"...","newPassword":"至少8位","emailCode":"123456"}
```

需要提供当前密码、新密码和发送到当前已验证邮箱的 6 位验证码；验证码错误/过期返回 400 或 429，未提供验证码不能修改密码。验证通过后修改并换发新 Cookie；旧会话因版本号递增立即失效。账号存储在 MongoDB 的 `users` 集合（密码为 scrypt 哈希）。旧版 `users.json` 只在首次启动且 `users` 为空时迁移。

### 修改邮箱申请（需要登录）

用户不能直接修改登录邮箱；旧的 `/api/account/identities/send-code` 和 `/api/account/identities/verify` 已禁用并返回 403。邮箱修改需要提交申请，由超级管理员在账号管理中审核。

```http
GET /api/account/requests
```

返回当前账号最近的申请 `requests`，每条包含 `id/type/status/reason/newEmail/createdAt/updatedAt/reviewedAt/reviewedBy/reviewNote/withdrawnAt`。`type` 为 `email_change` 或 `account_delete`，`status` 为 `pending/approved/rejected/withdrawn`。

```http
POST /api/account/requests
content-type: application/json

{"type":"email_change","newEmail":"new@example.com","reason":"原邮箱停用"}
```

提交邮箱修改申请，`newEmail` 必填且不能与当前邮箱或其他账号邮箱重复，`reason` 必填。`account_delete` 类型只需 `reason`，不需要 `newEmail`。同一账号同一类型只能有一个待审核申请，重复提交返回 409。

```http
PATCH /api/account/requests
content-type: application/json

{"id":"申请 id","newEmail":"new@example.com","reason":"修改后的原因"}

POST /api/account/requests/withdraw
content-type: application/json

{"id":"申请 id"}
```

`PATCH` 只允许修改自己的 `pending` 申请；`withdraw` 只允许撤回自己的 `pending` 申请。申请通过或拒绝后不能再修改。

### 找回密码（不需要登录）

```http
POST /api/auth/password/send
content-type: application/json

{"identifier":"已验证邮箱"}
```

找回密码只接受已验证邮箱（手机号不参与验证）。无论账号是否存在都返回相同的 `{ sent: true, message }`；存在且已绑定时向该邮箱发送验证码（用途 `reset_password`）。

```http
POST /api/auth/password/reset
content-type: application/json

{"identifier":"已验证邮箱","code":"123456","newPassword":"至少8位"}
```

重置成功后该账号的旧会话立即失效。相关接口每 IP 有限流。

超级管理员额外接口（仅 `super_admin`，普通账号返回 403）：

```http
GET /api/admin/users
POST /api/admin/users/review
content-type: application/json

{"id":"账号id","action":"approve"}
```

`action` 为 `approve` 或 `reject`，只能处理 `pending` 申请；拒绝时会清空该申请的已验证邮箱以释放唯一绑定。`POST /api/mongo/sync` 也只允许 `super_admin` 调用。账号操作的审计记录保存在 `account_audit` 集合。

### 超级管理员账号管理

系统只保留 `user`（教师）与 `super_admin` 两种角色，不再有普通管理员；只有唯一的超级管理员可以访问以下接口，普通账号返回 403：

```http
GET /api/superadmin/users
```

返回全部注册账号，字段与 `/api/account` 相同，并包含 `accountId`、`email`、`role`、`status`、`createdAt`、`lastLoginAt` 等。

管理页大量账号使用分页查询接口：

```http
GET /api/superadmin/users?adminView=1&accountId=2&status=active&page=2&pageSize=20
```

`accountId` 按账号 ID 精确筛选已注册账号；`pendingAccountId` 和 `rejectedAccountId` 分别按账号 ID 筛选待审批申请和已拒绝申请；`registeredFrom` / `registeredTo` 按账号注册日期（`YYYY-MM-DD`，含首尾）筛选已注册账号，`pendingFrom` / `pendingTo` 筛选待审批账号的注册日期，`rejectedFrom` / `rejectedTo` 筛选已拒绝账号的注册日期；为了兼容旧调用，仍接受 `approvalAccountId`、`approvalStatus`（`pending` / `rejected`）和 `status`（`active` / `disabled`）。当前账号管理前端只发送账号 ID 和注册时间条件。`pageSize` 取值 5–50，默认 10。返回 `users`（当前页）、`total`、`page`、`pageSize`、`totalPages`、`registeredTotal`，以及账号审批工作区所需的 `pendingUsers` / `pendingTotal`、`rejectedUsers` / `rejectedTotal`。不传 `adminView=1` 时仍返回全部账号，兼容原有调用。

```http
PATCH /api/superadmin/users
content-type: application/json

{"id":"账号内部id","displayName":"新显示名","email":"new@example.com","status":"active"}
```

`status` 可选 `active`、`disabled`、`pending`、`rejected`；页面上已注册账号的 `active` 显示为“正常”、`disabled` 显示为“冻结”。`active` 必须有邮箱；改为 `disabled` 后不能登录；设为 `rejected` 会释放邮箱。超级管理员编辑接口不能修改账号邮箱，传入不同邮箱会返回 400；邮箱只能通过账号变更申请审批修改。角色不可修改，传入与原角色不同的 `role` 会返回 400（系统只保留一个超级管理员）。超级管理员不能在账号管理接口中修改或注销自己的账号，这些限制返回 400。

```http
DELETE /api/superadmin/users?id=账号内部id
```

注销其他账号前，会先把该账号工作区里的 `students`、`cards`、`papers`、`documents` 备份到 `data_audits` / `data_audit_records`（归属超级管理员的数据审计），再删除原数据与账号，并使其所有会话、未使用验证码失效。返回包含 `archiveId` 与 `archivedCounts`。注销不可恢复，不能注销自己。首次创建的管理员自动为 `super_admin`；已有系统若没有超级管理员，启动时会将最早的活跃管理员升级为 `super_admin`，其余旧普通管理员角色会降为 `user`。

```http
POST /api/superadmin/users/delete-batch
content-type: application/json

{"ids":["账号id1","账号id2"]}
```

批量注销正常或冻结状态的账号；不能包含当前登录的超级管理员，不能包含待审批或已拒绝账号。每个账号都会先归档工作区数据再删除，全部删除成功后返回 `deleted` 与 `ids`。

```http
GET /api/superadmin/account-requests
```

分页返回邮箱修改和注销账号申请，待处理申请与已处理记录分别统计，各自使用筛选条件。待处理区支持 `pendingAccountId`、`pendingType`（`email_change` / `account_delete`）、`pendingDateFrom` / `pendingDateTo`；已处理区支持 `historyAccountId`、`historyStatus`（`approved` / `rejected` / `withdrawn`）、`historyType`、`historyDateFrom` / `historyDateTo`。`pendingPage`、`historyPage`、`pageSize`（5–50，默认 10）分页；旧的 `accountId` / `status` / `dateFrom` / `dateTo` 参数仍可作为两块的回退条件。

```http
GET /api/superadmin/account-requests?pendingAccountId=2&pendingType=email_change&historyStatus=withdrawn&historyType=account_delete&pageSize=10
```

返回 `pending` 和 `history` 两个分页块，每块含 `items`、`total`、`page`、`pageSize`、`totalPages`；`requests` 为当前页两块合并后的数组，兼容原有调用。每条申请附带当前账号 `user`（`id/accountId/displayName/email/status`，账号已注销时为 `null`）。

```http
POST /api/superadmin/account-requests/review
content-type: application/json

{"id":"申请 id","action":"approve","note":"可选的说明"}
```

`action` 为 `approve` 或 `reject`。通过 `email_change` 申请会校验邮箱唯一并更新账号邮箱、标记为已验证；通过 `account_delete` 申请会先归档工作区数据再注销该账号。通过或拒绝后会记录 `reviewedAt`、`reviewedBy` 和 `reviewNote`。只有待审核申请可以被处理，重复处理返回 409。

```http
POST /api/superadmin/account-requests/delete
content-type: application/json

{"id":"申请 id"}
```

删除已处理（`approved`、`rejected`、`withdrawn`）的账号变更申请记录；`pending` 正在审核中的申请不能删除并返回 409。删除记录不会影响账号本身或其他申请记录。

```http
POST /api/superadmin/account-requests/delete-batch
content-type: application/json

{"ids":["申请id1","申请id2"]}
```

批量删除已处理的账号变更申请；`ids` 中只要包含 `pending` 申请，整批返回 409；有记录不存在时返回 404。

### 账号工作区

每个账号拥有独立数据工作区：`students`、`cards`、`papers`、`documents` 中的每条记录都带 `ownerId`，所有业务接口按登录账号的 `ownerId` 读取和写入。超级管理员也不能通过普通业务接口看到其他账号的学生或错题。MongoDB 不可用时会返回 503，不会回退到共享的文件数据。

### 导入导出

```http
GET /api/data/export/catalog
```

返回当前账号可导出的学生、错题、组卷（仅元数据）、学习报告（仅元数据）、学生画像分析（仅元数据）、已经导入的只读 PDF 列表，以及可选的导出字段配置 `fields`。

```http
POST /api/data/export
content-type: application/json

{"studentIds":["学生 _id"],"cardIds":["错题 _id"],"paperIds":["组卷 _id"],"reportIds":["报告 _id"],"fields":["card.topic","card.tags"],"privacy":{"anonymizeName":false,"hideGrade":false,"hideGroup":false,"hideQuestion":false,"hideMyAnswer":false,"hideCorrectAnswer":false,"hideAnalysis":false,"hideImages":false,"hidePoint":false,"hideCause":false,"hideDifficulty":false,"hideDate":false}}
```

返回一个 ZIP 文件。选择学生时，默认导出该学生关联的全部资料：`students.json`、`cards.json`（错题与关联同类型题，含图片 `images/`）、`papers.json`、`reports.json`、`profile-analyses.json`、`documents.json`（其他学生文档）、`imported-files.json`（该学生名下的导入 PDF）和对应的 `papers/`、`reports/`、`imports/` 文件。组卷和报告会同时生成结构化 JSON 和 PDF 副本；`manifest.version` 为 2，`counts.papers`/`counts.reports` 为结构化记录数，`counts.pdfs` 为附带 PDF 数，另有 `paperRecords`/`reportRecords`/`documents`/`importedFiles` 等明细；导入兼容 version 1 旧包。

默认情况下 `includeStudentCards`、`includeStudentProfiles`、`includeStudentPapers`、`includeStudentReports`、`includeStudentDocuments`、`includeStudentImportedFiles` 都为 true，`expandLinkedSimilar` 也为 true；可用这些开关或 `includeStudentRelated:false` 关闭自动带出的对应关联资料。为兼容旧调用，传入 `"includeStudentCards": false` 而未单独指定其他关联开关时，不再自动带出众图纸卡、组卷、报告、其他文档和原导入 PDF；`"expandLinkedSimilar": false` 时不再自动追加关联同类型题。仍显式传入的 `cardIds`、`paperIds`、`reportIds` 按所选处理。只选错题时会带上所属学生的基本资料；单独选择组卷或报告而没有选择学生时，ZIP 只包含 `manifest.json` 和对应 PDF（`manifest.pdfOnly: true`），不生成空的 `students.json` / `cards.json`。固定导出字段（学生姓名、年级、分组/班级，题目、学生答案、正确答案、解析、知识点、错因、难度、日期、图片，以及用于导入关联的内部字段）始终包含，不能通过 `fields` 省略；`fields` 只控制可选字段（专题、标签、来源、状态），省略时导出全部可选字段，历史字段 `card.content` 仍兼容。`privacy` 单独擦除固定字段里的敏感内容：`anonymizeName` 替换学生姓名（包括卡片关联学生、正文、结构化组卷/报告、画像和 PDF）；`hideGrade`、`hideGroup`、`hideQuestion`、`hideMyAnswer`、`hideCorrectAnswer`、`hideAnalysis`、`hideImages`、`hidePoint`、`hideCause`、`hideDifficulty`、`hideDate` 分别隐藏对应内容/属性（作用于 JSON、题卡正文和结构化组卷）。`manifest.json` 的 `selectedFields` 记录未隐藏字段，`anonymous`、`privacy` 记录隐私处理。不包含账号密码、邮箱验证码、AI API Key、审计日志或未选数据。

学生画像分析导出：

```http
POST /api/data/export/profiles
content-type: application/json

{"profileIds":["画像分析 _id"]}
```

返回一个 ZIP，内含 `manifest.json`、`README.txt` 和 `profile-analyses.json`（所选学生画像分析的结构化数据），只包含当前账号自己的画像分析；学生画像分析导出不会混入学生错题或组卷/报告 PDF。

```http
POST /api/data/import
content-type: application/zip

<上一步导出的 ZIP 二进制>
```

将数据包全部内容导入到当前账号的独立工作区；同名学生会自动改成「（导入）」之类的不重名名称。学生、题卡、结构化组卷、学习报告、学生画像分析、其他学生文档会作为独立副本还原，组卷的题目引用、作答结果、报告关联的题卡会重映射到新题卡 ID，学生和标题里的姓名会同步替换。学生资料包中的组卷/报告附带的 PDF 若对应结构化记录已经导入，不会重复建档为 `imported_files`；旧版数据包、单独导出的组卷/报告 PDF，或用户明确选中而对应结构化记录未导入的 PDF，会存入 `imported_files`，可通过 `GET /api/imported-files/<id>` 只读查看。同一个导出包对同一账号只能导入一次，重复导入返回 400。

导入前预览与按组导入：

```http
POST /api/data/import/preview
content-type: application/zip

<ZIP 二进制>
```

返回 `token`、`exportId`、`exportedAt`、`sourceAccount`（导出账号信息）以及按组划分的 `students`、`cards`、`papers`、`reports`、`documents`、`importedFiles`、`pdfs` 列表；学生组具有 `id/name/grade/group/cardCount/wrongCardCount/similarCardCount/paperCount/reportCount/profileCount/documentCount/importedFileCount`，题目组具有 `id/studentId/student/preview/relatedWrongIds`（未指定学生的同类型题通过 `studentId`/`linkedStudentIds` 关联到原学生的题卡），组卷/报告/文档/导入文件组具有 `id/studentId/studentIds/title/student` 等，PDF 组具有 `id/kind/title` 和 `companion`/`recordExportId`。预览不会写入数据库。

```http
POST /api/data/import/confirm
content-type: application/json

{"token":"预览返回的 token","fileName":"学生导出.zip","selection":{"studentIds":["student-1"],"cardIds":["card-1"],"paperIds":["paper-1"],"reportIds":["report-1"],"documentIds":["document-1"],"importedFileIds":["import-file-1"],"pdfFiles":["papers/paper-1.pdf"]}}
```

只导入选中分组，返回导入数量 `counts`、重命名学生 `renamedStudents`、未导入题目 `skippedCards` 等信息，并直接写入当前账号数据库。`selection` 可包含 `studentIds`、`cardIds`、`paperIds`、`reportIds`、`documentIds`、`importedFileIds`、`pdfFiles`；选择学生会自动选中其关联的题卡、结构化组卷、报告、画像、其他文档和导入资料，若请求只给 `studentIds` 而不带其他 `*Ids`/`pdfFiles` 数组，后端也会按原学生关联自动导入全部关联资料。选择题目时需要同时选择其 `studentId` 所属学生，否则返回 400；未选中的记录/PDF 不会导入。学生包中结构化组卷/报告已导入时，对应附带 PDF 不会重复导入为只读 PDF；只选 PDF 时仍可只导入 PDF。预览 token 与当前账号绑定，30 分钟内有效。`fileName` 可省略，会记入导入历史。

```http
GET /api/data/import/history
```

返回当前账号最近 100 条成功导入记录 `imports`，按 `importedAt` 倒序；每条包含 `id/exportId/fileName/importedAt/exportedAt/sourceAccount/counts/renamedStudents/skippedCards`。`counts` 包含 `students/cards/profiles/papers/reports/documents/importedFiles/pdfs/paperRecords/reportRecords`；其中 `papers`/`reports` 为结构化记录与独立 PDF 导入数量之和，`pdfs`/`importedFiles` 为写入 `imported_files` 的 PDF 总数，`paperRecords`/`reportRecords` 为结构化组卷/报告数量；旧记录没有 `fileName` 时该字段为空字符串。

```http
GET /api/data/export/history
```

返回当前账号最近 100 条成功导出记录 `exports`，按 `createdAt` 倒序；每次成功生成导出包（含学生、题目、组卷、报告和学生画像分析导出）都会记录。每条包含 `id/exportId/fileName/kind/counts/exportedAt/createdAt`；`kind` 为 `data` 或 `profiles`。

```http
POST /api/data/transfer
content-type: application/json

{"studentIds":["学生 _id"],"cardIds":["错题 _id"],"paperIds":["组卷 _id"],"reportIds":["报告 _id"],"fields":["card.topic"],"privacy":{"anonymizeName":true,"hideGrade":false,"hideGroup":false},"targetUserId":"接收账号内部id"}
```

仅超级管理员可调用。把当前账号所选数据直接复制到 `targetUserId` 的已启用工作区，不需要下载 ZIP；原账号保留副本，目标账号得到独立副本。`fields` 与 `privacy` 与导出包使用同一套可选字段和隐私规则。选择学生会复制该学生关联的全部结构化资料（题卡、组卷、报告、画像、其他文档和导入 PDF）；目标账号中同名学生会自动加「（导入）」后缀。单独选择组卷或报告仍为只读 PDF。不能复制给自己，目标账号不存在或未启用时返回 400。

超级管理员的数据审计接口：

```http
GET /api/superadmin/data-audits
GET /api/superadmin/data-audits?ownerId=账号内部ID
GET /api/superadmin/data-audits?archiveId=归档编号
```

第一个返回 `accounts`（每个账号的显示名、账号 ID、状态和当前数据数量）、已注销账号的归档列表以及最近导出/导入/归档事件；第二个返回指定账号当前的只读数据摘要（学生、题库、组卷、报告文档、导入 PDF）；第三个返回指定归档的摘要。三者都只允许超级管理员访问，兼容旧前端和旧测试；AI 设置不在这三个旧接口中返回。

详细的数据审计接口（仅超级管理员，非管理员返回 403）：

```http
GET /api/superadmin/audit/accounts?accountId=&keyword=&status=&role=&hasData=&sort=&page=&pageSize=
GET /api/superadmin/audit/account?ownerId=&section=overview&page=&pageSize=&...
GET /api/superadmin/audit/account-item?ownerId=&section=&itemId=
GET /api/superadmin/audit/logs?accountId=&category=&event=&q=&dateFrom=&dateTo=&page=&pageSize=
GET /api/superadmin/audit/archive?archiveId=&section=overview&page=&pageSize=&...
GET /api/superadmin/audit/archive-item?archiveId=&section=&itemId=
```

- `audit/accounts` 返回分页的 `items`，每个账号包含 `role`、`status`、`email`、`createdAt`、`lastLoginAt` 和各类 `counts`；还返回筛选后的 `totals`、`totalAll`、`facets`。`keyword` 搜索显示名、邮箱、内部 ID 和账号 ID；`hasData` 可为 `yes` / `no`；`sort` 支持 `accountId`、`lastLoginDesc`、`createdDesc`、`name`、`studentsDesc`、`cardsDesc`、`papersDesc`、`documentsDesc`。
- `audit/account?section=overview` 返回账号资料、`counts`（学生、错题、同类型题、组卷、文档、报告、画像、导入文件、日志、AI 配置）、`facets`、`ai` 配置元信息和最近 `recentLogs`。
- `section=students` 支持 `q`、`grade`、`group`、`sort`、`page`、`pageSize`；`section=cards` 支持 `q`、`cardType=wrong|similar`、`student`、`grade`、`topic`、`point`、`cause`、`difficulty`、`status`、`source`、`tag`、`hasImages=yes|no`、`dateFrom`、`dateTo`、`sort`；`section=papers` 支持 `q`、`student`、`scope`、`dateFrom`、`dateTo`、`sort`；`section=documents` 支持 `q`、`type`、`student`、`dateFrom`、`dateTo`、`sort`；`section=importedFiles` 支持 `q`、`kind`、`student`、`dateFrom`、`dateTo`。`q` 都按该分类的多个文本字段做不区分大小写的正则搜索。
- `section=logs` 合并 `account_audit`（作为 `userId` 或 `actorId`）和 `data_audit_log`（作为 `actorId` 或 `details.targetAccountId`），支持 `q`、`category=account|data`、`event`、`direction=actor|subject`、`dateFrom`、`dateTo`、`page`、`pageSize`；每条包含 `source`、`event`、`eventLabel`、`description`、`at`、`actor`、`subject`、`direction`、`details`。
- `section=ai` 只返回脱敏后的 `configs`（名称、模型、API 地址、`hasKey`）、`activeConfigId` 和提示词/标准/大纲配置；任何接口都不会返回 `apiKey` 明文。注销归档不包含 AI 设置。
- `audit/account-item` 返回该账号某条内容的完整原始字段（学生、题目、组卷、报告文档等），去掉 `ownerId`；题目的图片 Data URL、报告的完整结果等都在详情接口返回。
- `audit/archive?section=overview` 返回注销归档的元信息、计数、`recentLogs` 和 `facets`；可用 `section=students|cards|papers|documents|logs` 分别筛选、搜索、分页；`audit/archive-item` 按归档记录 ID 返回完整归档内容。归档分类的筛选参数与账号审计对应分类一致。
- `audit/logs` 是全局账号操作 + 数据操作时间线，支持按 `accountId`（可输入已注销账号 ID）、`category`、`event`、`q`、`dateFrom`、`dateTo`、`page`、`pageSize` 筛选，返回 `items`、`total`、`totalPages`、`eventOptions`。

## 后台任务（PDF / 数据导出）

任务队列在 `server.js` 启动时创建（MongoDB 可用时），实现见 `lib/job-queue.js` 与 [ARCHITECTURE.md](./ARCHITECTURE.md)。所有接口需要有效登录；未启用账号的本机模式归入 `local` 工作区。任务按账号 `ownerId` 隔离，默认并发 2（`CUOTI_JOB_CONCURRENCY`），轮询间隔 `CUOTI_JOB_POLL_MS`（默认 1000ms）。

```http
GET  /api/jobs?limit=20
POST /api/jobs
GET  /api/jobs/:id
GET  /api/jobs/:id/download
POST /api/jobs/:id/cancel
POST /api/jobs/:id/retry
```

| 接口 | 说明 |
|---|---|
| `GET /api/jobs?limit=20` | 当前账号最近的任务，按创建时间倒序；`limit` 取值 1–100，默认 20 |
| `POST /api/jobs` | 创建任务，成功返回 `202` 与任务对象。`pdf`：`{type:'pdf', payload:{html, filename}}`，`html` 必填非空且 ≤12MB；`data-export`：`{type:'data-export', payload:{studentIds?, cardIds?, paperIds?, reportIds?, fields?, privacy?, includeStudentCards?, includeStudentProfiles?, expandLinkedSimilar?, includeStudentRelated?, includeStudentPapers?, includeStudentReports?, includeStudentDocuments?, includeStudentImportedFiles?}}`，至少选择一名学生/一道错题/一份组卷或报告之一 |
| `GET /api/jobs/:id` | 查询单个任务；不存在或不属于当前账号返回 `404` |
| `GET /api/jobs/:id/download` | 下载成功任务的结果文件（`Content-Disposition: attachment`）；任务未完成返回 `409`，不存在/已过期返回 `404` |
| `POST /api/jobs/:id/cancel` | 只能取消排队中（`queued`）的任务，否则 `409` |
| `POST /api/jobs/:id/retry` | 只能重试失败（`failed`）或已取消（`cancelled`）的任务，否则 `409` |

任务对象（不返回 `ownerId`、`payload`、`meta` 等内部字段）：

```json
{
  "id": "job_1767000000000_ab12cd34ef",
  "type": "pdf",
  "status": "succeeded",
  "progress": 100,
  "error": "",
  "attempts": 1,
  "createdAt": "2026-12-30T06:00:00.000Z",
  "queuedAt": "2026-12-30T06:00:00.000Z",
  "startedAt": "2026-12-30T06:00:00.120Z",
  "finishedAt": "2026-12-30T06:00:02.500Z",
  "expiresAt": "2027-01-06T06:00:02.500Z",
  "result": {
    "filename": "jobs-api.pdf",
    "contentType": "application/pdf",
    "size": 12345,
    "downloadUrl": "/api/jobs/job_1767000000000_ab12cd34ef/download"
  }
}
```

- `status`：`queued`（排队）→ `running`（执行中）→ `succeeded`（成功）/ `failed`（失败）；`queued` 可被取消为 `cancelled`，`failed`/`cancelled` 可重试回到 `queued`。`progress` 为 0–100。
- 结果保存在 MongoDB GridFS 桶 `job_files`，任务记录在 `generation_jobs` 集合；成功后清空任务 payload，默认保留 7 天（`retentionMs`），过期任务及文件自动清理；`running` 任务租约 10 分钟，进程崩溃后会被其他 worker 回收重试（最多 2 次）。
- 错误信息返回前会脱敏 `sk-*` 与 `Bearer *`，并截断到 500 字。
- `pdf` 任务复用 `printPdf()`（本机 Edge/Chrome/Chromium headless）；`data-export` 任务复用 `buildExportPackage()` 并写入导出历史 `data_exports`（`recordExportHistory`）。
- 典型用法：`POST /api/jobs` 创建 → 轮询 `GET /api/jobs/:id` 直到 `succeeded` → 请求 `result.downloadUrl` 下载；前端新版「后台任务」页面即按此实现。

## 健康检查与访问日志

```http
GET /api/health
```

健康检查（等价路径 `/healthz`），**无需登录**，只返回进程/依赖就绪状态，不含数据库名、账号、数据量或配置：

```json
{ "ok": true, "data": { "status": "ok", "mongoReady": true, "jobQueueReady": true, "uptimeSeconds": 123 } }
```

`status` 在 MongoDB 未就绪时为 `degraded`。用于负载均衡/监控探针；业务数据是否可读仍以 `/api/*` 的实际响应为准。

访问日志通过 `CUOTI_ACCESS_LOG=1` 开启，每个请求输出 `[access] <requestId> <方法> <路径> <状态码> <耗时>ms`（路径不含 query，不记录 body/cookie/密钥），响应头带 `x-request-id` 便于排查。

## 大纲

```http
GET /api/taxonomy
```

返回年级、专题、知识点、错因、难度。手机录入页用它生成选择框。

## 编辑题卡

```http
PATCH /api/card
content-type: application/json

{
  "path": "题卡 path",
  "topic": "有理数",
  "point": "有理数加法",
  "cause": "概念不清",
  "difficulty": "中",
  "status": "已分析",
  "tags": ["期中"],
  "body": "## 原题 ..."
}
```

只需要传 `path`，其余字段按需更新；直接写 MongoDB。

`tags` 统一按“每个标签最多 7 个字、自动去重、最多 20 个”处理；超长部分由服务端自动截断。录入、同类型题保存也使用同一规则。

题卡 `status` 只保留两种：`待分析` 和 `已分析`；旧数据中的 `拓展` 会在服务启动迁移时归并为 `已分析`。通过 `PATCH /api/card` 更新状态不要求同时传其他字段。

## 分析草稿

```http
POST /api/analyze
content-type: application/json

{
  "student": "王小明",
  "grade": "七上",
  "question": "计算：-3² + (-2) × 4。",
  "answer": "学生写错的答案",
  "source": "作业",
  "image": "data:image/jpeg;base64,..."
}
```

`image` 可选；只发图片、不发 `question` 也可以，但必须配置支持图片输入的模型。可以额外传 `promptOverride` 使用本次现编或从模板选出的提示词，不会保存到配置；可以传 `standardId` 选择这次使用的分析标准；也可以传 `configId` 选择这次使用的模型配置。

返回：

```json
{
  "ok": true,
  "data": {
    "mode": "local",
    "question": "计算：-3² + (-2) × 4。",
    "topic_id": "A01",
    "topic": "有理数",
    "point": "正数与负数",
    "cause": "计算失误",
    "difficulty": "中",
    "answer": "",
    "analysis": "",
    "steps": [
      {"title": "第 1 步", "detail": "先算乘方，再算乘法。"}
    ]
  }
}
```

- 未配置 AI：`mode` 为 `local`，用本地关键词规则；
- 配置了 `CUOTI_AI_*` 且模型请求成功：`mode` 为 `ai`；有题面文字但 AI 请求失败时，会回退本地规则草稿并带 `aiError`（只有图片时直接报错）。

## 保存错题卡

```http
POST /api/cards
content-type: application/json

{
  "student": "王小明",
  "grade": "七上",
  "question": "计算：-3² + (-2) × 4。",
  "myAnswer": "-9-8=-1",
  "correctAnswer": "-17",
  "topic_id": "A01",
  "topic": "有理数",
  "point": "有理数混合运算",
  "cause": "计算失误",
  "difficulty": "中",
  "source": "手动录入",
  "analysis": "先算乘方，再算乘法。",
  "tags": ["期中", "易错"],
  "notes": "课堂订正情况",
  "image": "data:image/png;base64,...",
  "status": "已分析"
}
```

除 `student` 和 `question` 外都可以省略：

- 不传 `topic` 记为「未分类」；
- 不传 `point`、`cause` 留空/「待分析」；
- 不传 `status` 默认「待分析」；
- `tags` 会写入 frontmatter，`notes` 写入「补充备注」；
- `image` 可选；文件模式校验单张题图不超过 8MB（支持 png/jpeg/jpg/webp/gif），Mongo 模式直接把 Data URL 存入题卡、受整个请求 12MB 上限约束；
- `answerImage` 可选，学生错误答案/草稿照片，也会存入 Mongo 的题卡图片里；
- `question` 和 `image` 至少给一个：只有题图也可以直接录入，不需要先调用分析模型。
- 只上传 `answerImage` 不能单独保存，还需要原题或题图。

返回：

```json
{
  "ok": true,
  "data": {
    "path": "王小明/2026-12-13/有理数_2026-12-13_01.md",
    "image": "",
    "date": "2026-12-13"
  }
}
```

## 存储状态 / MongoDB 同步

```http
GET  /api/mongo/status
POST /api/mongo/sync
```

`MONGODB_URI` 未配置时，状态为文件模式；配置后，题卡、学生、题图、学生文档和组卷记录以 MongoDB 为主。`mongoEnabled` 只表示已配置，是否连上要看 `/api/mongo/status` 的 `ready`；即使 `ready=true`，部分接口仍会检查 `config.json` 的 `root`，并在 Mongo 读取失败时尝试回退文件。`POST /api/mongo/sync` 是覆盖式重建（会删除文件中没有的错题并重写学生），Mongo 已有题卡时默认拒绝，确需重建必须加 `?force=1`；先备份，不要对真实数据随意执行。

## 新增学生

```http
POST /api/students
content-type: application/json

{
  "name": "王小明",
  "grade": "七上",
  "className": "2 班",
  "group": "A 组"
}
```

`name` 和 `grade` 必填；`className`、`group` 可选。Mongo 模式直接写入 Mongo，文件模式写入学生 Markdown；不改历史错题的年级。

修改学生当前年级（不改历史错题的年级）：

```http
PATCH /api/student
content-type: application/json

{
  "name": "王小明",
  "grade": "八上"
}
```

## AI 设置（模型连接与提示词）

以下模型配置、分析标准和提示词大纲都与当前登录账号绑定，每个账号单独存储在 `ai-settings-accounts/<账号>.json`；其他账号无法读取或使用，数据导出包、导入包和注销归档均不包含这些 AI 设置。超级管理员可在数据审计中查看配置元信息、提示词/标准/大纲，但不会返回 API Key 明文。`CUOTI_AI_*` 环境变量配置只对超级管理员显示。账号注销时会删除该账号的 AI 设置文件。

```http
GET /api/settings/ai
```

返回当前配置地址、模型名、是否已启用、密钥是否存在、已保存的模型配置列表和 `activeConfigId`，但**不会返回密钥本身**：

```json
{
  "ok": true,
  "data": {
    "baseUrl": "https://api.openai.com/v1",
    "model": "gpt-4o",
    "enabled": true,
    "source": "file",
    "hasKey": true,
    "activeConfigId": "cfg_abc",
    "configs": [
      {
        "id": "cfg_abc",
        "name": "上课用",
        "baseUrl": "https://api.openai.com/v1",
        "model": "gpt-4o",
        "hasKey": true,
        "source": "file",
        "editable": true,
        "active": true
      }
    ]
  }
}
```

保存一套模型配置（`id` 省略表示新建；保存后设为当前）：

```http
POST /api/settings/ai
content-type: application/json

{
  "id": "cfg_abc",
  "name": "上课用",
  "baseUrl": "https://api.openai.com/v1",
  "model": "gpt-4o",
  "apiKey": "sk-..."
}
```

- `apiKey` 留空表示保留该配置的原密钥；
- 保存到服务端数据目录中当前账号专属的 `ai-settings-accounts/<账号>.json`，权限尽量为 `0600`；
- 环境变量 `CUOTI_AI_*` 只作为超级管理员的默认配置，普通账号看不到。

设为当前使用：

```http
POST /api/settings/ai/activate
{"id":"cfg_abc"}
```

删除一套配置：

```http
POST /api/settings/ai/delete
{"id":"cfg_abc"}
```

测试连接（可选 `configId`；可同时传未保存的 `baseUrl`、`model`、`apiKey` 作为草稿测试。编辑已有配置时，`apiKey` 留空会沿用已保存的密钥；新增配置时需填写 `apiKey`）：

```http
POST /api/settings/ai/test
content-type: application/json

{
  "configId": "cfg_abc",
  "baseUrl": "https://api.deepseek.com",
  "model": "deepseek-flash",
  "apiKey": ""
}
```

清除页面保存的连接配置：

```json
{"clear": true}
```

只清除当前账号保存的全部模型配置，提示词配置会保留。如果服务器设置了 `CUOTI_AI_*` 环境变量，仅超级管理员账号在清除页面配置后仍可使用环境变量配置；其他账号互不影响。

`GET /api/settings/ai` 还会返回 `prompts`：包含六套内置分析标准（录入分析、错题分析、学生画像、生成报告、寻找同类型题、同类型题分析）、`scenarioDefaults`（每个场景的默认标准）、六种场景的默认提示词、`defaultPrompt` 以及每个场景已保存的 `templates`。每个标准带 `scenario` 字段，表示它属于哪个场景；旧自定义标准如果没有 `scenario`，会作为 `all` 共享。密钥仍然不会返回。

默认提示词大纲是只读的，不能通过 `/api/settings/ai/prompts` 修改；如果传入了与内置默认内容不同的 `scenarios[].prompt`，接口会拒绝。需要改动时请在对应场景下新建自定义大纲（使用 `/api/settings/ai/templates`）。

恢复全部默认提示词（也会删除已保存的分析标准和模板）：

```json
{"reset": true}
```

场景提示词支持占位符：`{{standard}}`、`{{student}}`、`{{grade}}`、`{{question}}`、`{{answer}}`、`{{correctAnswer}}`、`{{note}}`、`{{point}}`、`{{cause}}`、`{{source}}`、`{{count}}`、`{{start}}`、`{{end}}`、`{{topics}}`、`{{data}}`、`{{images}}`。`{{standard}}` 会被替换成选中的分析标准（类似提示词里的技能块）；如果模板没有这个占位符，分析标准会自动加在提示词最前面。

保存自定义分析标准（`id` 省略表示在当前场景新建；`id` 表示修改已有自定义标准。内置默认标准的 `id` 为 `std_intake`、`std_question`、`std_profile`、`std_report`、`std_similar`、`std_similar_analysis`，不能修改或删除）：

```http
POST /api/settings/ai/standards
content-type: application/json

{
  "id": "std_xxx",
  "scenario": "single_question",
  "name": "严格标准",
  "value": "分类标准、证据要求、年级限制……"
}
```

给某个场景设置默认分析标准：

```http
POST /api/settings/ai/scenario-default
{"scenario":"report","standardId":"std_xxx"}
```

删除自定义分析标准（内置默认标准不能删除）：

```json
{"id":"std_xxx","delete":true}
```

恢复六套内置默认标准（自定义标准保留）：

```http
POST /api/settings/ai/standards/restore-defaults
```

保存一个自定义提示词大纲（供 AI 弹窗选择；场景只能是六种内置场景之一；带 `id` 表示修改已有自定义大纲；默认大纲的 `id` 为 `default`，不能修改）：

```http
POST /api/settings/ai/templates
content-type: application/json

{
  "scenario": "report",
  "name": "期中讲评模板",
  "id": "tpl_xxx",
  "prompt": "场景：生成学习报告。..."
}
```

删除自定义提示词大纲：

```json
{"scenario":"report","id":"tpl_xxx","delete":true}
```

## 分析模型（多模态）

```http
GET /api/analysis/scenarios
POST /api/analysis
```

`POST /api/analysis` 支持六种场景：`intake`（录入分析）、`single_question`（错题分析）、`student_profile`（学生画像）、`report`（生成报告）、`similar_question`（寻找同类型题）、`similar_analysis`（同类型题分析，普通题目分析，不总结错因）。请求可以带 `promptOverride` 使用本次选择的模板提示词，不会覆盖已保存配置；可以带 `standardId` 选择这次使用的分析标准；也可以带 `configId` 选择这次使用的模型配置。

分析标准与场景提示词会组合成同一条用户消息，`system` 只保留固定的输出约束：

```text
messages[0] = { role: "system", content: 固定的输出约束 }
messages[1] = { role: "user", content: 提示词模板（{{standard}} 替换为选中的分析标准）+ 图片 image_url 块 }
```

图片用角色区分：

```json
{"role":"question","url":"data:image/png;base64,..."}
```

角色：`question`、`student_answer`、`correct_answer`、`score_sheet`、`chart`、`page`。一次最多 8 张。

## 同类型题 / 题库

错题和同类型题都在 Mongo 的 `cards` 集合中：错题没有 `type` 或 `type: "wrong"`；同类型题为 `type: "similar"`，`relatedWrongIds` 数组保存关联的错题 `_id`（多对多，同类型题的 `student` 可以为空）。旧版嵌在错题 `similar` 字段里的候选会在服务启动时迁移为独立同类型题，原字段保留作历史数据。

**根据一道错题让 AI 寻找同类型题：**

```http
POST /api/similar/find
content-type: application/json

{
  "path": "王小明/2026-11-28/周报_2026-11-28.md",
  "configId": "cfg_xxx",
  "standardId": "std_similar",
  "promptOverride": "可选的提示词大纲内容",
  "count": 3
}
```

接口会读取原错题的题干、答案、分类、图片和正文，按 `similar_question` 场景调用模型，返回已经规范化的 `items`。每个 item 可以直接作为 `/api/similar/save` 的 `items` 元素写入题库：

```json
{
  "type": "similar",
  "question": "题目文字（题目为图片时可为空字符串）",
  "answer": "答案",
  "analysis": "解题过程",
  "similarity": "与原题的相似点",
  "difficulty": "中",
  "topic": "有理数",
  "point": "有理数混合运算",
  "cause": "计算失误",
  "source": "AI 编写",
  "tags": ["同类型题"],
  "images": [
    {"name":"题目图片 1","role":"question","path":"data:image/png;base64,..."},
    {"name":"解答图片 1","role":"solution","path":"https://example.com/solution.png"}
  ],
  "relatedWrongIds": ["王小明/2026-11-28/周报_2026-11-28.md"]
}
```

AI 也可用 `questionImages` / `solutionImages` 数组，或在 `question` / `analysis` / `answer` 的 Markdown 图片语法中返回图片；图片地址接受 `http(s)://` 和 `data:image/...;base64,...`。

**写入同类型题：**

```http
POST /api/similar/save
content-type: application/json

{
  "student": "可选，同类型题可以不指定学生",
  "grade": "可选，不填时如果指定学生会使用该学生年级",
  "sourcePath": "王小明/2026-11-28/周报_2026-11-28.md",
  "items": [ { "question": "题目", "analysis": "解析", "answer": "答案", "images": [], "relatedWrongIds": [] } ]
}
```

`sourcePath` 可以是空字符串或省略；`relatedWrongIds` 可以为空数组，即直接录入一道不关联错题的同类型题。顶部 `student` 可选，传空字符串时不指定学生；传入已存在的学生姓名时会校验并使用该学生的年级。服务端会再次规范化字段、校验图片与关联错题；同内容的同类型题（按题干/题目首图的指纹）不会重复创建，而是合并 `relatedWrongIds`。返回 `{ok:true,data:{items,created,merged}}`，其中 `items[].relPath` 是题库中的题卡路径。

**修改关联错题**（仅同类型题可改）：

```http
PATCH /api/card
content-type: application/json

{"path":"similar_xxxx","relatedWrongIds":["错题id1","错题id2"]}
```

`GET /api/dashboard` 新增顶层 `similarQuestions` 数组（包含 `type:"similar"`、关联错题摘要等）；`GET /api/card?path=错题id` 返回的 `similar` 为该错题关联的同类型题，`GET /api/card?path=同类型题id` 返回 `relatedWrongIds` 与 `relatedWrongs`。同类型题库、关联和 AI 写入需要 MongoDB；文件模式会返回 409 并保留原有错题功能。

**同类型题普通分析（不总结错因）：**

```http
POST /api/similar/analyze
content-type: application/json

{
  "path": "similar_xxxx",
  "configId": "cfg_xxx",
  "standardId": "std_similar_analysis",
  "promptOverride": "可选的大纲内容"
}
```

按 `similar_analysis` 场景读取同类型题的题干、当前答案、知识点、题目图片，像普通数学题一样返回解题思路、步骤和答案。响应中的 `data.analysis` 只有 `question`、`answer`、`analysis`、`unclear`，不包含错因、学生评价、人格标签等诊断字段。除了 `path`，也可以不传 `path` 而直接传未保存的 `question`、`image`、`answer`、`grade`、`topic`、`point` 等草稿字段，用于录入页“分析并填入”。需要保存时用 `PATCH /api/card` 传 `path` 以及 `question` / `answer` / `analysis`；服务端会自动重建正文并保留同类型题原有的相似点、来源和关联错题。

## 周报 / 画像 / 文档

```http
GET /api/reports/weekly?student=王小明&week=2026-12-14
GET /api/reports/profile?student=王小明
GET /api/documents?student=王小明&type=学生画像
GET /api/documents?student=王小明&content=1
```

周报和画像直接从 Mongo 计算，不依赖 `report.py` 或文件索引。`documents` 包含学生档案、画像、学情数据和静态说明副本。

## 学习报告库

```http
GET /api/reports/saved
POST /api/reports/saved
DELETE /api/reports/saved?id=<报告编号>
```

`GET /api/reports/saved` 返回 `documents` 集合中 `type: "学习报告"` 的文档，按更新时间倒序；文档包含 `student`、`title`、`range`、`count`、`cardIds`、`period`、`data`、`createdAt`、`updatedAt`。

保存（不带 `id` 新建）或更新（带 `id`）都要求 `student` 已存在且 `result` 是对象；带 `id` 时该报告必须已存在，`cardIds` 会去重。

保存新报告（`id` 省略时自动创建）：

```json
{
  "student": "王小明",
  "range": "30",
  "count": 3,
  "cardIds": ["题卡 path"],
  "start": "2026-10-14",
  "end": "2026-12-17",
  "result": {
    "title": "王小明 学习报告",
    "period": {"start": "2026-10-14", "end": "2026-12-17"},
    "summary": "阶段总览",
    "confidence": "medium",
    "metrics": [{"label": "错题数", "value": "3 张"}],
    "findings": [{"title": "主要发现", "detail": "说明", "evidence": ["证据"]}],
    "suggestions": ["建议"],
    "next_steps": ["下一步"],
    "unclear": []
  }
}
```

更新已保存报告时在请求体带 `id`，会更新同一份文档（保留 `createdAt`，刷新 `updatedAt`）。报告库需要 MongoDB，文件模式返回 409。

`DELETE /api/reports/saved?id=<报告编号>` 删除一份学习报告（只匹配 `type: "学习报告"` 的文档）。报告库需要 MongoDB，文件模式返回 409；编号不存在时返回错误。

## 学生画像分析历史

```http
GET /api/students/profile-analyses?student=王小明
POST /api/students/profile-analyses
PATCH /api/students/profile-analyses
DELETE /api/students/profile-analyses?id=<画像分析编号>
```

`GET` 返回 `documents` 集合中该学生 `type: "学生画像分析"` 的历史记录，按 `createdAt` 倒序；每条记录包含 `student`、`grade`、`title`、`titleCustomized`、`summary`、`confidence`、`model`、`snapshot`、`result`、`createdAt`、`updatedAt`。未自定义名称时，`title` 默认是“日期 · 置信度高/中/低 · 学生姓名”（日期按 Asia/Shanghai 的 `createdAt` 生成）。

每次分析完成都 `POST` 一条新记录，不会覆盖旧记录：

```json
{
  "student": "王小明",
  "grade": "七上",
  "model": "gpt-4o",
  "snapshot": {"count": 10, "unanalyzed": 1, "reviewTotal": 36},
  "result": {
    "summary": "画像摘要",
    "confidence": "medium",
    "evidence": [{"point": "证据", "data": "数据"}],
    "strengths": ["优势"],
    "weaknesses": ["需要关注"],
    "priority": ["优先补什么"],
    "next_actions": ["下一步动作"],
    "unclear": ["不确定的点"]
  }
}
```

`PATCH` 可改已保存画像的内容或名称，请求体带 `id`。带 `result`（结构与 `POST` 的 `result` 相同）时整份替换 `result`，并更新 `summary`、`confidence` 和 `updatedAt`；若同时带 `title`，会标记 `titleCustomized: true`，否则未自定义名称的记录会按新置信度自动更新默认名称，自定义名称保持不变。只带 `title` 时只重命名并标记 `titleCustomized: true`。返回更新后的文档。`DELETE` 只匹配 `type: "学生画像分析"` 的文档。画像历史需要 MongoDB，文件模式返回 409；缺少学生姓名、画像内容、编号，或名称为空/编号不存在时返回错误。

## 其他已有接口

```text
GET  /api/dashboard
GET  /api/help
GET  /api/card?path=...
POST /api/card/review            # body: { "path": "学生/日期/题卡.md", "delta": 1 | -1 }，增减复习次数（不低于 0）
GET  /api/papers
POST /api/paper
DELETE /api/paper?path=...   # 删除一份组卷历史；Mongo 传试卷 id，文件模式同时删除同名 .json 和 .md
POST /api/paper/result
POST /api/export/pdf
```

`DELETE /api/paper?path=...` 只删除 `papers` 集合中的对应试卷（Mongo）或组卷历史目录下 `重组卷_*.json` 及其同名说明文件（文件模式），不会删除题卡或学生。

`GET /api/help` 按登录账号角色返回帮助文档：普通账号返回普通教师使用说明，超级管理员只返回独立的管理员帮助文档（`id: "admin"`）。

## 配置 AI

在服务器 `.env` 里放一个支持图片输入的 OpenAI 兼容模型：

```text
CUOTI_AI_BASE_URL=你的服务地址
CUOTI_AI_API_KEY=...
CUOTI_AI_MODEL=gpt-4o
```

接口按 OpenAI 兼容格式调用 `${CUOTI_AI_BASE_URL}/chat/completions`。如果地址带 `/v1`，也可以正常工作。

服务端会把图片作为 `image_url` 内容块和文字一起发送，所以必须是多模态模型；纯文本模型只能处理已经填好文字的题目。

图片会发送给你配置的模型服务商，不要用不可信的第三方地址处理学生题目。
