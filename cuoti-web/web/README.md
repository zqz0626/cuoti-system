# web/ — 前端源码（Vue 3 + TypeScript + Vite）

这是 cuoti-web 的**唯一前端源码目录**；构建产物输出到 `../public/app/`（由后端作为 `/app/` 托管）。旧版界面（`../public/index.html`、`../public/app.js` 等）是冻结的旧前端，不在本目录维护。

## 目录

| 路径 | 作用 |
|---|---|
| `src/main.ts` | 应用入口（挂载 App、引入样式） |
| `src/App.vue` | 布局与导航（总览/学生/题库/后台任务/AI 设置） |
| `src/router.ts` | `/app/` 下的路由 |
| `src/views/` | 5 个页面：`OverviewView`、`StudentsView`、`BankView`、`TasksView`、`AiSettingsView` |
| `src/api/client.ts` | fetch 封装（同源 `/api`、401 处理等） |
| `src/components/` | 通用组件（如 `StatusPill.vue`） |
| `src/lib/` | 纯逻辑（dashboard 统计、job-utils、ai-prompts） |
| `src/styles/app.css` | 新版界面样式 |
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

- 只改 `web/src/**`：`npm run build:web` 后用 Java 后端（`start-java.ps1`）访问 `/app/`，或直接 `npm run dev:web` 热更新（开发时后端需在 8080 运行；连旧 Node 用 `$env:CUOTI_DEV_PROXY='http://127.0.0.1:8787'`）。
- **不要手改 `public/app/`**：每次 `build:web` 会清空重建。
- 样式基础来自 `public/styles.css`（在 `web/index.html` 里以 `/styles.css` 引入），新版页面自己的样式在 `src/styles/app.css`。
