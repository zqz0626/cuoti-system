---
name: cuoti-system
description: 初中数学错题系统（一个 Skill，两种模式）：A 系统操作/接口，负责建库、Mongo/接口录入、学生、检索、组卷和数据库；B 分析模式，负责单题解析、错因、学生画像和学情周报。触发词：错题、错题本、错题录入、建库、组卷、接口、数据库、MongoDB、错题分析、学生画像、学情、周报、初中数学、教培。
---

# 初中数学错题系统

这是一个 Skill 的**两种模式**，不是两个独立 Skill。先判断老师是要操作系统，还是要分析数据。

## 两种模式

### A. 系统操作 / 接口模式

建库、录入、加学生、改年级、查题卡、检索、组卷、接口/Mongo 操作。

- 接口文档：[INTERFACE.md](INTERFACE.md)
- 写入用 `POST /api/cards`、`POST /api/students` 或 `db.py add-card/add-student`；
- 查询用 `db.py` 或后端 API。

### B. 分析模式

单题解析、错因定位、易错点、学生画像、学情周报、讲题复盘。

- 先读 `assets/standards/错因分类.md`、`难度标定.md`、`年级边界.md`；
- 数据从 Mongo/后端只读查询；
- 需要发给大模型时走 `POST /api/analysis`，场景和图片角色见 [ANALYSIS-PROMPTS.md](ANALYSIS-PROMPTS.md)；
- 不负责录入、改卡、建学生；需要写入时切回 A 模式。

老师如果发 `/错题 ...`，那是快捷口令，不是文件路径。不要因为一次请求同时把两个模式都执行。

## 四条铁律

1. **建库、扫盘、命名、校验、索引、周报统计，一律调用 `scripts/` 里的脚本。** 不要自己写 PowerShell/Python 去扫盘、建目录、拼文件名。你只负责和老师对话、选题、选错因、写解析。
2. **讲题严格限制在学生当前年级已学范围内。** 先看 `grade`、`年级边界.md`、`taxonomy.py list --grade`；不用后续年级方法“秒杀”。超纲题标 `拓展`，单独写“超纲提示”。
3. **错因由老师/学生选，固定 10 类，AI 不替选。** 可以给建议，但最后要老师确认；不要发明新错因。
4. **年级锚在学生档案上。** 升学只改“当前年级”，旧错题卡保留原年级；不要按新年级重判旧卡。新卡默认用当前年级。

## MongoDB 查询优先

如果环境里配置了 `MONGODB_URI` 或 `~/.cuoti-system/mongo.json`，**查学生、错题、单题、看板时先用 `scripts/db.py` 查 MongoDB，不要逐张打开 Markdown，也不要在 `_系统/索引/` 里自己拼检索逻辑。**

```bash
python scripts/db.py configure --uri "mongodb://127.0.0.1:27017/cuoti" --db "cuoti" --json
python scripts/db.py add-student --name "王小明" --grade "七上" --json
python scripts/db.py status --json
python scripts/db.py students --json
python scripts/db.py cards --student "王小明" --json
python scripts/db.py search --query "全等" --json
python scripts/db.py card --path "..." --json
python scripts/db.py dashboard --json
python scripts/db.py documents --student "王小明" --json
python scripts/db.py papers --json
```

后端也直接提供：

```text
GET /api/reports/weekly?student=王小明
GET /api/reports/profile?student=王小明
GET /api/documents?student=王小明
```

Mongo 模式下新建题卡，不写 Markdown，先写一个 JSON 再插入：

```bash
python scripts/db.py add-card --json-file card.json --json
```

```json
{
  "student": "王小明",
  "grade": "七上",
  "question": "原题全文",
  "topic": "有理数",
  "topic_id": "A01",
  "point": "有理数混合运算",
  "cause": "计算失误",
  "difficulty": "中",
  "correctAnswer": "-17",
  "myAnswer": "-9",
  "analysis": "先算乘方，再算乘法。",
  "steps": [{"title": "乘方", "detail": "-3²=-9"}],
  "tags": ["期中"],
  "status": "已分析"
}
```

`configure` 会写入 `~/.cuoti-system/mongo.json`，网页服务和 Skill 共用；也可以直接设置环境变量 `MONGODB_URI`。需要先安装 `pymongo`（`pip install -r requirements.txt`）。

- `status` 返回 `ok: false`、`MONGODB_URI 未设置` 或 Mongo 连接失败时，才回退到 `index.py`/Markdown 文件；
- 写操作仍然走现有 `scripts/`（新建、校验、索引都不能绕过）；
- Mongo 模式下学生、题卡、题图、学生档案/画像、学情文档、组卷记录都在库里；新卡用 `db.py add-card`，不要再调 `new_card.py`，也不要创建 Markdown；
- 文件模式才用 `new_card.py`/`verify.py`；
- 如果老师或脚本直接改了 Markdown，先让网页端 `POST /api/mongo/sync`，或重启网页服务。
- 不要把整个 `cards` 集合一次性拉进上下文，先 `cards --student` 或 `search --query` 缩小范围。

> 命令说明：下文 `python scripts/xxx.py` 都指**本 SKILL.md 所在目录**下的 `scripts`。如果 shell 不在技能目录，用绝对路径（技能加载时给出的 base directory）。数据目录用 `setup.py status --json` 的 `root` 字段，不要猜。

## 老师的快捷口令

老师可能发 `/错题 帮助`、`/错题.录入`、`/错题 周报` 之类的口令。把 `/错题` 当作意图前缀，不是文件路径；空格、点、中文逗号都当分隔符。后面带学生名/专题/时间时，优先用这些信息。

| 口令 | 意图 | 去哪里 |
|---|---|---|
| `/错题` / `/错题 帮助` | 显示菜单，问老师要做什么 | 本文件“日常路由” |
| `/错题 建库` | 第一次建库/检查库 | 本文件“首次建库” |
| `/错题 录入` | 录一道错题 | `_系统/技能/02-错题录入.md` |
| `/错题 分析` | 单题解析/错因/讲题 | `assets/workflows/03-单题解析.md`（分析模式） |
| `/错题 查找` | 按专题/错因/时间检索 | `_系统/技能/04-检索与重组.md` |
| `/错题 同类` | 根据错题找同类题/找变式 | `_系统/技能/08-同类题与组卷.md`；**先问老师有没有自有题库/渠道** |
| `/错题 重组` | 出重组卷（错题或同类题） | `_系统/技能/04-检索与重组.md` |
| `/错题 周报` | 本周学情周报 | `assets/workflows/05-周报与学情.md`（分析模式） |
| `/错题 画像` | 学生画像 | `assets/workflows/06-学生画像.md`（分析模式） |
| `/错题 学生` | 加学生/改年级/切换默认学生 | `_系统/技能/01-建档与配置.md` |
| `/错题 设置` | 定时任务/位置/备份/改年级 | `01` 或 `07` |
| 不认识的 `/错题 ...` | 不要猜；列出口令问老师 | 本文件 |

老师不发 `/错题`、直接说人话时，按下面的“日常路由”正常处理。不要要求老师必须用口令。

## 学生年级锚定

- 学生档案（`<学生>/学生档案.md`）里的“当前年级”是当前年级；配置里的 `student.grade` 与它同步。
- 老师说“张三升九上了”“改一下年级”，执行：

  ```bash
  python scripts/setup.py set-grade --student "张三" --grade "九上" --note "升学" --json
  ```

- 只改当前年级，不改旧卡。新录的题默认用新年级；旧卡讲解时仍按卡片自己的 `grade`。
- 如果建库时选了“按年级”分组，`set-grade` 会把学生文件夹从旧年级目录移到新年级目录（旧卡跟着走，卡片里的原年级不变）。
- 如果建库时选了“按班级”分组，`set-grade` 不会移动文件夹；换班/改分组用：

  ```bash
  python scripts/setup.py set-group --student "张三" --group "初三(1)班" --json
  ```

- 如果老师直接改 `学生档案.md` 的“当前年级”，提醒他/她告诉助手同步，或直接跑 `set-grade`；不要两边各写一个不一致的年级。
- 改完年级/分组后运行 `python scripts/index.py build --json` 重建索引。

## 找同类题

先问老师有没有自己的题库/渠道（学科网、组卷网、机构题库、教辅 PDF、历史卷），再决定用自有资源还是网上搜。不要一上来就搜。

- 同类题放在**原错题同一个日期文件夹**，文件名 `同类题_专题_日期_序号.md`，并在原卡加“## 同类题”链接。
- 建文件用 `scripts/similar.py`，不要手动拼序号。
- 网上搜索用 `web_search` / `web_fetch`；给来源链接 + 短摘录，不复制整篇付费题库；自编题标“自编变式”。
- 详见 `_系统/技能/08-同类题与组卷.md`。

## 第一步：永远先看状态

**Mongo 模式优先：**

```bash
python scripts/db.py status --json
```

`ok: true` 就直接用 Mongo；`setup.py status` 只用来确认文件模式的数据目录/标准文件，不要用它的 `next: repair` 去否定 Mongo 数据。

**文件模式再看：**

```bash
python scripts/setup.py status --json
```

- `configured: false`，`next: onboarding` → 走“首次建库”。
- `next: relink` → 数据目录被移动/盘符变了，走 `setup.py link`，不要重新建库。
- `next: ready` → 直接按老师的请求路由。
- `next: repair` → 看 `issues`，读数据目录下 `_系统/技能/07-维护与排错.md`。

## 首次建库（只做一次）

### 1. 扫描可选位置

```bash
python scripts/setup.py scan --json
```

返回：

- `candidates`：位置选项，含 `id`、`base`、`label`、`free_gb`、`writable`、`recommended`；
- `folder_names`：文件夹名选项；
- `existing`：已有错题系统（如果有，优先问老师要不要直接用）。

只列盘符/常用目录，不会翻看个人文件。不要全盘搜索。

### 2. 问老师（给选项，不要让老师自由发散）

如果当前 agent 有 `ask_user_question`，用它；没有就用编号列表。

依次问，五问左右（选“按班级”再追问班级名）：

1. **存哪**：把 `recommended` 放第一，标“推荐”，最多列 5 个；最后一个选项是“其他位置（我告诉你路径）”。老师选其他时，才让老师给路径，并先 `check-path`。
2. **文件夹叫什么**：用 `folder_names`，默认“错题系统（推荐）”。
3. **第一位学生叫什么**：老师自由输入（姓名不适合给选项）。
4. **几年级**：七上/七下/八上/八下/九上/九下；教材默认人教版，老师不确定就用默认。
5. **学生上面要不要加一层分组**：给三个选项——
   - **不分**：`错题系统/张三/...`，一对一/学生少最省事；
   - **按班级**：`错题系统/初二(3)班/张三/...`，机构多个班时清楚；
   - **按年级**：`错题系统/八上/张三/...`，升学时改年级会把学生文件夹移到新年级（旧卡跟着走，卡片里的原年级不变）。

   选“按班级”时追问班级名；选“按年级”用学生当前年级作分组；选“不分”就不问。

不要一次问十几个问题，也不要让老师自己敲一长串路径。

### 3. 建库

按老师的选择加 `--group-by`：

```bash
# 不分层
python scripts/setup.py init --base "E:\\" --folder "错题系统" --student "张三" --grade "八上" --group-by none --edition "人教版" --json

# 按班级（需要班级名）
python scripts/setup.py init --base "E:\\" --folder "错题系统" --student "张三" --grade "八上" --group-by class --class-name "初二(3)班" --edition "人教版" --json

# 按年级（分组自动用八上）
python scripts/setup.py init --base "E:\\" --folder "错题系统" --student "张三" --grade "八上" --group-by grade --edition "人教版" --json
```

- `--base` 是父目录：`E:\` 会在 E 盘根目录建 `E:\错题系统`。
- 如果已有错题系统，确认后用 `--use-existing`；分层方式不能在建库时直接改，已有库请用 `set-group` 调整个别学生。
- 非空且不是错题系统会拒绝，换名字，不要覆盖。
- 不要用 `mkdir` 手动建目录，不要手写配置。

### 4. 复查

```bash
python scripts/setup.py status --json
```

`next: ready` 才算建好；否则看 `issues`。

### 5. 问要不要周报定时任务

给选项：周日晚 20:00（推荐）/ 周五晚 19:30 / 先不设置 / 自定义。

如果老师要，并且当前 agent 有 `schedule_create`：

- `target` 用 `new_once`；
- 周日 20:00 的 rrule：`DTSTART;TZID=Asia/Shanghai:20261129T200000\nRRULE:FREQ=WEEKLY;BYDAY=SU;BYHOUR=20;BYMINUTE=0`
- prompt 要自包含，带学生名，例如：

```text
运行初中数学错题系统的周报：先执行 db.py status --json；Mongo 可用就查 db.py dashboard 和 db.py cards 汇总；否则执行 setup.py status --json，再运行 report.py weekly --student 张三 --write 和 report.py profile --student 张三 --write。不要频繁提问；完成后只回 3 行摘要。
```

没有 `schedule_create` 就告诉老师怎么手动建，不要假装已经设置。

### 6. 首次回复

简短说：建在哪、学生是谁、以后怎么归档；然后请老师发第一道错题。不要贴整个目录树和全部命令。

## 日常路由

| 老师说的话 | 先读 | 主要动作 |
|---|---|---|
| “整理这道错题”“录一下这张卷子” | `_系统/技能/02-错题录入.md` | 收题 → 查重 → 选题/选错因 → Mongo 模式用 `db.py add-card`，文件模式用 `new_card.py` → 填卡/校验 |
| “分析一下这道题”“把解析补上” | `_系统/技能/03-单题解析.md` | 读卡 → 年级边界 → 写五块 → 校验 |
| “找错题”“按计算失误出张卷”“考前复习” | `_系统/技能/04-检索与重组.md` | Mongo 模式 `db.py search/cards`；文件模式 `index.py search` → 出重组卷 |
| “找几道类似题”“这类型再练几道”“针对这道错题组卷” | `_系统/技能/08-同类题与组卷.md` | **先问自有渠道** → 搜索/筛选 → `similar.py new` → 填候选 |
| “这周学得怎么样”“出周报” | `_系统/技能/05-周报与学情.md` | Mongo 模式用 `db.py dashboard/cards` 汇总；文件模式用 `report.py weekly --write` |
| “学生画像”“最近怎么样” | `_系统/技能/06-学生画像.md` | Mongo 模式用 `db.py cards/documents`；文件模式用 `report.py profile --write` |
| “换位置/加学生/打不开/备份” | `_系统/技能/01` 或 `07` | Mongo 模式加学生用 `db.py add-student`；文件模式用 `setup.py` |

数据目录里的 `_系统/技能/` 是老师可看的副本；如果缺失，读技能包里的 `assets/workflows/` 同名文件。不要凭记忆执行。

## 录一道题的最小流程

1. `status` 确认建库、确认学生。
2. 收题：题干/图形/学生答案/正确答案/来源；图不清就问，不要猜。
3. 查重：Mongo 模式用 `python scripts/db.py search --query ... --json`；文件模式用 `index.py search --student ... --keyword ...`。
4. 选题：`taxonomy.py list --grade ...` / `search`；一题一个主专题，一个知识点。
5. 选错因：给固定 10 类，老师选；选不出来先建议再确认。
6. 建卡：

   **Mongo 模式（`db.py status` 成功）**：把题目和分析写成 `card.json`，执行：

   ```bash
   python scripts/db.py add-card --json-file card.json --json
   ```

   不要再创建 Markdown，也不要跑 `new_card.py`/`verify.py`/`index.py build`。

   **文件模式**：

   ```bash
   python scripts/new_card.py --student "张三" --topic "B05" --point "SAS" --cause "C02" --date "2026-11-28" --source "期中卷第18题" --difficulty "中" --json
   ```

   超纲题加 `--out-of-scope`，不要硬讲。

7. Mongo 模式下 `status` 直接写在 `card.json` 的 `status`；文件模式填五块后把 frontmatter 改成 `已分析`。
8. 文件模式才校验和重建索引：

   ```bash
   python scripts/verify.py "卡片路径" --json
   python scripts/index.py build --json
   ```

   有错误必须改；有“后续年级内容”的提醒要逐条确认。

9. 回复老师：路径 + 专题/知识点 + 错因 + 一句关键提醒；不要贴整篇解析。

## 目录约定（不要随意改）

```text
错题系统/
├─ _系统/标准/        # 专题大纲、错因、年级边界、解析标准
├─ _系统/技能/        # 01–07 工作流
├─ _系统/模板/        # 错题卡、周报、画像、重组卷
├─ _系统/_索引/      # index.json、错题总览.md（脚本生成）
└─ 张三/
   ├─ 学生档案.md
   ├─ 学情/           # 学情数据、学生画像
   └─ 2026-11-28/
      ├─ 全等三角形_2026-11-28_01.md
      └─ 周报_2026-11-28.md
```

文件名固定 `专题_日期_序号.md`，不要手动改名；序号由 `new_card.py` 算。

## 质量门（交付前）

- 建库：`status` 为 `ready`。
- 新卡：`verify.py` 无错误；有提醒逐条确认。
- 索引：新增/修改后 `index.py build`。
- 周报：数字和卡片一致；判断有证据；建议可执行。
- 画像：每个判断有依据；不写“粗心/懒/笨”；样本少写“待验证”。

## 语气和输出

- 用中文，像同事说话；短句，先结论。
- 不讽刺、不贴标签、不说“这么简单”。
- 聊天里只给 3–5 句摘要 + 文件路径；详细内容写进 md。
- 老师没问的，不要主动展开长篇方法论。
- 不确定就问一个具体问题，不要一次问五个。

## 隐私

- 学生姓名、错题、成绩只留在本地错题系统；不要发到公开群/公开仓库。
- 不要把学生原始错题卡发到公开群；周报/画像只在机构内部使用。
- 演示时用“示例学生”，不要用真实姓名。

## 常见失败与处理

- `status` 未配置：先建库，不要直接写文件。
- `init` 返回 4：文件夹已存在/非空；换名字或确认 `--use-existing`，不要覆盖。
- `new_card` 返回 3：专题超出年级；确认是否拓展，必要时 `--out-of-scope`。
- `verify` 返回 3：按错误清单改；不要为了通过删掉必要内容。
- `report weekly` 返回 4：周报已存在；确认后再 `--force`，否则会覆盖老师补写的判断。
- 找不到 Python：试 `py -3`；DSH 桌面端用自带运行环境；其他 agent 需本机 Python 3.8+。
- 路径/盘符变了：`setup.py link`，不要重新 `init`。
