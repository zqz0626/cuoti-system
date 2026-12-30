# 后端书写标准与接口规范（Backend Standards）

> **迁移完成状态（2026-12-30）**：Node 后端（`server.js`、`lib/`、`tests/backend`、旧启动脚本、Node Docker 配置）与旧版 `public/` 页面（`index.html`、`app.js`、登录注册页、`core/`）已删除。当前唯一后端为 Java（`backend-java/`，Spring Boot 3 + MongoDB），唯一前端为 Vue 3 + TypeScript（`web/`，构建到 `public/app/`，访问 `/app/`）；`Dockerfile`、`docker-compose.yml`、`Caddyfile` 均指向 Java 服务，`Caddyfile.hybrid`/`start-cuoti.*`/`npm run seed:dev` 等已不存在。下文如出现 Node 后端、旧版 `/` 页面、混合切流、`public/core` 等描述，均为迁移前的历史说明，不再适用；运行方式以 `README.md` / `backend-java/README.md` / `web/README.md` 为准。

本文件是 `cuoti-web` 后端（`server.js` + `lib/*.js`）的开发和评审标准。接手修改前先读 [AI-DEVELOPMENT.md](./AI-DEVELOPMENT.md)、[ARCHITECTURE.md](./ARCHITECTURE.md) 和 `AGENTS.md` 的架构/数据存储章节，再看本文件和 [API.md](./API.md)。

> 技术栈：Node.js ESM，单进程 `server.js`，业务模块在 `lib/`，唯一 npm 运行依赖 `mongodb`。不引入 Web 框架或 ORM。开发/测试工具（Vue 3 + TypeScript + Vite、Vitest、Playwright）在 `devDependencies`，后台任务队列基于 MongoDB（`lib/job-queue.js`），不引入 Redis/消息中间件。

## 1. 模块边界

| 层 | 位置 | 职责 | 不要做 |
|---|---|---|---|
| HTTP 入口 | `server.js` | 路由匹配、鉴权、读取参数/请求体、调用业务函数、写响应 | 在路由里写复杂业务查询或拼接大段 HTML |
| 账号与权限 | `lib/accounts.js` | 账号、注册/登录、验证码、审批、账号操作审计 | 在别的模块直接读写 `users` 绕过公开函数 |
| 工作区存储 | `lib/mongo-store.js`、`lib/workspace.js` | 学生/题卡/组卷/文档读写，`ownerId` 隔离 | 绕过 `workspaceCollection()` 写用户数据 |
| 数据审计/归档 | `lib/data-audit.js` | 审计查询、脱敏、归档读取、`data_audit_log` | 把 `ownerId`、API Key 等字段返回给前端 |
| 数据导入导出 | `lib/data-transfer.js` | ZIP 导出（学生完整资料包=结构化 JSON+PDF；单独组卷/报告=PDF-only）、导入预览/还原、旧版 PDF 只读兼容、超管转交 | 在别处另写一套打包逻辑 |
| 后台任务队列 | `lib/job-queue.js` | MongoDB 持久化任务、原子领取、并发/租约/过期清理、GridFS 结果文件、错误脱敏 | 在路由里直接跑长任务；绕开 owner 校验读任务结果；把 payload/GridFS fileId 返回前端 |
| AI 配置与提示词 | `lib/ai-config.js`、`lib/analysis*.js` | 每账号配置、提示词解析、模型调用、错误包装 | 把 `apiKey` 返回浏览器或写日志 |
| 文件模式兼容 | `lib/data.js`、`lib/paper.js` 等 | 无 Mongo 时的历史读取/写入路径 | 假设 Mongo 模式下一定走文件 |
| 无依赖工具 | `lib/zip.js`、`lib/tags.js`、`lib/cards.js` 等 | 通用纯函数 | 引入第三方包做本来很小的事 |

**新增业务模块**：优先放到 `lib/<feature>.js`，导出具名 async 函数；`server.js` 只保留薄路由。若功能同时涉及账号、审计、工作区，分别调用对应模块，不要在路由里复制查询。

## 2. 路由与响应契约

### 2.1 路由位置与顺序

- 所有路由写在 `server.js` 的 `http.createServer` 大处理函数中，按 `req.method` + `url.pathname` 分支匹配。
- 新 API 必须在静态文件兜底（`GET !startsWith('/api/')`）之前，并且在鉴权检查之后。
- 需要登录的接口：`const current = await sessionUser(req); if (!current) { json(res, 401, { ok: false, error: '需要登录' }); return }`
- 超级管理员接口：`if (!current || current.role !== 'super_admin') { json(res, 403, { ok: false, error: '需要超级管理员权限' }); return }`
- 权限检查必须在读请求体、查数据库之前完成，避免未授权探测。

### 2.2 响应形状

成功统一返回：

```json
{ "ok": true, "data": {} }
```

失败统一返回：

```json
{ "ok": false, "error": "可直接展示的中文错误" }
```

- 使用 `json(res, status, body)` 写 JSON；一般成功 `200`，创建资源 `201`，参数错误 `400`，未登录 `401`，无权限 `403`，不存在 `404`，冲突 `409`，未配置/不可用 `503`。
- 历史例外必须保留兼容，不要"顺手统一"：`POST /api/analysis` 直接返回 `runAnalysis()` 的扁平对象；`POST /api/analyze` 在本地规则兜底时可能 `200` 并附带 `aiError`；`POST /api/export/pdf` 返回二进制 PDF。
- 对外错误必须是用户能理解的中文；不要直接返回 MongoDB/上游供应商原始报错、堆栈或 token。模型相关错误统一经 `lib/model-errors.js` 包装。
- `readBody` 默认上限 12MB；大请求体场景（如需要）显式传上限并说明理由。新的 JSON 请求记得 `content-type: application/json`。

### 2.3 参数读取与校验

- 查询参数在路由中逐项读取并传给业务函数，不要把整个 `url.searchParams` 直接传下去。
- 枚举、ID 数组、日期、分页大小都在业务函数再校验一次，不能只信前端。
- **IDs**：数字账号 ID 可用 `Number` 或字符串匹配，但必须明确；对象/记录 ID 转字符串并 `trim()`；批量接口对空数组/非法 ID 明确返回 400。
- **字符串**：限制最大长度；搜索词用 `escapeRegExp` / 现有 `auditRegex` 辅助函数，避免正则注入或灾难性回溯。
- **分页**：`pageSize` 在服务端 clamp（例如账号管理/审计为 5–50，其他列表按模块现状），`page` 最小 1；返回 `{ items, total, page, pageSize, totalPages }`（或模块既有等价结构）。
- **日期**：日期字符串格式 `YYYY-MM-DD`；范围含首尾。账号注册/审计时间按 `+08:00` 当天 00:00:00.000 到 23:59:59.999；历史接口若约定本地时间则保持模块一致性。非法日期忽略或返回空结果，不要产生 `Invalid Date` 查询条件。
- 账号管理的筛选：信息变更只按账号 ID + 提交时间；账号审批/账号状态只按账号 ID + 注册时间。后端可保留旧参数（`pendingType`、`historyStatus`、`status` 等）兼容，但新前端不再发送。

### 2.4 后台任务路由（`feature/vue3-ts`）

- 任务创建 `POST /api/jobs` 必须按 `type` 白名单校验 payload（`pdf`: 非空 html ≤12MB；`data-export`: 至少一个选择键并按白名单整理）；拒绝未知类型，成功用 `202` 返回 `{ok:true, data:公共任务对象}`。
- 任务查询/下载/取消/重试只允许任务 `ownerId`；公共任务对象不返回 `ownerId`、`payload`、`meta`、GridFS fileId；下载只允许 `succeeded` 任务（未完成 409），用 `result.downloadUrl`（`/api/jobs/:id/download`）。
- 排队中可取消（`cancelJob`），失败/取消可重试（`retryJob`），状态不符合时返回 409；任务状态：`queued/running/succeeded/failed/cancelled`。
- 任务 handler 在 `server.js` 启动段注册，返回 `{buffer, filename, contentType, meta?}`；不要在 handler 中直接写 HTTP 响应。
- 未启用账号的本机模式沿用现有数据接口约定：使用 `local` 工作区 owner。

## 3. 业务模块书写规范

### 3.1 函数与命名

- 导出的业务函数用描述性驼峰：`listAccountAuditSummariesPage`、`getAccountAuditOverview`、`queryAccountAuditSection`、`getAccountAuditItem`、`listAllAuditLogs`、`getDataAuditOverview`、`queryArchiveAuditSection`、`getArchiveAuditItem`。
- 内部辅助函数放在模块内，不导出；避免两个模块复制同一段格式化/日期/脱敏逻辑。
- 分页查询统一走既有 helper（例如 `auditPage()` / `auditPaged()` / `auditRegex()`），不要每个 section 自己算出不同的分页字段。
- 保持函数短小；复杂查询拆成 prepare/query/decorate 三段（可参考 `data-audit.js` 的 summary/section 组织）。

### 3.2 错误处理

- 业务函数抛 `httpError(status, message)` 或带 `statusCode` 的 Error；最外层 catch 统一转 JSON。
- `try/catch` 只包住真正可能失败的 IO/外部调用，不要在 catch 里吞掉错误后返回空数组假装成功（读取失败应返回错误状态）。
- 批量操作部分失败时明确报告已处理/失败项与原因，不静默丢数据。

### 3.3 工作区隔离与 Mongo

- 普通业务数据一律通过 `workspaceCollection(name)` / 对应 store 函数访问；当前账号由 `enterWorkspace(ownerId)` 提供。不要直接 `db.collection('cards')` 读取用户工作区（除非是审计/归档这种明确按 ownerId 跨账号只读场景，且必须带 ownerId 条件）。
- 审计/归档查询要带 `ownerId` 或 `authorId`/`targetOwnerId` 条件；归档数据来自 `data_audit_records`，不要混回普通工作区。
- 查询只需要的字段时用 projection（如 `{ data: 0 }` 省掉导入 PDF 二进制）；返回前统一脱敏（`stripOwner` 等）。
- 写操作优先 Mongo；若功能只能 Mongo，按既有模式返回 409/明确说明，不做静默降级。
- 不运行破坏性的 `syncFromFiles()` / force 同步来“修复”数据，除非用户明确要求并已备份。
- 不要修改 `_id`、`ownerId` 等归属字段来复制数据；复制走数据转移/导入逻辑。

## 4. 数据审计与日志标准

- 登录成功：`login_success`；社区等功能在 `feature/community` 分支有其独立日志事件，主分支不包含社区事件。
- 账号操作事件写 `account_audit`；跨账号数据动作写 `data_audit_log`。审计查询合并两者，但写入时必须选对集合。
- 日志 `details` 只存排障所需元信息：ID、类型、计数、来源、目标账号、操作说明等；**不得**写密码、验证码、API Key、Authorization、完整令牌、真实 JSON 用户数据。
- 审计输出（`getAccountAuditOverview` / `queryAccountAuditSection` / `getAccountAuditItem` / `getDataAuditOverview` / `queryArchiveAuditSection` / `getArchiveAuditItem`）：
  - 不返回 `ownerId`、`apiKey`、`authorization`、`secret`、`password` 等字段；
  - AI 设置只返回配置名称、模型、API 地址、`hasKey` 与提示词/标准/大纲；
  - 题目详情的完整正文/图片/原始 JSON 可以返回，但不得跨 owner 查询。
- 新事件必须同时在 `lib/data-audit.js` 的 `ACCOUNT_AUDIT_LABELS` / `auditEventDescription()` 里提供中文说明，否则审计页只显示原始事件名。
- 归档只保存 `students/cards/papers/documents`；没有导入 PDF、AI 设置（主分支也没有社区数据）。

## 5. 数据导出 / 导入

- 导出包不包含密码、验证码、AI 设置、API Key、审计日志、未选数据或其他账号数据。
- 当前导出格式为 `cuoti-export` **version 2**。选择学生时默认导出该学生全部关联资料：`students.json`、`cards.json`（错题+关联同类型题+图片）、`papers.json`、`reports.json`、`profile-analyses.json`、`documents.json`、`imported-files.json` 及对应 PDF；结构化记录必须能被导入还原为可编辑的独立副本（题卡 ID、学生姓名、报告 `cardIds` 等引用要重映射）。单独选择 `paperIds`/`reportIds` 仍保持 PDF-only；导入必须兼容 version 1 旧包。
- 导入时先 `previewImportPackage()` 展示数量与分组（students/cards/papers/reports/documents/importedFiles/pdfs），再 `importExportPackage()` 写库；导入数据复制为新副本，同名加「（导入）」，重复 `exportId` 拒绝。预览选择学生时应联动选中其全部关联资料；selection 语义和 v2 包内文件见 `ARCHITECTURE.md` 与 `API.md`。
- 学生包中结构化组卷/报告已经导入时，附带 PDF 不重复写入 `imported_files`；旧版数据包、单独导出的组卷/报告 PDF，以及用户只选 PDF 的情况仍存 `imported_files` 只读，读取接口需登录且只能读自己的文件；不要直接把磁盘路径暴露给浏览器。
- 导出/导入/转移写 `data_audit_log`，便于审计串联。

## 6. 安全清单（每次改后端必查）

- [ ] 接口有登录检查；超级管理员接口有角色检查；需要资源归属的查询带 ownerId/current.id。
- [ ] 不向浏览器返回 `apiKey`、密码哈希、验证码、会话 token、其他账号私密字段或 `ownerId`。
- [ ] 用户输入参与正则前已转义；排序/筛选字段在白名单内，不把任意字符串拼进 Mongo 查询键。
- [ ] 路径读取用 `resolveInside` / `readAsset` 校验在根目录内，文件扩展名白名单。
- [ ] 删除/批量删除是显式操作，有确认；不会误删当前登录管理员或超管唯一账号。
- [ ] 新增接口/参数已写入 `API.md`；新增帮助行为已写入 `lib/docs/HELP*.md` 与 `使用文档.md`。
- [ ] 不提交 `.env`、用户 API Key、真实学生/账号数据、临时测试输出。

## 7. 接口文档标准（`API.md`）

所有 HTTP 接口以 `API.md` 为索引。新增/修改接口时按以下格式补充或更新：

1. **方法与路径**：`GET /api/superadmin/audit/accounts`，必要时附查询参数示例。
2. **权限**：是否需要登录，是否仅超级管理员，普通用户应返回什么状态码。
3. **参数**：查询参数 / JSON body，字段类型、可选值、默认值、分页上下限；日期格式与含首尾约定。
4. **响应**：成功时 `data` 结构、关键字段、分页结构、错误响应 `{ok:false,error}`。
5. **副作用/审计**：写操作对数据库、日志、会话、缓存的影响；删除类操作明确是否归档/不可恢复。
6. **兼容性**：旧参数或旧响应字段是否保留，弃用时写清替代方案。

当前关键接口范围：

- 账号/登录/审批：`/api/login`、`/api/account`、`/api/superadmin/users`（`adminView=1`，支持 `accountId`、`status`、`registeredFrom/registeredTo`、`pendingFrom/pendingTo`、`rejectedFrom/rejectedTo`，旧 `approvalAccountId/approvalStatus` 兼容）、`/api/superadmin/account-requests`、批量删除/注销。
- 数据审计：`GET /api/superadmin/audit/accounts`、`/audit/account`、`/audit/account-item`、`/audit/logs`、`/audit/archive`、`/audit/archive-item`；账号分区 `overview|students|cards|papers|documents|importedFiles|ai|logs`；旧 `/api/superadmin/data-audits` 兼容保留。
- 其余现有接口见 `API.md` 对应章节；社区接口不在主分支（在 `feature/community` 分支开发）。

## 8. 分支与提交规范

- 主分支 `main` 只包含稳定通用功能；社区功能不在主分支合并，在 `feature/community` 分支开发（该分支包含社区帖子、媒体、评论、审核、相关审计日志与文档）。其他独立开发使用 `feature/<name>` 分支。
- 切分支前先 `git status --short` 确认工作区；不要把临时测试脚本、截图、真实数据提交进仓库。
- 提交信息用 `feat:` / `fix:` / `refactor:` / `docs:` / `ui:` / `test:` 前缀，一次提交聚焦一个主题（如 `refactor: move community feature off main`、`docs: add frontend and backend standards`）。
- 合并前至少完成：`node --check` 相关文件、真实 API/浏览器验证、公开文档同步；不要绕过测试把未验证的分支直接合入主分支。
- 文档同步矩阵：改接口 → `API.md`；改账号/管理行为 → `lib/docs/HELP-ADMIN.md`、`lib/docs/HELP.md`、`使用文档.md`；改样式/组件 → `DESIGN-SYSTEM.md`；改约定/架构 → `AGENTS.md`、`ARCHITECTURE.md`，必要时同步 `AI-DEVELOPMENT.md`；改缓存版本 → `public/sw.js`。

## 9. 代码格式与验证

- 2 空格缩进，单引号（按现有文件风格），行末不加多余空格；不要批量重排已有文件，避免制造大 diff。
- 保持单文件风格；新增路由/函数位置靠近同主题区域；删除/重命名函数时全局搜索引用并更新注释/文档。
- 至少运行：

```powershell
node --check server.js
node --check public/app.js
node --check lib/<changed>.js
npm run test:backend
```

- 改后端后重启 Node，调用实际接口确认 HTTP 状态与 `{ ok, data }`；改前端后用真实浏览器操作关键路径、检查 console；不能只说“代码检查通过”。
- 自动化测试在 `tests/backend/*.test.mjs`（node --test）、`tests/frontend/*.test.ts`（Vitest）、`tests/e2e/app.spec.ts`（Playwright）；测试必须使用独立临时数据库、临时端口与临时 `CUOTI_HOME`，结束清理，不污染真实数据。新增/修改任务队列或路由要补对应测试；`jobs-api.test.mjs` 会真实打印 PDF，需要本机 Edge/Chrome。

## 10. 近期已建立的约定（不要回退）

- `listUsersAdmin()`：`registeredFrom/registeredTo` 过滤已注册账号注册日期；`pendingFrom/pendingTo` 过滤待审批账号注册日期；`rejectedFrom/rejectedTo` 过滤已拒绝账号注册日期；`accountId`/`pendingAccountId`/`rejectedAccountId` 继续按账号 ID 筛选。
- 账号管理账号状态批量操作是模式：`state.superUserBatchMode`；进入模式才显示勾选框；成功后退出模式。
- 审计详情接口必须脱敏并返回完整原始内容；日志详情允许展开 JSON，但不得包含敏感字段。
- 主分支没有 `lib/community.js` 和 `/api/community/*`；社区相关代码只在 `feature/community` 分支。
