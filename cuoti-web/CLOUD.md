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
CUOTI_PASSWORD=一个长密码
CUOTI_SESSION_SECRET=随机字符串
```

生成随机密钥：

```bash
openssl rand -hex 32
```

如果要在手机录入时用多模态 AI 分析，再填：

```text
CUOTI_AI_BASE_URL=你的兼容 OpenAI 的地址
CUOTI_AI_API_KEY=你的模型密钥
CUOTI_AI_MODEL=支持图片输入的模型名
```

例如通义千问视觉模型、`gpt-4o`、`gemini-2.0-flash` 等。地址按服务商要求带不带 `/v1` 都可以。

不填这三项时，手机录入仍然可用，只是“分析题目”走本地关键词规则，分类可以手动改；只上传图片不填文字时必须配置多模态模型。

也可以部署后在手机「录入 → 模型设置」里直接填 API 地址、模型名和密钥。密钥会写进数据目录的 `ai-settings.json`，不会显示在页面里。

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

DSH Skill 在服务器上也可以读同一个 `mongo.json`，或设置 `MONGODB_URI`；查询走 `python scripts/db.py`，不要逐张扫 Markdown。

空库首次启动会把旧 Markdown 题卡导入 MongoDB 一次；之后学生、题卡、题图、学生文档、组卷记录和复习次数都直接写 Mongo，不再生成数据 Markdown。旧 Markdown 仅作为迁移归档。

手动强制同步：

```bash
curl -X POST https://你的域名/api/mongo/sync
```

## 4. 启动

```bash
docker compose up -d --build
```

Caddy 会自动申请 HTTPS 证书。

浏览器打开：

```text
https://你的域名
```

会先进入登录页，输入 `CUOTI_PASSWORD`。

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

需要备份的是：

```text
/opt/cuoti/data
```

里面包含错题卡、组卷记录和结果。

MongoDB 的数据卷也要备份：

```bash
docker compose exec mongo mongodump --archive=/data/db/cuoti.archive --gzip
```

Markdown 目录仍然是可读的完整备份；MongoDB 是查询/存储层。

## 本机验证登录

PDF 由容器里的 Chromium 生成，不依赖 Windows Edge。

在本地可以不启 Docker，直接验证密码保护：

```powershell
$env:CUOTI_PASSWORD="testpass"
$env:CUOTI_SESSION_SECRET="test-secret"
$env:CUOTI_WEB_PORT="8790"
node server.js
```

打开 `http://127.0.0.1:8790` 会跳转到登录页。
