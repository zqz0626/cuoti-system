# 云服务器部署

> **迁移完成状态（2026-12-30）**：Node 后端（`server.js`、`lib/`、`tests/backend`、旧启动脚本、Node Docker 配置）与旧版 `public/` 页面（`index.html`、`app.js`、登录注册页、`core/`）已删除。当前唯一后端为 Java（`backend-java/`，Spring Boot 3 + MongoDB），唯一前端为 Vue 3 + TypeScript（`web/`，构建到 `public/app/`，访问 `/app/`）；`Dockerfile`、`docker-compose.yml`、`Caddyfile` 均指向 Java 服务，`Caddyfile.hybrid`/`start-cuoti.*`/`npm run seed:dev` 等已不存在。下文如出现 Node 后端、旧版 `/` 页面、混合切流、`public/core` 等描述，均为迁移前的历史说明，不再适用；运行方式以 `README.md` / `backend-java/README.md` / `web/README.md` 为准。

这个版本带登录鉴权、HTTPS 反向代理和服务器端 Chromium PDF 导出，不再使用电脑上的 Edge。

## 需要什么

- 一台 Linux 云服务器，建议 1 核 1G 以上（Chromium 比较吃内存，1G 起步）；
- 一个域名，DNS A 记录指向服务器公网 IP；
- 服务器已安装 Docker 和 Docker Compose。

## 1. 上传文件和错题库

把 `cuoti-web` 放到服务器，例如：

```text
/opt/cuoti
```

在服务器上准备数据目录：

```bash
mkdir -p /opt/cuoti/data/.cuoti-system
mkdir -p /opt/cuoti/data/错题库
```

把电脑上的错题库上传到：

```text
/opt/cuoti/data/错题库
```

把电脑上的：

```text
C:\Users\<用户名>\.cuoti-system\config.json
```

上传到：

```text
/opt/cuoti/data/.cuoti-system/config.json
```

然后修改配置里的 `root`：

```json
"root": "/data/错题库"
```

容器里的 `/data` 对应宿主机的 `/opt/cuoti/data`。

如果上传文件后容器里的 Node 用户没有写权限，执行一次：

```bash
sudo chown -R 1000:1000 /opt/cuoti/data
```

## 2. 配置环境变量

```bash
cd /opt/cuoti
cp .env.example .env
```

编辑 `.env`：

```text
DOMAIN=你的域名
CUOTI_USERNAME=admin
CUOTI_PASSWORD=一个长密码
CUOTI_SESSION_SECRET=随机字符串
# 注册模式：approval（超级管理员审批，默认）/ open（注册后直接可用）/ disabled（关闭注册）
CUOTI_REGISTRATION_MODE=approval
```

建议把 `.env` 权限收紧，只有部署用户能读：

```bash
chmod 600 .env
```

生成随机密钥：

```bash
openssl rand -hex 32
```

`CUOTI_USERNAME` / `CUOTI_PASSWORD` 只用于首次启动时创建**唯一的超级管理员**；新建环境的初始管理员获得账号 ID 1，之后登录请使用账号 ID（或已验证邮箱），不再使用 `CUOTI_USERNAME`。已有系统若没有超级管理员，启动时会自动把最早的活跃管理员升级为超级管理员，并移除普通管理员角色。账号、数字账号 ID、个人资料、已验证的邮箱、验证码记录和操作审计保存在 MongoDB 的 `users`、`account_counters`、`account_verifications`、`account_audit` 集合中；旧版的 `/data/.cuoti-system/users.json` 只会在 `users` 为空时自动导入一次。已有账号升级时会自动按顺序补发账号 ID，既有学生/题库/组卷/报告数据会归入超级管理员的工作区。之后修改 `.env` 不会覆盖已有账号密码，超级管理员应在页面的「账号与个人资料」里修改密码。

每个账号的数据工作区用 `students`、`cards`、`papers`、`documents` 中的 `ownerId` 隔离；不同账号看不到彼此的数据，超级管理员也无法通过普通业务接口读取其他账号的内容。左侧「账号管理」只对超级管理员开放；左侧「数据导出」对每个账号开放，可选择学生/错题生成结构化 ZIP，组卷和报告只导出只读 PDF；导入后组卷/报告 PDF 存放在 `imported_files`。注销账号前，原账号工作区数据会先归档到 `data_audits` / `data_audit_records`，再删除原数据，超级管理员可在左侧「数据审计」只读查看归档与导出/导入/归档操作记录。备份 MongoDB 时请同时备份这些集合。

默认注册模式 `approval`：登录页可以注册，但新账号要由超级管理员在左侧「账号管理」的待审批行里点「通过」后才能登录。注册必须验证邮箱，所以未配置 SMTP 时注册入口不可用；手机号不参与注册、登录或找回密码验证。`open` 模式不需要审核，请按实际使用场景谨慎选择。

### 验证码发送（邮箱）

注册邮箱验证、更换邮箱、验证码登录和找回密码都会通过 SMTP 发送真实 6 位验证码。**必须配置邮件（SMTP）**；手机号不参与任何验证，不需要配置短信服务。未配置时接口会明确返回“发送服务未配置”，不会假装发送成功。把下面的变量填进 `.env`，再执行 `docker compose up -d --build`（Compose 已通过 `env_file` 把这些变量传入容器）。

邮件使用 SMTP，QQ 邮箱、163、Gmail、企业邮箱均可。QQ/163 通常要填“SMTP 授权码”而不是登录密码：

```dotenv
CUOTI_SMTP_HOST=smtp.qq.com
CUOTI_SMTP_PORT=465
CUOTI_SMTP_SECURE=1
CUOTI_SMTP_USER=你的邮箱@qq.com
CUOTI_SMTP_PASS=你的SMTP授权码
CUOTI_SMTP_FROM=错题系统 <你的邮箱@qq.com>
```

用 587 端口 STARTTLS 时改为 `CUOTI_SMTP_PORT=587`、`CUOTI_SMTP_SECURE=0`、`CUOTI_SMTP_STARTTLS=1`。`.env` 中的密码/授权码不要提交到 Git，保持 `chmod 600 .env`。

`CUOTI_SESSION_SECRET` 同时用于验证码哈希，必须保持随机且不要频繁更换；更换后旧登录和尚未使用的验证码会失效。

如果要在手机录入时用多模态 AI 分析，再填：

```text
CUOTI_AI_BASE_URL=你的兼容 OpenAI 的地址
CUOTI_AI_API_KEY=你的模型密钥
CUOTI_AI_MODEL=支持图片输入的模型名
```

例如通义千问视觉模型、`gpt-4o`、`gemini-2.0-flash` 等。地址按服务商要求带不带 `/v1` 都可以。

不填这三项时，手机录入仍然可用，只是“分析题目”走本地关键词规则，分类可以手动改；只上传图片不填文字时必须配置多模态模型。

也可以部署后在「AI 设置」里直接填 API 地址、模型名和密钥。密钥会写进当前账号专属的数据文件 `ai-settings-accounts/<账号>.json`，不会显示在页面里；每个账号的 AI 设置互相隔离，不随数据导出或审计归档。部署前已有的全局 `ai-settings.json` 启动时会归到超级管理员账号。

图片会发给你配置的模型服务商，请用可信的 API 地址。

## 3. MongoDB

Docker Compose 默认会启动一个 `mongo` 容器：

```text
mongodb://mongo:27017/cuoti
```

数据保存在 `mongo_data` 卷里。

如果使用 MongoDB Atlas，在 `.env` 里填：

```text
MONGODB_URI=mongodb+srv://用户:密码@集群/cuoti
MONGODB_DB=cuoti
```

数据库可以放在内置 `mongo` 容器，也可以换成云 MongoDB/自建 MongoDB：只要让 `MONGODB_URI`（以及 `MONGODB_DB`）指向它，并允许 `cuoti` 容器访问。**不要把 MongoDB 的 27017 端口直接暴露到公网**；使用 Atlas 时配置数据库用户、IP 白名单和 TLS。

Java 版不做启动时自动从文件题库导入（不再使用 `CUOTI_MONGO_AUTOSYNC`）；需要从文件题库覆盖重建时，由超级管理员显式调用 `POST /api/mongo/sync?force=1`，这是破坏性操作，务必先备份、不要在已有真实数据上随意 force。

从本机现有 Mongo 迁移到服务器时，推荐用 `mongodump` / `mongorestore`：

```bash
# 在本机导出当前库（按本机实际 URI/库名调整）
mongodump --uri="mongodb://127.0.0.1:27017/cuoti" --archive=cuoti.archive --gzip
# 把 cuoti.archive 上传到服务器的 /opt/cuoti

# 在服务器导入内置 mongo 容器（容器名以 docker compose ps 为准）
docker compose exec -T mongo mongorestore --archive --gzip < cuoti.archive

# 然后启动/重启应用
docker compose up -d
```

迁移前先备份，迁移后检查 `/api/mongo/status` 的 `ready` 和 `/api/dashboard` 的学生/题卡数量。Java 版没有启动自动导入；真实数据请只使用 `mongodump`/`mongorestore` 迁移。DSH Skill 在服务器上也可以读同一个 `mongo.json`，或使用 `MONGODB_URI`；查询走 `python scripts/db.py`，不要逐张扫 Markdown。

账号数据已经在 MongoDB 里，上面的 `mongodump` / `mongorestore` 会一并迁移 `users`、`account_verifications`、`account_audit` 集合，不需要再单独复制账号文件。

只有从旧版“文件账号”升级、且目标库的 `users` 集合为空时，才需要把旧版本机的 `~/.cuoti-system/users.json` 放到服务器的：

```text
/opt/cuoti/data/.cuoti-system/users.json
```

新版启动时会把该旧文件导入 MongoDB 一次，成功后改名为 `users.json.migrated` 留档；如果 `users` 已有数据则不会导入，也不会覆盖现有账号。复制后执行 `sudo chown -R 1000:1000 /opt/cuoti/data`。如果既没有旧账号文件也没有导入数据，服务器会用 `.env` 的初始管理员配置创建一个只有超级管理员的新账号库。

## 4. 启动

```bash
docker compose up -d --build
```

Caddy 会自动申请 HTTPS 证书。

浏览器打开：

```text
https://你的域名
```

会先进入登录页，输入账号 ID（新装环境为 `1`）和 `CUOTI_PASSWORD`。`CUOTI_USERNAME` 只作为内部用户名保存，不再用于登录。

## 5. 防火墙

云厂商安全组和服务器防火墙都要放行：

- 80/tcp
- 443/tcp

不要把 8787 直接暴露到公网。

## 6. 更新

```bash
cd /opt/cuoti
git pull
docker compose up -d --build
```

## 7. 备份

业务数据都在 MongoDB，主备份是 Mongo 数据卷：

```bash
docker compose exec -T mongo mongodump --archive --gzip > cuoti-mongo-$(date +%F).archive.gz
```

`/opt/cuoti/data` 现在只需保留配置和迁移归档；确认数据都在 Mongo 后，可以不再依赖 Markdown。

MongoDB 备份已经包含账号、个人资料、验证码和审计数据。仍在 `/opt/cuoti/data/.cuoti-system` 里的 `config.json`、`ai-settings-accounts/`（以及可能残留的旧 `users.json`）不在 Mongo 里，模型配置（按账号分开）和本机路径需要单独备份：

```bash
tar -czf cuoti-config-$(date +%F).tar.gz -C /opt/cuoti/data .cuoti-system
```

## 本机验证登录

PDF 由容器里的 Chromium 生成，不依赖 Windows Edge。

在本地可以不启 Docker，直接验证密码保护：

```powershell
$env:CUOTI_PASSWORD="testpass"
$env:CUOTI_USERNAME="admin"
$env:CUOTI_SESSION_SECRET="test-secret"
$env:CUOTI_WEB_PORT="8790"
.\start-java.ps1
```

打开 `http://127.0.0.1:8790/app/`（或访问 `/` 跳转）会进入登录页。账号存储依赖 MongoDB，运行前要先启动 MongoDB；如果数据库里已有超级管理员，上面的 `CUOTI_PASSWORD` 不会覆盖已有账号密码（它是初始超级管理员种子）。
