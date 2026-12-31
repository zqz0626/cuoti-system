# 前端设计标准（Design System）

> **迁移完成状态（2026-12-30）**：Node 后端（`server.js`、`lib/`、`tests/backend`、旧启动脚本、Node Docker 配置）与旧版 `public/` 页面（`index.html`、`app.js`、登录注册页、`core/`）已删除。当前唯一后端为 Java（`backend-java/`，Spring Boot 3 + MongoDB），唯一前端为 Vue 3 + TypeScript（`web/`，构建到 `public/app/`，访问 `/app/`）；`Dockerfile`、`docker-compose.yml`、`Caddyfile` 均指向 Java 服务，`Caddyfile.hybrid`/`start-cuoti.*`/`npm run seed:dev` 等已不存在。下文如出现 Node 后端、旧版 `/` 页面、混合切流、`public/core` 等描述，均为迁移前的历史说明，不再适用；运行方式以 `README.md` / `backend-java/README.md` / `web/README.md` 为准。

本文件是 `cuoti-web` 前端颜色、排版、间距、组件和状态的唯一标准。改样式前先看这里；`/app/`（Vue）界面的 token 位于 `web/src/styles/cuoti.css`，导出 PDF 内联使用的 `public/styles.css` 保留 PDF 的原有配色。新增或调整界面 token 时同步更新本文件顶部表格。

> 适用范围：`public/index.html`、`public/app.js` 里的模板、`public/styles.css`。
> 目标：暖纸浅色 / 深色两套固定主题，一套蓝色主色，语义状态色统一，页面干净、可读、信息密度适中。
> 不在本文件里的旧页面局部固定色（打印、插画、遮罩等）可以保留，但新组件不得再新增硬编码状态色。

## 1. 颜色原则

1. **只用语义色写业务状态**：主操作 / 链接 / 选中用 `accent`；成功 / 通过 / 已验证用 `success`；等待 / 待处理 / 需要注意用 `warning`；删除 / 拒绝 / 冻结 / 危险用 `danger`。
2. **浅色和深色都通过变量自动切换**，不要写死 `#fff`、`#111`、旧蓝色等来适配某个主题。
3. **浅色背景 / 淡色胶囊**统一用 `-soft` token 或 `color-mix(in srgb, var(...) N%, transparent)`，不要另造一组十六进制色。
4. **主色按钮文字**用 `--cuoti-primary-text`，不要写死白色；深色主题下主色较亮，文字要变深。
5. 不确定颜色属于哪种语义时，先查下表；如果现有语义都不符合，新增语义 token 并同步本文件，而不是在模板里写颜色。

### 1.1 基础色板（CSS 变量）

| Token | 深色主题（默认 / `html[data-theme="dark"]`） | 浅色主题（`html[data-theme="light"]`） | 用途 |
|---|---|---|---|
| `--cuoti-bg` | `#0b1220` | `#f4f6fb` | 页面底色 |
| `--cuoti-surface` | `#121c2e` | `#ffffff` | 卡片、弹窗表面 |
| `--cuoti-surface-2` | `#1a2740` | `#eef2f9` | 次级表面、表头、筛选壳、静态 chip |
| `--cuoti-border` | `#283a55` | `#e4e9f2` | 默认分割线和边框 |
| `--cuoti-border-strong` | `#3d5271` | `#c9d3e3` | hover / 强调边框 |
| `--cuoti-text` | `#eaf1fb` | `#142033` | 主文字、标题 |
| `--cuoti-muted` | `#93a4bd` | `#64718a` | 次要说明、元信息、图标 |
| `--cuoti-accent` | `#7aa5ff` | `#2f6bed` | 品牌主色、链接、选中、主按钮（钴蓝） |
| `--cuoti-green` | `#7fd3a6` | `#1e9e6a` | 成功 / 通过（语义别名 `success`） |
| `--cuoti-amber` | `#e0b46c` | `#b97a16` | 等待 / 提醒（语义别名 `warning`） |
| `--cuoti-red` | `#f08a8a` | `#d64a4a` | 危险 / 错误（语义别名 `danger`） |
| `--cuoti-primary-text` | `#0b1220` | `#ffffff` | 主色背景上的文字 |
| `--cuoti-side-bg` | `#0f1929` | `#ffffff` | 侧栏背景 |
| `--cuoti-side-text` | `#eaf1fb` | `#142033` | 侧栏主文字 |
| `--cuoti-side-muted` | `#93a4bd` | `#64718a` | 侧栏次要文字 |

### 1.2 语义别名与组件 token

在 `public/styles.css` 顶部统一定义（已自动跟随主题切换）：

| Token | 定义 | 适用 |
|---|---|---|
| `--cuoti-success` / `-soft` | `var(--cuoti-green)` / 10% 透明混合 | 通过、已验证、完成 |
| `--cuoti-warning` / `-soft` | `var(--cuoti-amber)` / 10% 透明混合 | 待处理、待审核、需要关注 |
| `--cuoti-danger` / `-soft` | `var(--cuoti-red)` / 10% 透明混合 | 删除、拒绝、冻结、错误 |
| `--cuoti-info` | `var(--cuoti-accent)` | 信息提示、主操作 |
| `--cuoti-accent-soft` | accent 8% | 选中背景、浅色强调 |
| `--cuoti-radius-sm` / `md` / `lg` / `pill` | `8px` / `12px` / `18px` / `999px` | 控件 / 小卡片 / 页面卡片 / 状态胶囊 |
| `--cuoti-gap-sm` / `md` / `lg` | `8px` / `12px` / `20px` | 紧凑 / 常规 / 区块间距 |
| `--cuoti-shadow` / `-soft` | 黑色 14% / 7% | 浮层 / 卡片轻阴影 |

> 状态胶囊示例（统一写法）：
> `background: var(--cuoti-warning-soft); color: var(--cuoti-warning); border-color: color-mix(in srgb, var(--cuoti-warning) 30%, var(--cuoti-border));`
> 不要再写 `#a36a16`、`#a76a16` 之类近似色或两套橙色。

颜色迁移时曾把旧的 `#2e9b63`、`#b45309`、`#b94a4a`、`#b7791f`、`#c47b2c`、`#a36a16`、`#e08a2e`、`#b56b17`、`#b45349` 映射到了语义 token；后续新增样式直接使用 token 即可。

## 2. 字体与排版

- 字体兜底：`"Microsoft YaHei", "PingFang SC", system-ui, sans-serif`（正文）；代码/JSON 用 `Consolas, ui-monospace` 等宽字体。
- 页面标题由顶栏 `#view-title` 显示（`render()` 根据 `state.view` 设置）；内容区不要再重复一个同名 `<h1>` 或英文 kicker。
- 卡片标题约 `14–16px`，正文 `12.5–14px`，元信息 `10.5–12px`，页面内不要出现依赖缩放才能读的小字。
- 标题字重 `600–680`；正文 `400–550`；按钮文字用 `inherit`，不单独定义新字体。
- 支持换行：长文本、JSON、邮箱、标签使用 `overflow-wrap: anywhere`；不要把重要信息放进过窄的固定列。

## 3. 布局、间距与圆角

- 内容页最大宽度：常规页沿用现有页面容器；`intake`、AI 设置、报告生成、组卷历史、报告历史为 **1480px**；`adminAccounts` 等管理工作台以信息可读为准，不强行拉满。
- 页面卡片：`border: 1px solid var(--cuoti-border)`、`border-radius: var(--cuoti-radius-lg)`（18–20px）、`background: var(--cuoti-surface)`；卡片之间用 `gap: 12–16px`。
- 筛选/工具条：外层不要嵌套三层卡片；推荐使用 `.cuoti-admin-filter-shell-new` + `.cuoti-admin-filter-bar-v2`（参考账号管理），或已有工具栏样式。
- 小控件高度约 `32–38px`，按钮圆角 `9–10px`，输入框圆角 `10px`；主卡片内边距 `16–22px`。
- 工作台内嵌分区使用 `.cuoti-admin-inner-tabs`（两个页签时用等高、紧凑的 segmented 样式），不要把两个区上下同时渲染。
- 响应式断点沿用现有：`≤1100px`、`≤900px`、`≤700px`。窄屏下筛选条自动换行、页签均分、操作按钮可换行；不要让固定宽度撑破页面。

## 4. 标准组件

### 4.1 按钮

- 默认操作：`.cuoti-btn`。
- 主操作：`.cuoti-btn.cuoti-primary`（一个区域最多一个视觉主按钮）。
- 危险操作：`.cuoti-btn.cuoti-danger`（删除、注销、拒绝）。
- 批量/状态按钮：进入模式用普通按钮（如「批量删除」「批量注销」），模式内才显示危险批量按钮和「退出批量」。
- 不使用内联 `onclick`；统一用 `data-*` 属性 + 内容区事件委托。

### 4.2 卡片与分组

- 页面级卡片：`.cuoti-account-card`，内层不要再套多张同样带阴影的卡片。
- 头图/摘要卡：`.cuoti-admin-overview`、`.cuoti-profile-hero` 等现有样式。
- 管理页头部信息用 `.cuoti-admin-panel-head`：小标签（`cuoti-admin-panel-label`）+ 标题 + 右侧计数；不要重复顶栏页面标题。

### 4.3 筛选条

- 账号管理请统一使用：
  - 外层：`.cuoti-admin-filter-shell.cuoti-admin-filter-shell-new`
  - 行：`.cuoti-admin-filter-bar-v2`
  - 字段：`.cuoti-admin-filter-field`（可附加 `-id-field` / `-date-field` / `-page-field`）
- 字段顺序：账号 ID → 时间从 → 时间到 → 每页显示 → 重置。
- 账号管理页面只保留账号 ID + 提交时间（信息变更）或注册时间（账号审批 / 账号状态）；不要恢复类型、状态、角色下拉筛选。
- 数据审计等有大量筛选项的页面沿用 `.cuoti-audit-filter-field` 和现有 `auditSectionFiltersControlsHtml()` 生成逻辑，不另起一套样式。

### 4.4 内嵌页签（操作区 / 信息区）

- 使用 `adminAccountPaneTabsHtml()` 生成的 `.cuoti-admin-inner-tabs` / `.cuoti-admin-inner-tab`。
- 选中态：`data-active="true"`，主色文字 + 白色/表面背景；未选中：muted 文字 + 透明背景。
- 页面标题、说明、页签、筛选条按此顺序排列；按 `state.adminAccountsPane` 只渲染一个 pane。

### 4.5 批量模式工具条

- 外层：`.cuoti-batch-toolbar.cuoti-batch-toolbar-v2`。
- 普通态：说明文案 + 进入批量按钮（`.cuoti-admin-batch-idle`）。
- 模式态：`.cuoti-admin-mode-note` 标签 + 全选本页 + 危险批量按钮 + 「退出批量」。
- 仅在模式内显示 `.cuoti-batch-check` 勾选框；普通态不显示勾选框，并保留单条操作。
- 批量成功后清空选择、退出模式。

### 4.6 状态胶囊 / 标签

- 账号状态：`.cuoti-account-status[data-status="active|pending|rejected|disabled"]`。
- 数据审计：`.cuoti-audit-pill[data-status="..."]`、`data-role`、`data-kind`、`data-direction`。
- 语义：`active`/`published` → accent；`pending` → warning；`rejected`/`removed`/`disabled`/`deleted` → danger；`disabled` 额外可用中性 surface。
- 数据审计的「数据操作」标记（`data-source="data"`）使用 warning 色，账号操作使用 accent。
- 标签使用既有 `.cuoti-account-role` / `.cuoti-tag` 等，不新增随机色。

### 4.7 空状态、错误、加载

- 空状态：`.cuoti-audit-empty` / `.cuoti-admin-request-empty` 等已有类；标题用 `strong`，说明用 `p`，不写开发调试文案。
- 错误提示：`data-error="true"` 或 `.cuoti-audit-error`；使用 `danger-soft` + `danger`，不要用原生 `alert`。
- 加载：统一 `<div class="cuoti-loading">…</div>` 或已有局部加载文案。
- 删除 / 注销确认一律走 `openConfirmDialog()`，禁止 `window.confirm` / `alert` / `prompt`。

## 5. 状态与交互

- 过渡：`border-color`、`background-color`、`box-shadow`、`color` 用 `0.16s ease`；不引入大幅度弹跳/花哨动画。
- hover：边框 `border-strong` 或 accent 30–38% 混合；focus-visible：`box-shadow: 0 0 0 3px var(--cuoti-accent-soft)` 或现有 focus 规则。
- disabled：`opacity: .5` 左右、`cursor: not-allowed`；不要用颜色暗示可点击。
- 表格/列表行可点击时保留 hover 反馈；批量模式中隐藏单条危险操作，避免误触。
- 深色/浅色都要检查对比度；不能只在浅色下好看。
- 编辑/输入使用局部刷新保持焦点，不在每次键盘输入后全量 `render()`（搜索框可沿用现有恢复焦点实现）。

## 6. CSS 书写与维护规则

1. **单一主题源**：`public/styles.css` 顶部是唯一的 canonical token 定义（深色 `:root, html[data-theme="dark"]` + 浅色 `html[data-theme="light"]`）；不要再在文件后面追加一套 `--cuoti-bg` 等主题变量。
2. **不要重排旧样式**：`styles.css` 很大，靠后置规则覆盖；新样式优先追加到末尾并写明区块注释。现有 `:root` 小块只保留图标/字段等非主题变量（如 `--cuoti-select-chevron`、`--cuoti-field-bg`）。
3. 新组件使用语义 token；确实需要新 token 时加在顶部 canonical 区块（并同步本文件表格），不要在组件里直接写十六进制。
4. 避免 `!important` 扩散；只在覆盖旧规则且说明原因时使用。
5. 修改 `public/` 下应用壳资源后递增 `public/sw.js` 的 `CACHE` 版本（当前格式 `cuoti-shell-vNNN`）。
6. 不引入构建步骤、CSS 框架、图标库或 React/Vue；使用现有原生 HTML/CSS/JS。
7. 颜色/组件改完必须用浏览器真实页面检查浅色和深色主题、窄屏布局与交互，不只靠代码静态检查。

## 7. 页面级约定（摘要）

- **账号管理**：一级页签「信息变更 / 账号审批 / 账号状态」；每个页面内部两个内嵌页签「操作区 / 信息区」；筛选区只保留账号 ID + 时间；批量操作是模式，不是常驻勾选框。
- **数据审计**：账号列表、账号工作台、归档工作台、操作记录四类页面共用 `.cuoti-audit-*` 样式；tab、筛选、行、日志、详情结构遵循 `auditTabsHtml()` / `auditSectionFiltersControlsHtml()` / `auditLogItemHtml()` 等既有函数，不为单个页面另造视觉语言。
- **登录 / 账号 / AI 设置 / 报告 / 组卷 / 学生 / 题库**：继续使用现有组件和 token；调整仅限与标准冲突处，不做一次性重做。

## 8. 例外

- 打印样式、PDF 纸张内容、插画、头像裁剪遮罩、验证码/第三方回退图等固定场景可以使用固定颜色；但改变时应确认印刷/图像可读性，并在代码中加简短注释说明原因。
- 迁移中尚未完全替换的旧规则可以保留旧值，但修改到该区域时优先顺手改成语义 token。
