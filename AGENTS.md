# 工作区入口

> **当前主工作副本（2026-12-31 起）**：`G:\work`（本仓库的 Git clone，分支 `feature/vue3-ts`）。之后 `cuoti-web` 的开发在 G 盘进行，C 盘原目录只保留作参考/回退。**后端默认只开发 Java 版**（`G:\work\cuoti-web\backend-java`）；**前端默认用 Vue 3 + TypeScript**（`G:\work\cuoti-web\web`）。Node 后端（`server.js` + `lib/`）冻结为未迁移功能实现与回退参考，不再新增功能。本机一键启动：在 `G:\work\cuoti-web` 运行 `.\start-java.ps1`，访问 `http://127.0.0.1:8080/app/`。

这里包含多个独立项目。当前网页应用是 **`cuoti-web`（错题系统）**。

- 如果要改错题系统的前端、后端、AI 设置或提示词，**先读 [cuoti-web/AGENTS.md](cuoti-web/AGENTS.md)**；它包含启动方式、前后端架构、数据存储、验证清单和不可回退的交互约定。
- 其他目录（如 `cuoti-dashboard`、`cuoti-system`、`cuoti-android`）是独立项目；除非用户明确点名，否则不要修改。
- 不要在文档、日志或提交里写入用户 API Key、`.env` 或真实学生数据。
