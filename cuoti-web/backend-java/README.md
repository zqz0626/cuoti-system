# cuoti-web 后端（Java / Spring Boot）

这是 cuoti-web 后端的 **Java 迁移工程**。前端仍是 `web/` 下的 Vue 3 + TypeScript（构建到 `../public/app/`）；旧的 Node 后端（`../server.js` + `../lib/`）在迁移期间保留，可随时回退。完整迁移路线、兼容契约与未完成清单见 [../JAVA-MIGRATION.md](../JAVA-MIGRATION.md)。

## 在 IDEA 中打开

1. `File → Open` 选择本目录的 `pom.xml`，以 **Maven 项目**打开。
2. Project SDK 选 **JDK 17+**（本机用 Temurin 21 验证），Language level 17。
3. 运行 `com.cuoti.web.CuotiApplication`，Working directory 保持 `cuoti-web/backend-java`（`public/` 默认从 `../public` 读取）。
4. 运行测试：在 `src/test/java` 右键 Run，或命令行 `mvn test`。测试使用临时 MongoDB 库与临时 `CUOTI_HOME`；MongoDB 不可达时集成测试会自动跳过。

## 命令行

```powershell
mvn test                 # 兼容性/提示词单测 + 真实 Mongo 集成测试（15 项）
mvn spring-boot:run      # 启动，默认 http://127.0.0.1:8080
mvn -DskipTests package  # 产出 target/cuoti-web-server-0.1.0-SNAPSHOT.jar
java -jar target/cuoti-web-server-0.1.0-SNAPSHOT.jar
```

## 配置（与 Node 后端共用同一份配置口径）

| 变量 / 文件 | 说明 |
|---|---|
| `CUOTI_HOME`（默认 `~/.cuoti-system`） | 读取 `config.json`（`root`）与 `mongo.json`（`uri`、`db`）；后续 AI 设置也放在这里 |
| `MONGODB_URI` / `MONGODB_DB` | 覆盖 `mongo.json` 的连接串与库名 |
| `CUOTI_WEB_PORT` | 服务端口，默认 `8080`（Node 默认 8787；并行联调请用不同端口） |
| `CUOTI_WEB_HOST` | 目前 Spring 默认绑定所有地址；生产请通过反代/防火墙限制 |
| `CUOTI_SESSION_SECRET` | 会话 HMAC 密钥。**与 Node 使用相同值时两端可共用登录 cookie**；不设置则每次启动随机 |
| `CUOTI_PASSWORD` / `CUOTI_USERNAME` | 空库且提供密码时初始化超级管理员（与 Node `initAccounts` 行为一致） |
| `CUOTI_REGISTRATION_MODE` | `approval`（默认）/`open`/`disabled`，当前只反映在 `/api/auth/config` |
| `CUOTI_SECURE_COOKIE=1` | 会话 cookie 加 `Secure`（HTTPS 部署） |
| `CUOTI_PUBLIC_DIR` | 静态资源目录，默认 `../public` |
| `CUOTI_SMTP_HOST` | 只用于 `emailConfigured` 展示；邮件功能尚未迁移 |
| `CUOTI_AI_SETTINGS_FILE` | 每账号 AI 设置的基础路径，默认 `CUOTI_HOME/ai-settings.json`（实际写入同目录下 `ai-settings-accounts/<ownerId>.json`） |
| `CUOTI_AI_BASE_URL` / `CUOTI_AI_API_KEY` / `CUOTI_AI_MODEL` | 环境变量模型配置（只对当前超级管理员；无账号时为 `local` 可见，与 Node 类似） |

## 当前已实现（Phase J1）

- `GET /api/health`、`GET /healthz`
- `GET /api/auth/config`、`POST /api/login`、`GET /api/account`、`GET/POST /api/logout`、`GET /logout`
- `GET /api/mongo/status`、`GET /api/dashboard`
- `GET/POST /api/settings/ai`、`/api/settings/ai/activate`、`/api/settings/ai/delete`、`/api/settings/ai/standards`、`/api/settings/ai/standards/restore-defaults`、`/api/settings/ai/scenario-default`、`/api/settings/ai/templates`、`/api/settings/ai/prompts`、`/api/settings/ai/test`、`/api/settings/ai/outlines/default/{delete,restore}`（与 Node 同一份 AI 设置 JSON 文件，API Key 不回显）
- 静态页面：`/`、`/login`、`/register`、`/reset-password`、`/app/`（Vue 新版）
- Node 兼容：`scrypt` 密码哈希、`cuoti_session` HMAC cookie、`accountId`/`emailKey` 登录标识、`ownerId` 工作区隔离、空库管理员初始化

尚未迁移：后台任务（`/api/jobs` 与 PDF/导出）、AI 分析、学生/题卡/组卷/报告/导出导入 CRUD、账号完整功能与验证码邮件等（详见 `../JAVA-MIGRATION.md` 第 4 节）。默认提示词/标准/大纲来自 `src/main/resources/analysis-prompts-defaults.json`，Node 侧改默认值后在 `cuoti-web/` 运行 `npm run java:sync-prompts` 重新生成。

## 代码结构

```text
src/main/java/com/cuoti/web/
├─ CuotiApplication.java
├─ config/      CuotiSettings, CuotiConfig, MongoService, WebConfig
├─ security/    SessionTokens(Node 兼容 HMAC/scrypt), SessionService, AuthFilter, LoginRateLimiter
├─ service/     UserService, DashboardService, AccountBootstrap, AiConfigService, PromptSettingsService, PromptDefaults
└─ web/         ApiResponse, ApiException, GlobalExceptionHandler, 控制器（含 AiSettingsController）
src/main/resources/application.yml
src/main/resources/analysis-prompts-defaults.json   Node 默认提示词导出（npm run java:sync-prompts）
src/test/java/com/cuoti/web/
├─ CompatibilityTest.java      Node 黄金向量（密码哈希、会话签名）
├─ PromptSettingsTest.java     默认提示词/标准解析（不依赖 Spring）
├─ JavaApiIntegrationTest.java 临时 Mongo 集成测试（健康、鉴权、登录、看板、静态页、Node cookie 互认）
└─ AiSettingsIntegrationTest.java AI 设置读写、密钥不回显、默认只读、测试连接 stub 上游
```

## 注意

- 当前 Java 版仅适合并行试用（例如 8080 端口）与验证 `/app/` 的只读页面；**不要直接替换生产 Node**，直到 J2+ 的功能对齐与字段级对比完成。
- 两个后端不要同时执行写任务/后台任务；切换前备份 MongoDB 与 `CUOTI_HOME`。
- 本机验证时若 Java 报 `AccessDeniedException: ...\Temp\tomcat...`，给 JVM 传 `-Djava.io.tmpdir=<可写目录>` 并把 `TEMP/TMP` 指向该目录（普通开发机通常无此问题）。
