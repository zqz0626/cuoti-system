# 云服务器部署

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
# 注册模式：approval（管理员审批，默认）/ open（注册后直接可用）/ disabled（关闭注册）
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

`CUOTI_USERNAME` / `CUOTI_PASSWORD` 只用于首次启动时创建**初始管理员**。账号创建后会以密码哈希保存到 `/data/.cuoti-system/users.json`；之后修改 `.env` 不会覆盖已有账号密码，管理员应在页面的「账号与个人资料」里修改密码。请同时备份 `/opt/cuoti/data`，里面还保存账号和 AI 设置。

默认注册模式 `approval`：登录页可以注册，但新账号要由管理员在「个人信息」页面的「账号管理」里批准后才能登录。不要在没有审核的情况下把 `CUOTI_REGISTRATION_MODE` 改成 `open`，否则任何人都能注册并访问全部共享数据。

如果要在手机录入时用多模态 AI 分析，再填：

```text
CUOTI_AI_BASE_URL=你的兼容 OpenAI 的地址
CUOTI_AI_API_KEY=你的模型密钥
CUOTI_AI_MODEL=支持图片输入的模型名
```

例如通义千问视觉模型、`gpt-4o`、`gemini-2.0-flash` 等。地址按服务商要求带不带 `/v1` 都可以。

不填这三项时，手机录入仍然可用，只是“分析题目”走本地关键词规则，分类可以手动改；只上传图片不填文字时必须配置多模态模型。

也可以部署后在「AI 设置」里直接填 API 地址、模型名和密钥。密钥会写进数据目录的 `ai-settings.json`，不会显示在页面里。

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

空库启动且自动同步开启（当前 `docker compose` 默认 `CUOTI_MONGO_AUTOSYNC: "1"`）时，系统会从容器 `/data/错题库` 导入文件模式题卡。这是覆盖式初始化，**不是普通的数据库迁移工具**：已有真实数据时不要用 `/api/mongo/sync` 或 `?force=1`，也不要把错误/不完整的 `错题库` 放进 `/data`。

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

迁移前先备份，迁移后检查 `/api/mongo/status` 的 `ready` 和 `/api/dashboard` 的学生/题卡数量。若希望完全禁止启动时从文件自动导入，可在 `docker-compose.yml` 中把 `CUOTI_MONGO_AUTOSYNC` 改为 `"0"`。DSH Skill 在服务器上也可以读同一个 `mongo.json`，或使用 `MONGODB_URI`；查询走 `python scripts/db.py`，不要逐张扫 Markdown。

如果要把本机现有账号（包括已注册但尚未审批的申请）一起迁移，把本机的 `~/.cuoti-system/users.json` 复制到服务器的：

```text
/opt/cuoti/data/.cuoti-system/users.json
```

并执行 `sudo chown -R 1000:1000 /opt/cuoti/data`。如果没有复制该文件，服务器会用 `.env` 里的初始管理员配置重新创建一个只有管理员的新账号库。

## 4. 启动

```bash
docker compose up -d --build
```

Caddy 会自动申请 HTTPS 证书。

浏览器打开：

```text
https://你的域名
```

会先进入登录页，输入用户名 `CUOTI_USERNAME`（默认 `admin`）和 `CUOTI_PASSWORD`。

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

账号文件 `/opt/cuoti/data/.cuoti-system/users.json` 和 `ai-settings.json` 不在 Mongo 里，也要定期备份；它们丢失后管理员密码和模型配置需要重新设置：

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
node server.js
```

打开 `http://127.0.0.1:8790` 会跳转到登录页。
