# 切流记录（已归档）

> 2026-12-30 迁移完成：`cuoti-web` 的唯一后端是 Java / Spring Boot 3 + MongoDB（`backend-java/`），唯一前端是 Vue 3 + TypeScript（`web/`，构建产物 `public/app/`，访问 `/app/`）。本文记录切流结果；旧的阶段 A/B 混合路由步骤已不再适用。

## 结果

- 旧版 Node 后端（`server.js`、`lib/`、旧启动脚本、`tests/backend`、Node Docker 配置）与旧版 `public/` 页面（`index.html`、`app.js`、登录/注册/找回密码 HTML、`core/`）已删除；`public/` 只保留 `app/` 构建产物、`icons/` 与供 PDF 内联的 `styles.css`。
- 所有 `/api/*` 接口与页面都由 Java 提供；原来的 `Caddyfile.hybrid` 混合路由示例已删除，`Caddyfile` 直接反代 Java 服务（`cuoti:8787`）。
- `Dockerfile` 改为 Maven 构建 Java + JRE 21 + Chromium 的多阶段镜像；`docker-compose.yml` 的 `cuoti` 服务运行该镜像（`CUOTI_WEB_PORT=8787`），`mongo`、`caddy` 服务保持不变（`Caddyfile` 指向 `cuoti:8787`）。
- 数据库、集合、GridFS 与会话 cookie（`cuoti_session`）与旧 Node 版本保持兼容；真实数据未做任何迁移（继续使用同一 MongoDB 集合与 `CUOTI_HOME` 下的配置文件）。
- 旧版 `/login`、`/register`、`/reset-password` 地址由 Java 302 到 `/app/#/login` 等 Vue 路由；`/` 重定向到 `/app/#/overview`。

## 验证

- Java：`mvn test`（临时库 + 临时 home，63 项）与 `mvn -DskipTests package`。
- 前端：`npm run typecheck`、`npm run test:web`（Vitest 34 项）、`npm run build:web`。
- 浏览器：用临时库与临时 home 启动隔离 Java 实例，Playwright 遍历教师端 18 个页面与管理端页面全部渲染、控制台 0 错误，并实测新增学生、题卡详情、组卷预览/保存、导出 ZIP 下载、导入预览/确认（重名改名提示）、报告未配置 AI 中文提示、导出/导入历史；E2E（`npm run test:e2e`）的 webServer 启动 Java jar（需先 `mvn -DskipTests package`）。

## 说明

- 旧的阶段 A/B 混合切流、回退到 Node、`CUOTI_JOB_WORKER=0` 双端协同等说明均已过期；生产以 Java 单进程 + 单 worker 运行为准（`CUOTI_JOB_WORKER=0` 仍可用于关闭 Java worker）。
- Java 版只在显式调用 `POST /api/mongo/sync` 时从文件题库同步，不做启动自动导入（不再使用 `CUOTI_MONGO_AUTOSYNC`）。
- 运行时配置与排查见 [README.md](./README.md)、[backend-java/README.md](./backend-java/README.md)、[web/README.md](./web/README.md)；迁移过程记录见 [JAVA-MIGRATION.md](./JAVA-MIGRATION.md)。
