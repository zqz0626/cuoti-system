# web/ — 前端源码（Vue 3 + TypeScript + Vite）

这是 cuoti-web 的**唯一前端源码目录**；构建产物输出到 `../public/app/`（由后端作为 `/app/` 托管）。旧版 `public/` 页面（`index.html`、`app.js`、登录注册 HTML、`core/`）已移除，`public/` 只保留 `app/` 构建产物、`icons/` 与供 PDF 内联的 `styles.css`。

## 目录

| 路径 | 作用 |
|---|---|
| `src/main.ts` | 应用入口（挂载 App、引入样式） |
| `src/App.vue` | 布局与导航（学生/题库/录入/组卷/报告/导入导出；超级管理员为管理概览/账号管理/数据审计）；右上角主题图标/设置/帮助/账号；挂载 `ConfirmDialog` 与 `AiRunModal`；登录/注册/找回密码使用独立的无侧栏布局 |
| `src/router.ts` | `/app/` 下的路由与登录守卫（`createWebHashHistory`：`#/login`、`#/register`、`#/reset-password` 等） |
| `src/views/` | 页面：`OverviewView`、`StudentsView`、`BankView`、`IntakeView`、`SimilarFinderView`（AI 找同类型题独立页）、`ComposeView`、`ComposeHistoryView`、`ReportView`、`ReportHistoryView`、`DataExportView`、`AccountView`、`AdminOverviewView`、`AdminAccountsView`、`DataAuditView`、`SettingsView`（账号设置/页面设置/AI 设置三个 tab）、`AiSettingsView`（内嵌在设置页）、`HelpView`，以及 `auth/` 下的 `LoginView`、`RegisterView`、`ResetPasswordView` |
| `src/api/client.ts` | fetch 封装（同源 `/api`、401 跳转 `#/login`、`apiRaw` 不跳转、`apiUpload` 二进制上传等） |
| `src/components/` | 通用与业务组件（`StatusPill`、`ConfirmDialog`（全局页内确认弹窗，替代原生 confirm）、`AiRunModal`（统一 AI 确认弹窗）、`AccountSettingsPanel`（账户安全/申请/退出登录）、`NavIcon`（侧栏导航 SVG 图标）、`BankCardDetailModal`、`ExportOptionsPanel`、`ReportResult`、`AdminPager`、`audit/`、`intake/` 等） |
| `src/lib/` | 纯逻辑（dashboard 统计、job-utils、ai-prompts、session 登录态、markdown 渲染、`confirm.ts` 页内确认弹窗状态、`ai-run.ts` AI 确认弹窗状态与选择结果、`theme.ts` 全站主题状态（含跟随系统）、`ui-prefs.ts` 页面偏好（界面密度/减少动效/顶栏副标题/自动展开当前分组）、`import-details.ts` 导入预览详情（前端解析所选 ZIP 补全，不改后端接口），以及 compose/report/export/intake/account/admin/audit/student-profiles/bank-card 等业务 helper）；`src/lib/core/` 为原 `public/core` 的 `bank.js`/`tags.js`/`text.js` 纯函数 |
| `src/styles/cuoti.css` | 原 `public/styles.css` 的副本（canonical token 与既有组件类，由 `main.ts` 引入） |
| `src/styles/app.css` | 新版界面补充样式与全局细节（无下划线链接、焦点环、卡片阴影、页面淡入、细滚动条等） |
| `src/styles/auth.css` | 登录/注册/找回密码页样式 |
| `src/styles/prefs.css` | 页面偏好样式：紧凑密度（`html[data-density="compact"]`）与减少动效（`html[data-reduce-motion="true"]`） |
| `src/types.ts` | 共享类型定义 |
| `vite.config.ts` | base `/app/`；开发端口 5174；`/api` 等代理到 `CUOTI_DEV_PROXY`（默认 `http://127.0.0.1:8080`）；构建输出 `../public/app` |
| `tsconfig.json` | TypeScript 配置（strict） |
| `index.html` | Vite 入口页 |

## 常用命令（在 `cuoti-web/` 目录执行）

```powershell
npm run dev:web      # Vite 开发服务，默认 http://127.0.0.1:5174/app/，/api 代理到 Java 8080
npm run typecheck    # vue-tsc 类型检查
npm run build:web    # 构建到 public/app/（Java/Node 后端直接托管 /app/）
npm run test:web     # Vitest 单测（tests/frontend）
```

- 只改 `web/src/**`：`npm run build:web` 后用 Java 后端（`start-java.ps1`）访问 `/app/`，或直接 `npm run dev:web` 热更新（开发时后端需在 8080 运行）。页面路由为 hash 模式：`#/login`、`#/overview`、`#/students`、`#/bank`、`#/intake?kind=wrong|similar`、`#/similar-find`、`#/compose`、`#/compose/history`、`#/report`、`#/report/history`、`#/export?tab=export|import|history`、`#/account`、`#/admin`、`#/admin/accounts?tab=changes|approval|status`、`#/admin/audit?tab=accounts|archives|events`（导出内容在页面上勾选、可多选后统一导出；旧的 `?tab=students|wrong|papers|reports|profiles` 会自动打开导出并预选对应内容；旧地址 `#/tasks` 重定向到 `#/export`；超级管理员访问任何业务页面、`#/export`、`#/tasks` 都会回到 `#/admin`）、`#/settings?tab=account|page|ai`、`#/help`。
- **不要手改 `public/app/`**：每次 `build:web` 会清空重建。
- 样式基础来自 `src/styles/cuoti.css`（在 `src/main.ts` 里 import；`web/index.html` 不再依赖 `/styles.css`）；旧 `public/styles.css` 只服务于冻结的旧页面，最终随旧页面一起移除。
