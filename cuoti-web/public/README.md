# public/ — 静态资源与旧版页面（由后端进程直接托管）

后端（Java 或旧版 Node）把本目录作为静态根：`/` 是旧版界面，`/app/` 是新版 Vue 界面（构建产物）。

| 路径 | 说明 |
|---|---|
| `app/` | **构建产物**：`npm run build:web`（Vite，`web/` 源码）生成，`/app/` 页面。不要手改，改 `web/src/` 后重新构建 |
| `index.html`、`app.js`、`styles.css` | 旧版界面（单页应用，冻结，不再新增功能，保留回退与未迁移页面） |
| `login.html`、`register.html`、`reset-password.html` | 登录 / 注册 / 重置密码页面壳 |
| `core/` | 旧版前端共享模块（被旧版与 Vue 部分复用） |
| `icons/`、`manifest.webmanifest`、`sw.js` | PWA 图标 / 清单 / Service Worker |

- 路径约定：新版 Vite `base: '/app/'`，构建输出 `public/app/`；接口全部走同源 `/api/...`。
- 后端配置 `CUOTI_PUBLIC_DIR`（默认 `../public`，相对 `backend-java/` 工作目录）指向本目录。
