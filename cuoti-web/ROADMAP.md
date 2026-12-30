# 现代化路线图（ROADMAP）

> **迁移完成状态（2026-12-30）**：Node 后端（`server.js`、`lib/`、`tests/backend`、旧启动脚本、Node Docker 配置）与旧版 `public/` 页面（`index.html`、`app.js`、登录注册页、`core/`）已删除。当前唯一后端为 Java（`backend-java/`，Spring Boot 3 + MongoDB），唯一前端为 Vue 3 + TypeScript（`web/`，构建到 `public/app/`，访问 `/app/`）；`Dockerfile`、`docker-compose.yml`、`Caddyfile` 均指向 Java 服务，`Caddyfile.hybrid`/`start-cuoti.*`/`npm run seed:dev` 等已不存在。下文如出现 Node 后端、旧版 `/` 页面、混合切流、`public/core` 等描述，均为迁移前的历史说明，不再适用；运行方式以 `README.md` / `backend-java/README.md` / `web/README.md` 为准。

> 最后更新：**2026-12-30**，当前开发分支 `feature/vue3-ts`（基线 `main` `b893f13`）。
> 本文回答“接下来按什么顺序做、做到什么算完成、哪些暂时不做”。接手先读 [AI-DEVELOPMENT.md](./AI-DEVELOPMENT.md) → [ARCHITECTURE.md](./ARCHITECTURE.md) → 本文。

> **2026-12-30 路线更新（用户决策）**：后端开始从 Node.js 渐进迁移到 **Java / Spring Boot**（便于用 IDEA 开发），见 [JAVA-MIGRATION.md](./JAVA-MIGRATION.md)。下方“不换 Java”的旧原则已失效；Phase 2–5 中与前端迁移、存储治理、运维相关的内容仍然有效；后端实现与迁移状态以 `JAVA-MIGRATION.md` 为准。Node 后端在迁移期间保留为回退实现。

## 0. 原则与非目标

**路线：继续使用 Node.js ESM + MongoDB 单体，Vue 3 + TypeScript 渐进替换旧版前端；不换语言、不做微服务。**

- 稳定性优先于新功能：每个阶段先补测试与安全边界，再迁移界面或改存储。
- 渐进迁移：新版 Vue 应用在 `/app/`，旧版在 `/`；未迁移页面继续走旧版，不允许出现功能空窗。
- 数据安全第一：所有测试用独立临时 MongoDB 库 + 临时 `CUOTI_HOME` + 临时端口；不运行 `sync force`、不删除真实数据、不打印密钥。
- 每个阶段必须：代码 + 测试 + 文档 + 真实浏览器/接口验证 + 提交并 push；失败可回滚。
- 分支：`main` 保持稳定；新功能在 `feature/<name>`（当前 `feature/vue3-ts`）；社区只在 `feature/community`，不合回 `main`。

**当前明确不做（除非触发第 6 节条件）：**

- 不重写为 Java/Spring（技术栈更重、迁移成本远大于当前收益）。
- 不引入微服务、Kafka、Elasticsearch、向量数据库。
- 不一次性重写 1.3 万行旧版前端，不改用 React/SSR/微前端。
- 不引入 Redis：后台任务已用 MongoDB 原子领取；只有多实例共享限流/缓存成为刚需时再评估。
- 不改动用户已有 AI 配置、自定义提示词、真实学生数据。

## 1. 当前状态（2026-12-30）

已落地：

- **文档体系**：`AI-DEVELOPMENT.md`、`ARCHITECTURE.md`、`AGENTS.md`、`BACKEND-STANDARDS.md`、`DESIGN-SYSTEM.md`、`API.md`。
- **后端后台任务**：`lib/job-queue.js`（MongoDB `generation_jobs` + GridFS `job_files`，原子领取、并发、租约回收、7 天清理）与 `/api/jobs` 路由；`pdf` 与 `data-export` 两类任务已真实跑通。
- **自动化测试**：后端 `node --test`（纯函数、队列、真实 HTTP 任务 API）、前端 Vitest（共用 core + Vue 组件）、Playwright E2E（旧版首页、Vue 页面、后台任务下载）。
- **前端第一步**：`public/core/*.js` 共用纯函数，旧版 `public/app.js` 转 ES Module；SW `v189`。
- **前端第二步（部分）**：`web/` Vue 3 + TS + Vite 应用，`/app/` 已迁移总览 / 学生 / 题库（只读）/ 后台任务 / AI 设置；样式沿用 `public/styles.css` 的 canonical token。
- **依赖**：`mongodb` 升到 `^8.0.0`（运行时 `npm audit --omit=dev` 0 漏洞）。
- **本阶段**：GitHub Actions CI（静态/后端/E2E 三个 job）与 PDF/AI 进程内并发限制（见第 2 节 Phase 1）。

仍待完成的关键缺口：

- 访问/错误日志、健康检查、测试种子数据脚本。
- Vue 新版只覆盖 4 个页面，其余页面仍是旧版（双轨并存）。
- 题卡图片在 Mongo 中是 Data URL，大文档会影响查询/导出/备份（Phase 3）。
- 多实例部署尚未就绪（限流计数、导入 token、AI 设置仍是本机/进程内）——当前单实例足够，按第 6 节触发条件评估。

## 2. 分阶段计划

标记：`[x]` 已完成并有验证；`[ ]` 待做。

### Phase 1：工程基线与运行时稳定（进行中）

目标：让“改完能自动验证”，并给 PDF/AI 加上硬上限，避免一个批量操作打满服务器。

- [ ] GitHub Actions CI：工作流模板已写好（`cuoti-web/ci/github-actions.yml`），复制为仓库根 `.github/workflows/ci.yml` 后启用；**尚未提交为生效工作流、尚未首跑**（当前 GitHub OAuth 令牌缺少 `workflow` scope，推送被拒绝）。本地已逐项验证等价命令（typecheck / test:web / build:web / test:backend / test:e2e）。
  - `static`：`npm ci` → `typecheck` → `test:web` → `build:web` → 校验 `public/app` 构建产物与提交一致
  - `backend`：MongoDB service + Playwright Chromium（设为 `CUOTI_CHROME`）→ `npm run test:backend`
  - `e2e`：MongoDB service + Playwright Chromium（`CUOTI_E2E_CHANNEL=chromium`）→ `npm run test:e2e`，失败上传 `test-results`
- [x] 进程内并发限制 `lib/concurrency.js`（FIFO 信号量）
  - PDF：所有 `printPdf()` 调用（同步导出、后台任务、导入导出内 PDF）共享受 `CUOTI_PDF_CONCURRENCY`（默认 2）
  - AI：`runAnalysis()` 的上游 fetch 受 `CUOTI_AI_CONCURRENCY`（默认 3），超时 120s 从真正发起请求开始算
  - 单测：`tests/backend/concurrency.test.mjs`
- [x] 环境变量模板补齐：`.env.example` 增加 `CUOTI_JOB_CONCURRENCY`、`CUOTI_JOB_POLL_MS`、`CUOTI_PDF_CONCURRENCY`、`CUOTI_AI_CONCURRENCY`
- [x] 可选访问日志：`CUOTI_ACCESS_LOG=1` 时每个请求输出 `[access] <requestId> <方法> <路径> <状态码> <耗时>ms`（不含 query/body/cookie/密钥），响应头带 `x-request-id`；实现 `lib/access-log.js`，测试 `tests/backend/access-log.test.mjs`。错误日志的结构化仍待做（当前仍由最外层错误响应 + 控制台记录）
- [x] `GET /api/health`（兼容 `/healthz`）：无需登录，返回 `{ok, status, mongoReady, jobQueueReady, uptimeSeconds}`，不返回数据/配置；已加入 `jobs-api.test.mjs` 验证
- [x] `scripts/dev-seed.mjs`：向**显式指定**的临时库/临时 `CUOTI_HOME` 写入 2 名学生、4 道错题、1 道同类型题、1 份组卷与 1 份学习报告；库名必须是 `cuoti_seed_*`/`cuoti_test_*`/`cuoti_dev_*`，否则拒绝运行；支持 `--reset`、`--drop`，不读写真实配置/数据；测试 `tests/backend/dev-seed.test.mjs`（含真实临时库写入、幂等重置、非法库名拒绝、清理）
- [ ] 给后台任务补一个取消/重试的 API 层测试（目前取消/重试由队列单测覆盖，HTTP 测试覆盖了 409 冲突路径）

验收：`npm run typecheck`、`npm run test:web`、`npm run test:backend`、`npm run test:e2e`、`npm run build:web` 全绿；CI 在 GitHub 上首跑通过（若失败按日志修复）。

### Phase 2：继续迁移 Vue 3 页面（逐页替换，保留旧版兜底）

目标：把高频/高价值页面迁到 `web/`，旧版仍可兜底；每一步都先补 API 类型和测试。

顺序与要点（每页完成标准：功能对齐旧版、浅/深主题、窄屏、错误/空/加载态、E2E 或组件测试、文档更新、旧版入口保留）：

1. **AI 设置**（已完成，`web/src/views/AiSettingsView.vue`）：模型配置列表/新增/编辑/测试连接/激活/删除；六个场景切换；默认标准只读，自定义标准新增/编辑/删除/搜索与“设为场景默认”；大纲查看/新增（预填默认内容）/编辑/删除/搜索；最终提示词预览（默认收起、standard 合并规则与旧版一致）；删除使用页面内确认框；API Key 只保存在服务端、不回显（E2E 也校验接口响应无明文）。已知取舍：未加入旧版的“常用模型官网”链接面板和恢复默认标准/大纲入口（旧版仍可操作）；AI 分析弹窗中的“从弹窗新增大纲/标准”仍属于未迁移的录入/报告等页面。E2E：`tests/e2e/app.spec.ts` 第 4 条；单测：`tests/frontend/ai-prompts.test.ts`。
2. **录入（错题/同类型题）**：上传图片、本地草稿、AI 分析预览后应用、保存；同类型题多图、关联错题；复用现有 JSON 字段。
3. **组卷**：选择题目、生成、保存/历史、导出 PDF（可接到后台 `pdf` 任务）、结果回写与复习次数。
4. **报告**：生成（SSE 可选，先用同步/后台任务）、编辑器、保存/历史/删除/导出 PDF；报告页状态隔离必须保持。
5. **导入导出**：先读 `data-transfer.js` 与现有预览 token 流程；学生/题目/组卷/报告入口语义、v2 包兼容、后台导出任务、导入预览/确认。
6. **账号 / 账号管理 / 数据审计**：普通账号页与管理端分页面；超管权限、脱敏、归档只读、批量操作模式。
7. **帮助中心**：`/api/help` 数据 + 受限 Markdown；`##` 目录、搜索、scrollspy 需对齐。

每迁完一页：在 `App.vue` 导航加入口、旧版移除或保留入口（过渡期两边都可进）、更新 README/使用文档/AI-DEVELOPMENT 的“已迁移列表”，并补一条 E2E 或组件测试。迁移全部完成后才考虑把 `/` 切到 Vue 作为默认入口（`server.js` 路由调整 + 登录后跳转 + SW/缓存策略 + 回滚开关）。

### Phase 3：题卡图片与大文件存储治理

问题：题卡图片以 Data URL 存在 `cards` 文档里，单文档上限 16MB、`readBody` 12MB；查询、导出、备份都会变大变慢。

- 目标方案：新增 GridFS 桶（如 `card_assets`）或对象存储，`cards.images` 保存引用（assetId/url），既有 Data URL 保持**兼容读取**。
- 改动范围：题卡保存/编辑/查看（旧+新前端）、同类型题、`lib/data.js` 文件模式、导入导出 v2、审计详情、删除清理、备份/恢复。
- 必须：幂等迁移脚本（先 dry-run、输出统计，不直接跑真实数据）；迁移前后数量/哈希校验；旧记录仍可读；失败可回滚（迁移不删除原字段直到验证完成）。
- 验收：含多张大图（>8MB）的测试学生可保存、查看、导出、导入还原；`cards` 文档大小受控；测试 E2E 通过；更新 ARCHITECTURE/API/AGENTS 数据模型说明。

### Phase 4：可观测性与运维

- Phase 1 的访问日志/健康检查完善并写入运维文档；错误日志保留 requestId 便于排查。
- Docker Compose 健康检查、日志轮转/保留策略；备份恢复演练步骤（`mongodump`/`mongorestore` + `~/.cuoti-system` 配置）。
- 可选的只读运维统计（队列积压、失败数、PDF 并发占用）；不暴露学生数据/密钥。
- 验收：给出《运维手册》小节（`CLOUD.md` 或 `OPERATIONS.md`），模拟一次备份→恢复→验证。

### Phase 5：规模化准备（按触发条件，不提前做）

- 多实例前：把登录/注册/找回密码限流计数、导入预览 token、AI 设置共享化（Mongo/Redis 或 sticky session）；`job-queue` 已支持多 worker 原子领取。
- 需要高并发任务/定时任务时再评估 BullMQ/Redis；对象存储（S3/OSS/MinIO）用于图片与导出文件。
- 仅在团队/多租户/企业集成等需求出现时再评估新语言/服务（如 Java 只接新模块，不整站重写）。
- 验收：压测与故障演练结果、回滚方案、部署文档。

## 3. 每阶段验证与提交清单

```powershell
# 在 cuoti-web/ 下
npm run typecheck
npm run test:web
npm run test:backend      # 需要 MongoDB；jobs-api.test.mjs 需要 Edge/Chrome
npm run test:e2e          # 需要 MongoDB + 本机 Edge（CI 用 CUOTI_E2E_CHANNEL=chromium）
npm run build:web         # 改了 web/ 或 public/core/ 必须重新构建并提交 public/app/
```

- 文档同步：接口 → `API.md`；架构/数据模型/环境变量 → `ARCHITECTURE.md` + `AGENTS.md`；AI 接手流程/阶段状态 → `AI-DEVELOPMENT.md` + 本文；样式 → `DESIGN-SYSTEM.md`；用户流程 → `lib/docs/HELP.md`、`使用文档.md`、`README.md`。
- 提交：英文 `type: summary`，小步提交到功能分支；不要提交 `.env`、`data/`、`node_modules/`、测试输出、真实学生信息。
- 合并前：至少一个完整 review + 所有 CI 绿 + 迁移/回滚说明。

## 4. 风险与回滚

| 风险 | 缓解 |
|---|---|
| 前端迁移导致旧功能回归 | 旧版 `/` 保留，逐页迁移；每页 E2E/组件测试；`public/core` 改动双端回归 |
| 并发限制降低吞吐 | 默认值保守但可配置（`.env`）；后续可做队列优先级/取消；监控排队与失败数 |
| PDF/Chromium 进程失控 | `printPdf` 30s 超时 kill、并发上限、后台任务租约回收；失败可重试 |
| 图片迁移损坏数据 | dry-run、不删原字段直到验证、备份后执行、按学生/数量核对；旧格式兼容读取 |
| 多实例状态不一致 | 当前明确单实例；扩容前完成 Phase 5 前置项，不直接开多实例 |
| AI 上游费用/超时 | `CUOTI_AI_CONCURRENCY` 限流、120s 超时、错误中文包装与脱敏；不记录密钥 |
| CI 与本机环境差异 | CI 用 Playwright Chromium 与 MongoDB service；本地用 Edge；日志/产物定位差异后修 |

回滚：功能分支可直接回退提交；数据迁移阶段先 `mongodump` 备份并按脚本说明回滚；Vue 新版出问题时可只使用 `/`（旧版完整可用），不影响后端 API。

## 5. 环境变量（与本次改动相关）

| 变量 | 默认 | 说明 |
|---|---|---|
| `CUOTI_JOB_CONCURRENCY` | 2 | 后台任务同时执行数（每实例） |
| `CUOTI_JOB_POLL_MS` | 1000 | 队列轮询间隔（毫秒） |
| `CUOTI_PDF_CONCURRENCY` | 2 | 同时运行的 PDF 打印进程上限（所有入口共用） |
| `CUOTI_AI_CONCURRENCY` | 3 | 同时进行中的 AI 模型请求上限（每实例） |
| `CUOTI_E2E_CHANNEL` | `msedge` | Playwright 浏览器 channel（CI 用 `chromium`） |
| `CUOTI_E2E_PORT` | 8791 | E2E 临时服务端口 |
| `CUOTI_E2E_DB` | `cuoti_e2e` | E2E 临时数据库名 |

## 6. 什么时候需要重新评估技术选型

满足以下任意两条，再启动“换架构/加中间件”的评估，而不是提前做：

- 多学校/多租户 SaaS，需要计费、组织架构、强事务或合规审计；
- 同时在线数百人以上，单 Node 实例出现 CPU/内存瓶颈（先看监控数据）；
- 后台导出/PDF/AI 任务量与 SLA 超出单实例队列能力，需要分布式调度；
- 团队主体转为 Java 开发者，或必须对接 Java 生态的企业系统；
- 需要跨数据中心/多活、消息中间件、搜索/向量能力。

即便到那时，也优先：Node 单体 + 新模块/新服务并存 → 渐进迁移，而不是整站重写。

## 7. 快速入口

- [AI-DEVELOPMENT.md](./AI-DEVELOPMENT.md)：接手流程、代码地图、改动配方、测试命令。
- [ARCHITECTURE.md](./ARCHITECTURE.md)：模块、数据模型、后台任务流程、前端双轨架构。
- [API.md](./API.md)：含 `后台任务` 接口。
- [AGENTS.md](./AGENTS.md)、[BACKEND-STANDARDS.md](./BACKEND-STANDARDS.md)、[DESIGN-SYSTEM.md](./DESIGN-SYSTEM.md)。
- 测试：`tests/backend`、`tests/frontend`、`tests/e2e`；CI：`.github/workflows/ci.yml`。
