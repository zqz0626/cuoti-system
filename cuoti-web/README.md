# 错题系统 · cuoti-web

> **日常开发约定（2026-12-31 起）**：主工作副本在 `G:\work\cuoti-web`（Git 分支 `feature/vue3-ts`）。后端默认使用 **Java / Spring Boot**（`backend-java/`），前端默认使用 **Vue 3 + TypeScript**（`web/`）。一键启动：在 `cuoti-web` 目录运行 `.\start-java.ps1`，然后访问 `http://127.0.0.1:8080/app/`（旧版页面仍在 `/`）。旧的 Node 后端（`server.js` + `lib/`）仅作为尚未迁移功能的实现与回退保留，**不再新增功能**；新接口只写 Java，新页面只用 Vue。详见 [JAVA-MIGRATION.md](./JAVA-MIGRATION.md)。

独立浏览器版，不依赖 DSH 侧边栏，也不需要 AI agent 在后台。

## 快速开始（本机默认：Java 后端 + Vue 3 前端）

```powershell
# 1) MongoDB（已运行可跳过；本机数据库已迁到 G 盘）
& 'G:\dev-tools\mongo\start-mongo.ps1'

# 2) Java 后端（同时托管 /app/ 新版与 / 旧版页面）
cd G:\work\cuoti-web
.\start-java.ps1            # 或 start-java.cmd；默认 http://127.0.0.1:8080/app/
```

- 新版界面：http://127.0.0.1:8080/app/ ｜ 旧版界面：http://127.0.0.1:8080/
- 前端热更新：`npm run dev:web`（Vite，默认 5174，`/api` 代理到 Java 8080；连旧 Node 回退时设 `CUOTI_DEV_PROXY=http://127.0.0.1:8787`）。
- 前端构建：`npm run build:web` → 输出 `public/app/`；后端测试：`cd backend-java; mvn test`（48 项，临时库）。
- 旧版 Node 后端（`server.js` + `lib/`，仅回退/未迁移接口）：`.\start-cuoti.ps1 -Port 8788` 或 `node server.js`（8787）；`start-cuoti.ps1` 会自动用 `G:\dev-tools\mongo` 启动 MongoDB。`start-cuoti.cmd`、`start-lan.*` 等均为旧 Node 启动脚本。

## 目录结构

```text
cuoti-web/
├─ backend-java/        Java 后端（Spring Boot 3 + MongoDB，Maven；IDEA 打开 pom.xml）
│  ├─ src/main/java/com/cuoti/web/   config / security / service / web
│  ├─ src/main/resources/            application.yml、提示词/字段/分类/帮助资源
│  └─ src/test/java/com/cuoti/web/   集成测试（临时库 + 临时 home）
├─ web/                 前端源码（Vue 3 + TypeScript + Vite）→ 构建到 public/app/
│  ├─ src/views/        页面：总览/学生/题库/后台任务/AI 设置
│  ├─ src/api/          接口客户端；src/components/ 组件；src/lib/ 纯逻辑；src/styles/ 样式
│  ├─ src/router.ts     /app/ 路由
│  └─ vite.config.ts    base=/app/、/api 代理到 8080、outDir=../public/app
├─ public/              静态资源：旧版页面（index.html/app.js/styles.css/登录注册页等）+ app/（Vue 构建产物，勿手改）
├─ lib/ + server.js     旧版 Node 后端（冻结，仅未迁移接口与回退）
├─ scripts/             维护脚本（dev-seed、java:sync-* 同步提示词/字段/分类/帮助）
├─ tests/               前端单测(Vitest)、E2E(Playwright)、Node 后端单测
├─ screenshots/         界面截图（文档用）；ci/ GitHub Actions 配置样本
├─ start-java.ps1/.cmd  默认启动（Java 后端 + 静态资源；-Port、-RebuildWeb）
├─ start.ps1 / start-cuoti.* / start-lan.* / start-env.ps1   旧版 Node 启动脚本（回退用）
├─ Caddyfile / Dockerfile / docker-compose.yml   生产部署（Node 镜像）；Caddyfile.hybrid 为阶段 A 混合路由示例
└─ .env                 本机配置（不入库；SMTP / 注册模式等）
```

- **改界面只改 `web/src/`**，`public/app/` 是 `npm run build:web` 的产物；旧版页面直接放在 `public/` 根下。
- **后端只写 Java（`backend-java/`）**；Node 文件冻结只作参考/回退；前端只写 `web/`（Vue 3 + TS）。
- 更多：后端见 [backend-java/README.md](backend-java/README.md)，前端见 [web/README.md](web/README.md)，迁移与切流见 [JAVA-MIGRATION.md](JAVA-MIGRATION.md) / [JAVA-CUTOVER.md](JAVA-CUTOVER.md)。

启用账号后，首次启动会用 `cuoti-web/.env` 的 `CUOTI_USERNAME` / `CUOTI_PASSWORD` 创建唯一的超级管理员；之后账号与验证码保存在 MongoDB。登录页可以注册，注册不需要用户名，**必须验证邮箱**（需要先在 `.env` 配置 SMTP），系统会自动分配从 1 开始的数字账号 ID；手机号不参与任何验证或登录。新账号默认要超级管理员在左侧「账号管理」里批准后才能登录；每个账号可在左侧「个人资料」查看账号 ID、修改个人信息、邮箱和密码。每个账号有自己独立的数据工作区；超级管理员左侧有「账号管理」「数据审计」，普通账号左侧有「数据导出」：可选择学生/错题/组卷/报告生成 ZIP，组卷和报告只导出只读 PDF，注销账号前会自动把工作区数据归档到数据审计。登录页支持账号 ID 或已验证邮箱加密码，以及已验证邮箱验证码登录；忘记密码通过已验证邮箱找回。部署配置详见 `CLOUD.md`。

不使用 AI 分析时，不需要配置大模型；录入、学生、检索、组卷照常可用。分析模式需要先在设置里配置支持视觉的模型。

左侧竖向导航：`错题系统` 是总览入口，下面依次是 `学生`、`题库`、`录入`、`组卷`、`报告`、`AI 设置`；`录入` 下分 `错题` / `同类型题`，`组卷` 下分 `开始组卷` / `组卷历史`，`报告` 下分 `生成报告` / `报告历史`；三个分组每次打开/刷新页面都默认收起，点标题可临时展开/收起；`帮助` 在右上角刷新右边。学生检索框在左侧学生列表顶部，题库检索框在筛选工具栏第一行左侧，顶栏不放置检索框。

右上角还有「新版界面」入口（`/app/`）：这是 Vue 3 + TypeScript 界面，已包含总览、学生、题库、录入、组卷、报告、导入导出、个人资料、管理概览、账号管理、数据审计、后台任务、AI 设置、帮助以及登录/注册/找回密码；旧版 `/` 在清理前仍可访问，两边登录会话共用。

完整教师使用文档：[使用文档.md](使用文档.md)  
云服务器部署：[CLOUD.md](CLOUD.md)  
手机录入 API：[API.md](API.md)  
AI 开发交接：[AGENTS.md](AGENTS.md)

## 预览

![总览 · 暖纸浅色](screenshots/overview.png)

![总览 · 深色](screenshots/overview-dark.png)

![学生列表与学生详情](screenshots/students.png)

学生页左侧列表顶部是检索框和“+ 新学生”按钮，下面按全部 / 七年级 / 八年级 / 九年级筛选（两列按钮），有分组时还可按分组筛选；列表固定按最近错题排序。

![学生页搜索结果](screenshots/student-search.png)

![错题页筛选](screenshots/errors.png)

![手机录入](screenshots/intake.png)

![AI 设置](screenshots/settings.png)

![组卷](screenshots/compose.png)

![题卡](screenshots/card.png)

![带图题卡](screenshots/card-image.png)

## 旧版 Node 后端启动（仅回退）

```powershell
.\start.ps1
```

或者：

```powershell
node server.js
```

然后打开：

```text
http://127.0.0.1:8787
```

## 手机访问（同一 Wi-Fi）

默认 Java 后端也可以局域网访问：`.\start-java.ps1 -Port 8788` 后，手机浏览器打开 `http://<电脑局域网IP>:8788`（Spring 默认监听所有网卡；防火墙需放行该端口）。下面的命令是旧版 Node 后端的局域网启动脚本：

电脑和手机连同一个 Wi-Fi，双击：

```text
cuoti-web\start-lan.cmd
```

或者：

```powershell
powershell -ExecutionPolicy Bypass -File .\start-lan.ps1 -Port 8788
```

它会启动一个局域网服务，并打印类似：

```text
电脑本机：http://127.0.0.1:8788
手机访问：http://10.27.194.227:8788
```

手机浏览器打开打印出来的那个地址即可。

手机浏览器里所有页面都能用：学生、错题、手机录入、组卷、历史、结果回写和导出 PDF。PDF 在手机上会走浏览器下载。

可以把这个地址“添加到主屏幕”，但它本质还是连接电脑上的数据服务，电脑上的服务必须一直开着。普通局域网是 `http://`，浏览器不允许完整 PWA 安装/离线缓存；想要真正的手机 App 体验，需要用 Tailscale 或 Cloudflare Tunnel 提供 HTTPS。

如果手机打不开，用管理员 PowerShell 执行一次：

```powershell
New-NetFirewallRule -DisplayName "Cuoti Web 8788" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8788 -Profile Private
```

注意：

- 电脑上的服务要一直开着；
- 手机和电脑必须同一 Wi-Fi；
- 访客网络/AP 隔离会导致手机访问不了；
- 公网访问建议 Tailscale 或 Cloudflare Tunnel，不要直接暴露端口。

![手机布局](screenshots/mobile.png)

## 存储模式

设置 MongoDB 后，**新学生、新题卡、复习次数直接写 MongoDB，不再生成 Markdown 题卡**：

```text
MONGODB_URI=mongodb://127.0.0.1:27017/cuoti
MONGODB_DB=cuoti
```

第一次连接到空库且 `CUOTI_MONGO_AUTOSYNC` 不是 `0` 时，会从旧 Markdown 导入一次；这是覆盖式同步，务必先备份。之后日常读写以 Mongo 为准，但部分接口仍需要 `config.json` 的 `root`，Mongo 读取失败时会尝试回退文件；不要把它当成完全脱离文件目录。

没有 `MONGODB_URI` 时才使用文件模式：

```text
错题库/学生/日期/题卡.md
```

Mongo 模式下数据全部在文档库里：

- `students`：学生；
- `cards`：题卡、正文、标签、图片 Data URL；
- `papers`：组卷记录和结果；
- `documents`：学生档案、画像、学情摘要、学生画像分析历史（`type: "学生画像分析"`）、学习报告（`type: "学习报告"`）、被隔离的非题卡文档（`type: "学情周报" | "组卷快照"`），以及静态说明文档副本；

网页不再生成题卡/卷子 Markdown，数据目录也不再保留业务 Markdown。AI 模型配置、分析标准和提示词大纲按账号保存在 `~/.cuoti-system/ai-settings-accounts/<账号>.json`（含 API Key），不存入 `documents`，不会随数据导出或数据审计归档离开当前账号；旧版全局 `ai-settings.json` 启动时会归到当前超级管理员账号。

后端直接提供 Mongo 版统计：

```text
GET /api/reports/weekly?student=王小明
GET /api/reports/profile?student=王小明
GET /api/documents?student=王小明
```

网页服务和 DSH Skill 也可以共用：

```text
~/.cuoti-system/mongo.json
```

Skill 查询：

```bash
python scripts/db.py configure --uri "mongodb://127.0.0.1:27017/cuoti" --db cuoti
python scripts/db.py status --json
python scripts/db.py students --json
python scripts/db.py cards --student "王小明" --json
python scripts/db.py search --query "全等" --json
```

查看状态：

```text
GET /api/mongo/status
```

手动同步：

```text
POST /api/mongo/sync
```

也可以运行：

```bash
npm run mongo:sync
```

## 数据

读取 `~/.cuoti-system/config.json` 指向的错题库。组卷页会写入重组卷记录，并在录入结果时回写复习次数。当前指向：

```text
F:\错题系统样例
```

## 功能

- 明暗切换：右上角按钮切换深色/浅色，选择保存在浏览器 localStorage；
- 总览：统计、8 周趋势、专题/错因、最近错题；
- 录入：电脑/手机拍题或粘贴原题，选学生，也可以现场新增学生；专题、知识点、错因、难度、标签、备注全部可以不填，只填题目也能保存为「待分析」；点「分析并填入」只是给草稿，不强制采用；「AI 设置」页可以让用户自己填写兼容 OpenAI 的多模态模型地址、模型名和密钥；不配置 AI 时用本地规则；
- 学生：左侧学生列表（默认每页 6 人，可切换 6/12/24/48）+ 右侧学生详情（统计、复习次数、解析进度、常错专题；详情分为“错题记录 / 画像分析 / AI 分析”三个页签，错题记录默认每页 5 道，可切换 5/10/20）、检索、按年级筛选；有分组时可按分组筛选并与年级条件叠加；列表顶部搜索框右侧可以直接“+ 新学生”，创建后自动选中并定位到新学生；
- 题库表格：默认每页 10 道，可切换 5/10/20/50，含复习次数；按年级筛选，点行看题卡；
- 组卷：学生是筛选项，默认「全部学生 · 同类型」，也可选具体学生；卷名默认「日期 · 题数」，可手动修改，用于历史区分；右侧筛选/勾题，顶部「已选题目」框显示当前卷子；左侧实时渲染试卷；换筛选条件不会清空左侧已选题；题目上可直接上移/下移/移除；支持智能推荐、去重、保存历史、独立载入原卷；录入结果会回写复习次数；答案可放最后、只给提示或不带；导出 PDF 时 A4 分页、页眉页码、题目不跨页、答案另页，保存位置由用户选择；
- 题库：统一管理错题与同类型题，支持类型列/类型筛选、按年级和标签筛选；同类型题可不指定学生，并可与错题多对多关联；
- 同类型题：错题卡里点“AI 找同类型题”，AI 按新场景返回题目、解答和图片，预览后写入题库并自动关联原错题；题目/解答图片分别保存并在题卡分组显示；
- 同类型题分析：同类型题卡里点“AI 分析”，按“同类型题分析”场景做普通题目分析，只给思路、步骤和答案，不总结错因；预览后可写回题卡；
- 直接录入：左侧“录入”下分“错题 / 同类型题”二级导航；同类型题可以不选学生、不关联错题直接保存，支持题目/解答图片，并可用“同类型题分析”AI 填充答案和思路；
- 题库状态：题库列表的“状态”列只有待分析 / 已分析，和复习次数共用“开启改动 / 锁定”开关，错题和同类型题都会立即保存；
- 学习报告：报告结果采用总览、指标、发现、建议、下一步布局；生成后直接显示在页面右侧，所有报告内容可编辑，可保存报告（MongoDB `documents`），在“报告 → 报告历史”中查看、修改、导出 PDF 或删除；已保存报告的查看弹窗只读，操作放在列表行；
- 报告历史与生成报告状态隔离：查看/修改/导出历史报告不会带回生成报告页；生成页的学生、时间范围、勾题和未保存草稿在切换视图后仍保留；
- 学生画像分析：分析完成后自动保存到 MongoDB，在学生的“AI 分析”页签集中管理；历史列表显示默认名称（日期 · 置信度高/中/低 · 学生姓名）、时间、模型和错题数，完整内容在弹窗中查看/编辑；支持按名称、摘要或内容搜索，时间/置信度各三态排序并按先启用者优先，编辑弹窗内可修改名称，支持删除；每次分析新增一份记录，刷新后仍保留；
- 统一页面内弹窗：所有删除确认、操作提示使用自定义页面内模态框，不再调用浏览器原生 `confirm` / `alert`；确认框支持取消、遮罩、Esc，并在提交期间禁用按钮。
- 账号管理：信息变更 / 账号审批 / 账号状态三个页面内部都有「操作区 / 信息区」页内切换；筛选只保留账号 ID 与提交时间或注册时间；批量删除、批量注销是点击后才显示勾选框的独立模式，成功后自动退出。
- 数据审计：超级管理员可按账号查看全部内容，账号列表支持筛选/搜索/统计，账号审计工作台按学生、题库、组卷、报告与文档、导入 PDF、AI 设置和操作日志分类；每个分类支持服务端搜索、组合筛选、日期、排序、分页和逐条查看完整原始字段；操作日志汇总登录、账号操作、数据操作等轨迹；注销归档同样支持完整分类筛选和详情查看。
- AI 结果预览与编辑：AI 分析结果进入页内模态框查看，可点“编辑”进入编辑状态再应用/写回；录入分析需点“应用到录入”才会写入表单。生成报告后直接显示在报告页右侧，编辑、保存和导出放在报告内容下方；“AI 分析”页签中的历史记录点击后打开“学生画像分析”弹窗，带“编辑”按钮，可修改后保存回历史。
- 题库筛选：支持年级、类型、状态、专题、知识点、错因、标签筛选，多个条件叠加，并与搜索和分页一起生效；
- 标签：每个标签最多 7 个字（超过自动截断），题库表格新增“标签”列；
- 题库日期排序：“日期”表头右侧提供 ↑ / ↓ 小箭头，可切换日期正序 / 倒序，筛选、搜索和分页沿用当前排序；
- 二级导航：组卷下有“开始组卷 / 组卷历史”，报告下有“生成报告 / 报告历史”。组卷历史可以查看和删除试卷，查看弹窗里可以“编辑试卷”；报告历史可以查看、修改、导出 PDF 和删除报告，查看弹窗只读；查看报告/查看试卷使用独立弹窗；已保存报告在编辑弹窗点“应用修改”后会自动保存，不再显示“更新到报告库”按钮。
- 宽屏布局：主要页面最大宽度 1480px；报告生成页桌面端为左侧 430px 选题栏、右侧自适应预览栏（右栏内容独立滚动）；查看报告/查看试卷使用 1180px 弹窗。
- 录入标题：顶栏按当前类型显示“错题录入 / 同类型题录入”，内容区不重复类型大标题。
- 组卷与题卡：学情周报、组卷文档等非题卡 Markdown 不再被当作错题导入；生成的试卷按右侧“已选题目”的顺序排列。
- 历史检索：组卷历史支持按试卷名称、学生、专题、知识点搜索，并按生成日期起止筛选；报告历史支持按报告名称、学生、周期、报告内容搜索，并按生成日期起止筛选。
- 学生与题库检索：学生页检索框嵌在左侧学生列表顶部，年级筛选紧接其下；题库页第一行左侧为检索框，后面接年级 chips，结果统计靠右；第二行六个筛选字段等宽排列，工具栏不加外层卡片边框。
- 模型错误提示：模型测试连接、AI 分析和录入分析遇到模型报错时，会转换成可读的中文原因和下一步建议（Key 无效、额度不足、模型/地址错误、上下文过长、图片不支持、限流、超时、返回格式异常等），保留状态码和错误代码。
- 题卡：正文、同类型题/关联错题、复习次数、题卡图片（同目录自动显示，或 Markdown 图片，点击放大）、左侧题卡导航栏（按日期分组、搜索筛选、点击跳转、上一张/下一张）；
- 帮助：页面地图与上手流程、模型与提示词、学生与分组、录入与题库、组卷、报告、数据备份、常见问题；配置了错题库目录时还会合并其中的难度标定、错因分类、老师手册。

## 开发、构建与测试

在 `cuoti-web/` 下（需要 Node 与 npm；Vue/Vite/TypeScript/Vitest/Playwright 都是 `devDependencies`）：

```powershell
npm run dev:web        # Vite 开发服务器（5174），/api 代理到 CUOTI_DEV_PROXY（默认 127.0.0.1:8787）
npm run build:web      # 重新生成 public/app/（已提交，可直接由 node server.js 在 /app/ 提供）
npm run typecheck      # vue-tsc 检查 web/（Vue 3 + TypeScript）
npm run test:backend   # node --test：纯函数、任务队列、真实 HTTP 任务 API（临时库；无 Mongo 时部分 skip）
npm run test:web       # Vitest：共用前端纯函数、Vue 组件
npm run test:e2e       # Playwright：旧版首页、Vue 页面、后台任务（需本地 MongoDB 与 Edge/Chrome）
npm run seed:dev       # 写入开发/学习用示例数据（只写 cuoti_seed_* 临时测试库，不碰真实数据）
npm run seed:drop      # 删除种子测试库（默认 cuoti_seed_dev）
```

`npm run dev:web` 只服务新版界面；旧版页面/登录仍由 `node server.js` 提供。修改 `web/src/` 或 `public/core/*.js` 后要重新 `npm run build:web` 并提交 `public/app/`。测试会使用独立的临时 MongoDB 库、临时端口和临时 `CUOTI_HOME`，不会读写真实数据；详细说明见 [AI-DEVELOPMENT.md](./AI-DEVELOPMENT.md) 第 6 节。

想先看效果再读代码，可以运行 `npm run seed:dev`：脚本会在 `cuoti_seed_dev` 测试库和系统临时目录的独立 `CUOTI_HOME` 里准备 2 名学生、4 道错题、1 道同类型题、1 份组卷和 1 份学习报告，并打印如何用 8790 端口启动一个只连测试库的演示服务。它拒绝任何非 `cuoti_seed_*`/`cuoti_test_*`/`cuoti_dev_*` 的库名，也不会加载真实 `.env` 或写入真实 `~/.cuoti-system`；演示时不要设置 `CUOTI_PASSWORD`，否则演示数据（属于 `local` 工作区）不会显示在登录账号里。

## 说明

- 这是浏览器前端，不是 DSH 插件；DSH 侧边栏版本仍然保留。
- 前端有两套：旧版 `/` 是原生 HTML + CSS + ES Module JavaScript（`public/app.js` 已拆分出共用 `public/core/`，无构建）；新版 `/app/` 是 `web/` 下的 Vue 3 + TypeScript + Vite，构建到 `public/app/`。新版样式已内聚到 `web/src/styles/`（`cuoti.css` 复制自旧 `public/styles.css` 的 `cuoti-*` token，另有 `app.css`/`auth.css`），`web/index.html` 不再引用 `/styles.css`；旧版页面待清理。
- 后端 `server.js` 是唯一入口，默认经 `lib/mongo-store.js` 读写 MongoDB；未配置 MongoDB 时回退到 `lib/data.js` 读取题卡、`lib/paper.js` 保存组卷和回写复习次数。目录自包含，不依赖 DSH 插件目录。后台任务队列 `lib/job-queue.js` 使用 MongoDB `generation_jobs` + GridFS `job_files`，无需 Redis 或独立 worker。
- **后端正在迁移到 Java**：`backend-java/` 是 Spring Boot 3.5 + MongoDB 工程（可用 IDEA 直接打开 `pom.xml`），与现有 Node 后端共用同一 MongoDB 数据与会话/密码兼容格式；当前已完成健康检查、登录/会话、账号信息、Mongo 状态、`/api/dashboard`、AI 设置（`/api/settings/ai*`，共用 Node 的每账号 AI 设置 JSON 文件，默认提示词用 `npm run java:sync-prompts` 同步）、后台任务（`/api/jobs`：Mongo 持久化队列、Edge/Chrome 无头打印 PDF、按学生生成数据导出 ZIP；导出字段清单用 `npm run java:sync-export-fields` 同步）、`/api/data/export/catalog` 与旧版界面所需的工作区主要接口（分类 `/api/taxonomy`、学生新增/改年级、题卡保存/读取/编辑/复习、图片 `/api/asset`、组卷、学习报告/文档/周报画像汇总、同步 PDF、AI 分析与同类型题 `/api/analysis*`/`/api/analyze`/`/api/similar/*`、学生画像历史 `/api/students/profile-analyses` 与帮助 `/api/help`、旧版导出页的同步导出/画像导出/导出导入历史/导入 PDF 下载、数据导入预览/确认/还原与直接复制给账号），并可直接托管 `public/` 的 `/` 与 `/app/`；新版 `/app/` 的总览、学生、题库、录入、组卷、报告、导入导出、个人资料、管理概览、账号管理、数据审计、后台任务、AI 设置、帮助与登录/注册/找回密码页面均已迁移到 Vue 3 + TypeScript 并通过浏览器烟测（旧版 `/` 暂留待清理）。Java 版同步导出、后台 `data-export` 与 `/api/data/transfer` 已支持完整选项（学生/题卡/组卷/报告混选、自定义字段、匿名隐私、按题目复制）；尚未迁移的仅 `/api/superadmin/*` 其余未列接口（数据审计详细分栏已全部迁移）；`/api/mongo/sync` 也已迁移（`MongoSyncIntegrationTest` 3 项；仅显式调用，不做启动自动导入）；登录与验证（注册邮箱验证码与注册、邮箱验证码登录、找回密码、修改密码、`PATCH /api/account` 个人资料与 GridFS 头像、SMTP `CUOTI_SMTP_*`）已迁移；超级管理员第一批（`/api/admin/users*` 注册审批、`/api/superadmin/users*` 账号管理与注销归档、`/api/superadmin/account-requests*` 与 `/api/account/requests*`、`/api/superadmin/data-audits`、`/api/superadmin/audit/logs`）已迁移。迁移计划、兼容契约、IDEA/命令行运行方式与未完成清单见 [JAVA-MIGRATION.md](./JAVA-MIGRATION.md) 与 [backend-java/README.md](./backend-java/README.md)；**混合切流与回退方案见 [JAVA-CUTOVER.md](./JAVA-CUTOVER.md)**。迁移期间 Node 后端继续保留，可作为回退。
- 题卡图片通过 `/api/asset` 按题卡目录读取，只允许图片文件，不能读取目录外文件。
- 深色/浅色两套都是固定实色、不透明，不跟随 DSH 主题背景。

## 开发文档

- [AI-DEVELOPMENT.md](./AI-DEVELOPMENT.md)：**AI 接手第一入口**：10 分钟交接流程、代码地图、常见改动配方、验证流程、当前未完成需求。
- [ROADMAP.md](./ROADMAP.md)：现代化路线图：分阶段计划、完成状态、验收清单、风险与回滚、何时再评估技术选型。
- [JAVA-MIGRATION.md](./JAVA-MIGRATION.md)：后端 Java/Spring Boot 迁移方案、Node 兼容契约、当前已完成范围、后续阶段与切流步骤。
- [backend-java/README.md](./backend-java/README.md)：Java 工程在 IntelliJ IDEA 中打开/运行/测试的说明。
- [ARCHITECTURE.md](./ARCHITECTURE.md)：系统边界、模块职责、请求/启动生命周期、数据模型、核心业务流程、安全不变量与已知限制。
- [AGENTS.md](./AGENTS.md)：最详细的开发交接总览（启动、架构、数据存储、交互约定、验证清单）。
- [DESIGN-SYSTEM.md](./DESIGN-SYSTEM.md)：前端颜色、排版、间距、组件与状态标准；`public/styles.css` 顶部 canonical token 区块的唯一说明。
- [BACKEND-STANDARDS.md](./BACKEND-STANDARDS.md)：后端模块边界、路由与响应契约、参数校验、安全、审计/导出规范、接口文档与分支提交规范。
- [API.md](./API.md)：HTTP 接口索引与字段说明。
- 分支：`main` 不包含社区功能；社区功能在 `feature/community` 分支开发，不合并回主分支。
