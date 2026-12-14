# 错题系统接口文档

供 AI/后端直接操作错题系统。默认地址：

```text
http://127.0.0.1:8788
```

云端如果启用了密码，先登录并保存 Cookie：

```http
POST /api/login
content-type: application/json

{"password":"..."}
```

后续请求带 `cuoti_session` Cookie。

## 数据模型

```text
students
  name, grade, class_name, group

cards
  relPath, student, grade, date, topicId, topic, point, cause,
  difficulty, status, reviewCount, tags, body, images[{name,path}]

papers
  path, student, date, title, answerMode, items[], results[]

documents
  type, student, path, content/data
```

## 录入相关

```http
GET  /api/taxonomy
```

返回专题、知识点、固定错因、难度。

```http
POST /api/analyze
content-type: application/json

{
  "student": "王小明",
  "grade": "七上",
  "question": "原题",
  "image": "data:image/png;base64,..."
}
```

返回 `question/topic_id/topic/point/cause/difficulty/answer/analysis/steps`。图片需要配置多模态模型。

新增学生：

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

新增题卡：

```http
POST /api/cards
content-type: application/json

{
  "student": "王小明",
  "grade": "七上",
  "question": "原题",
  "myAnswer": "学生答案",
  "correctAnswer": "正确答案",
  "topic_id": "A01",
  "topic": "有理数",
  "point": "有理数混合运算",
  "cause": "计算失误",
  "difficulty": "中",
  "analysis": "解题思路",
  "tags": ["期中"],
  "notes": "备注",
  "status": "已分析"
}
```

除 `student` 和 `question` 外都可省略；不传专题记为「未分类」。

## 查询

```http
GET /api/dashboard
GET /api/card?path=...
GET /api/papers
GET /api/documents?student=王小明&content=1
```

## 组卷

```http
POST /api/paper
POST /api/paper/result
POST /api/export/pdf
```

## 统计/画像

```http
GET /api/reports/weekly?student=王小明&week=2026-12-14
GET /api/reports/profile?student=王小明
```

分析类结果交给 `cuoti-analysis` Skill 写判断。

## Mongo 直连查询

AI 也可以用：

```bash
python scripts/db.py status --json
python scripts/db.py students --json
python scripts/db.py cards --student "王小明" --json
python scripts/db.py search --query "全等" --json
python scripts/db.py documents --student "王小明" --json
python scripts/db.py papers --json
```
