# API

手机 WebView、网页或其他客户端都走同一套 HTTP API。

## 登录（云服务器启用密码时）

```http
POST /api/login
content-type: application/json

{"password":"..."}
```

成功后服务器下发 Cookie：

```text
cuoti_session=...
```

后续请求带上这个 Cookie。浏览器会自动带；脚本要保存 Cookie。

退出：

```http
GET /logout
```

## 大纲

```http
GET /api/taxonomy
```

返回年级、专题、知识点、错因、难度。手机录入页用它生成选择框。

## 编辑题卡

```http
PATCH /api/card
content-type: application/json

{
  "path": "题卡 path",
  "topic": "有理数",
  "point": "有理数加法",
  "cause": "概念不清",
  "difficulty": "中",
  "status": "已分析",
  "tags": ["期中"],
  "body": "## 原题 ..."
}
```

只需要传 `path`，其余字段按需更新；直接写 MongoDB。

## 分析草稿

```http
POST /api/analyze
content-type: application/json

{
  "student": "王小明",
  "grade": "七上",
  "question": "计算：-3² + (-2) × 4。",
  "answer": "学生写错的答案",
  "source": "作业",
  "image": "data:image/jpeg;base64,..."
}
```

`image` 可选；只发图片、不发 `question` 也可以，但必须配置支持图片输入的模型。可以额外传 `promptOverride` 使用本次现编或从模板选出的提示词，不会保存到配置；可以传 `standardId` 选择这次使用的分析标准；也可以传 `configId` 选择这次使用的模型配置。

返回：

```json
{
  "ok": true,
  "data": {
    "mode": "local",
    "question": "计算：-3² + (-2) × 4。",
    "topic_id": "A01",
    "topic": "有理数",
    "point": "正数与负数",
    "cause": "计算失误",
    "difficulty": "中",
    "answer": "",
    "analysis": "",
    "steps": [
      {"title": "第 1 步", "detail": "先算乘方，再算乘法。"}
    ]
  }
}
```

- 未配置 AI：`mode` 为 `local`，用本地关键词规则；
- 配置了 `CUOTI_AI_*`：`mode` 为 `ai`。

## 保存错题卡

```http
POST /api/cards
content-type: application/json

{
  "student": "王小明",
  "grade": "七上",
  "question": "计算：-3² + (-2) × 4。",
  "myAnswer": "-9-8=-1",
  "correctAnswer": "-17",
  "topic_id": "A01",
  "topic": "有理数",
  "point": "有理数混合运算",
  "cause": "计算失误",
  "difficulty": "中",
  "source": "手动录入",
  "analysis": "先算乘方，再算乘法。",
  "tags": ["期中", "易错"],
  "notes": "课堂订正情况",
  "image": "data:image/png;base64,...",
  "status": "已分析"
}
```

除 `student` 和 `question` 外都可以省略：

- 不传 `topic` 记为「未分类」；
- 不传 `point`、`cause` 留空/「待分析」；
- 不传 `status` 默认「待分析」；
- `tags` 会写入 frontmatter，`notes` 写入「补充备注」；
- `image` 可选，最大 8MB；题图会直接存入 Mongo；
- `answerImage` 可选，学生错误答案/草稿照片，也会存入 Mongo 的题卡图片里；
- `question` 和 `image` 至少给一个：只有题图也可以直接录入，不需要先调用分析模型。
- 只上传 `answerImage` 不能单独保存，还需要原题或题图。

返回：

```json
{
  "ok": true,
  "data": {
    "path": "王小明/2026-12-13/有理数_2026-12-13_01.md",
    "image": "",
    "date": "2026-12-13"
  }
}
```

## 存储状态 / MongoDB 同步

```http
GET  /api/mongo/status
POST /api/mongo/sync
```

`MONGODB_URI` 未配置时，状态为文件模式；配置后，题卡、学生、题图、学生文档和组卷记录都在 MongoDB。Mongo 已有题卡时，`/api/mongo/sync` 默认拒绝文件覆盖；确需重建必须加 `?force=1`。

## 新增学生

```http
POST /api/students
content-type: application/json

{
  "name": "王小明",
  "grade": "七上",
  "className": "2 班",
  "group": "A 组"
}
```

`name` 和 `grade` 必填；`className`、`group` 可选。直接写入 Mongo，不改历史错题的年级。

修改学生当前年级（不改历史错题的年级）：

```http
PATCH /api/student
content-type: application/json

{
  "name": "王小明",
  "grade": "八上"
}
```

## AI 设置（模型连接与提示词）

```http
GET /api/settings/ai
```

返回当前配置地址、模型名、是否已启用、密钥是否存在、已保存的模型配置列表和 `activeConfigId`，但**不会返回密钥本身**：

```json
{
  "ok": true,
  "data": {
    "baseUrl": "https://api.openai.com/v1",
    "model": "gpt-4o",
    "enabled": true,
    "source": "file",
    "hasKey": true,
    "activeConfigId": "cfg_abc",
    "configs": [
      {
        "id": "cfg_abc",
        "name": "上课用",
        "baseUrl": "https://api.openai.com/v1",
        "model": "gpt-4o",
        "hasKey": true,
        "source": "file",
        "editable": true,
        "active": true
      }
    ]
  }
}
```

保存一套模型配置（`id` 省略表示新建；保存后设为当前）：

```http
POST /api/settings/ai
content-type: application/json

{
  "id": "cfg_abc",
  "name": "上课用",
  "baseUrl": "https://api.openai.com/v1",
  "model": "gpt-4o",
  "apiKey": "sk-..."
}
```

- `apiKey` 留空表示保留该配置的原密钥；
- 保存到服务端数据目录的 `ai-settings.json`，权限尽量为 `0600`；
- 环境变量 `CUOTI_AI_*` 仍然可以作为默认配置。

设为当前使用：

```http
POST /api/settings/ai/activate
{"id":"cfg_abc"}
```

删除一套配置：

```http
POST /api/settings/ai/delete
{"id":"cfg_abc"}
```

测试连接（可选 `configId`，不传则测试当前配置）：

```http
POST /api/settings/ai/test
content-type: application/json

{"configId":"cfg_abc"}
```

清除页面保存的连接配置：

```json
{"clear": true}
```

只清除页面保存的全部模型配置，提示词配置会保留。如果服务器还设置了 `CUOTI_AI_*` 环境变量，清除页面配置后环境变量仍会生效。

`GET /api/settings/ai` 还会返回 `prompts`：包含四套内置分析标准（录入分析、错题分析、学生画像、生成报告）、`scenarioDefaults`（每个场景的默认标准）、四种场景的默认提示词、`defaultPrompt` 以及每个场景已保存的 `templates`。每个标准带 `scenario` 字段，表示它属于哪个场景；旧自定义标准如果没有 `scenario`，会作为 `all` 共享。密钥仍然不会返回。

保存四种场景的默认提示词：

```http
POST /api/settings/ai/prompts
content-type: application/json

{
  "scenarios": {
    "intake": {"prompt": "..."},
    "single_question": {"prompt": "..."},
    "student_profile": {"prompt": "..."},
    "report": {"prompt": "..."}
  }
}
```

恢复全部默认提示词（也会删除已保存的分析标准和模板）：

```json
{"reset": true}
```

场景提示词支持占位符：`{{standard}}`、`{{student}}`、`{{grade}}`、`{{question}}`、`{{answer}}`、`{{correctAnswer}}`、`{{note}}`、`{{point}}`、`{{cause}}`、`{{source}}`、`{{count}}`、`{{start}}`、`{{end}}`、`{{topics}}`、`{{data}}`、`{{images}}`。`{{standard}}` 会被替换成选中的分析标准（类似提示词里的技能块）；如果模板没有这个占位符，分析标准会自动加在提示词最前面。

保存一套分析标准（`id` 省略表示在当前场景新建自定义标准；内置标准的 `id` 为 `std_intake`、`std_question`、`std_profile`、`std_report`）：

```http
POST /api/settings/ai/standards
content-type: application/json

{
  "id": "std_question",
  "scenario": "single_question",
  "name": "严格标准",
  "value": "分类标准、证据要求、年级限制……"
}
```

恢复某个内置标准为默认内容：

```json
{"id":"std_question","reset":true,"value":"..."}
```

给某个场景设置默认分析标准：

```http
POST /api/settings/ai/scenario-default
{"scenario":"report","standardId":"std_xxx"}
```

删除分析标准（内置标准也可以删除；删除内置标准会用 `deletedDefaults` 记住，之后可用恢复默认找回）：

```json
{"id":"std_xxx","delete":true}
```

恢复四套内置默认标准（自定义标准保留）：

```http
POST /api/settings/ai/standards/restore-defaults
```

保存一个模板（供 AI 弹窗选择；场景只能是四种内置场景之一；带 `id` 表示修改已有模板）：

```http
POST /api/settings/ai/templates
content-type: application/json

{
  "scenario": "report",
  "name": "期中讲评模板",
  "id": "tpl_xxx",
  "prompt": "场景：生成学习报告。..."
}
```

删除模板：

```json
{"scenario":"report","id":"tpl_xxx","delete":true}
```

删除当前场景的默认提示词大纲：

```http
POST /api/settings/ai/outlines/default/delete
{"scenario":"report"}
```

恢复当前场景的默认提示词大纲（自定义大纲保留）：

```http
POST /api/settings/ai/outlines/default/restore
{"scenario":"report"}
```

## 分析模型（多模态）

```http
GET /api/analysis/scenarios
POST /api/analysis
```

`POST /api/analysis` 支持四种场景：`intake`（录入分析）、`single_question`（错题分析）、`student_profile`（学生画像）、`report`（生成报告）。请求可以带 `promptOverride` 使用本次现编或从模板选出的提示词，不会覆盖已保存配置；可以带 `standardId` 选择这次使用的分析标准；也可以带 `configId` 选择这次使用的模型配置。

分析标准与场景提示词会组合成同一条用户消息，`system` 只保留固定的输出约束：

```text
messages[0] = { role: "system", content: 固定的输出约束 }
messages[1] = { role: "user", content: 提示词模板（{{standard}} 替换为选中的分析标准）+ 图片 image_url 块 }
```

图片用角色区分：

```json
{"role":"question","url":"data:image/png;base64,..."}
```

角色：`question`、`student_answer`、`correct_answer`、`score_sheet`、`chart`、`page`。一次最多 8 张。提示词和场景细节见 [cuoti-system/ANALYSIS-PROMPTS.md](../cuoti-system/ANALYSIS-PROMPTS.md)。

## 周报 / 画像 / 文档

```http
GET /api/reports/weekly?student=王小明&week=2026-12-14
GET /api/reports/profile?student=王小明
GET /api/documents?student=王小明&type=学生画像
GET /api/documents?student=王小明&content=1
```

周报和画像直接从 Mongo 计算，不依赖 `report.py` 或文件索引。`documents` 包含学生档案、画像、学情数据和静态说明副本。

## 其他已有接口

```text
GET  /api/dashboard
GET  /api/card?path=...
POST /api/card/review            # body: { "path": "学生/日期/题卡.md", "delta": 1 | -1 }，增减复习次数（不低于 0）
GET  /api/papers
POST /api/paper
POST /api/paper/result
POST /api/export/pdf
```

## 配置 AI

在服务器 `.env` 里放一个支持图片输入的 OpenAI 兼容模型：

```text
CUOTI_AI_BASE_URL=你的服务地址
CUOTI_AI_API_KEY=...
CUOTI_AI_MODEL=gpt-4o
```

接口按 OpenAI 兼容格式调用 `${CUOTI_AI_BASE_URL}/chat/completions`。如果地址带 `/v1`，也可以正常工作。

服务端会把图片作为 `image_url` 内容块和文字一起发送，所以必须是多模态模型；纯文本模型只能处理已经填好文字的题目。

图片会发送给你配置的模型服务商，不要用不可信的第三方地址处理学生题目。
