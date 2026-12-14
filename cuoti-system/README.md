# 初中数学错题系统 · Skill 包

给教培机构数学老师用的本地错题系统。它把“错题归档、年级边界、错因统计、周报、学生画像”做成了可移植的 skill + 确定性脚本。

同一个 Skill 内有**两种模式**，不是两个独立 Skill：

- **A 系统操作 / 接口**：建库、录入、学生、检索、组卷、Mongo/API 操作；接口见 [INTERFACE.md](INTERFACE.md)。
- **B 分析模式**：单题解析、错因、学生画像、学情周报。只读查库，不负责写入。

## 老师看这里

老师不需要读脚本，也不需要记执行细节。所有功能都在 `/错题` 下面：

```text
/错题 帮助
/错题 建库
/错题 录入 张三
/错题 查找 张三 全等三角形
/错题 同类 张三 全等三角形
/错题 重组 张三 计算失误 5道
/错题 周报 张三
/错题 画像 张三
/错题 学生 李四 七下
/错题 学生 张三 九上     ← 升学/改当前年级
/错题 设置
```

详细图文手册（给老师看，**agent 不需要读**）：

- [老师使用手册（PDF）](docs/使用手册.pdf)

## 它解决什么

- 第一次使用：扫描硬盘/常用目录，给老师 3–5 个位置选项，老师选完自动建目录；不需要老师或 agent 写建库代码。
- 每道错题：按初中数学专题大纲归档，记录日期、专题、知识点、固定错因和难度，生成“错因 / 易错点 / 解题过程 / 总结”。
- 难度标定：按步骤数、知识点数、陷阱/辅助线、预计正确率打 1–5 分，折算易/中/难。
- 讲题边界：严格限制在学生当前年级已学范围；超纲题单独标“拓展”，不用后续知识“秒杀”。
- 检索：按专题、错因、日期、关键词找错题；按范围出重组卷。
- 同类题：根据一道错题找相似题，先问老师自有题库/渠道，没有再网上搜；结果放在同一日期文件夹的 `同类题_...md`。
- 复盘：周报（数字脚本算，判断 AI/老师写）、学生画像、学情数据。
- 可移植：DSH、Claude Code、任何支持 `SKILL.md` 的 agent 都能用；文件模式是 Markdown + JSON，配置 MongoDB 后新数据直接写入 Mongo。

## 要求

- Python 3.8+。文件模式只用标准库；启用 MongoDB 查询时需要 `pymongo`：

  ```bash
  pip install -r requirements.txt
  ```

- Windows / macOS / Linux 都可以；Windows 的扫盘选项最完整。
- 一个支持 `SKILL.md` 的 agent（DSH、Claude Code 等）。

## MongoDB

网页端把题卡同步到 MongoDB 后，agent 可以用：

```bash
python scripts/db.py status --json
python scripts/db.py students --json
python scripts/db.py cards --student "王小明" --json
python scripts/db.py search --query "全等" --json
python scripts/db.py card --path "王小明/..." --json
python scripts/db.py dashboard --json
```

有 `MONGODB_URI` 时优先查数据库；Mongo 模式下学生、题卡、题图、学生档案、学情、组卷和说明文档都在库里，数据目录可以没有业务文件。新增题卡用 `db.py add-card`。

## 给下一个 AI / 开发者

- 先读 [ARCHITECTURE.md](ARCHITECTURE.md)：源文件与副本、必须守住的不变量、扩展配方。
- 改完代码/标准/模板后运行：

  ```bash
  python scripts/selftest.py
  ```

  自测会在系统临时目录建隔离库，不会碰真实学生数据；覆盖 none/class/grade 三种布局、建卡、校验、索引、同类题、周报、画像、升学/换班。

- 调试时保留临时目录：`python scripts/selftest.py --keep`。

## 安装

### DSH（桌面端）

把整个 `cuoti-system` 文件夹复制到当前 profile 的 skills 目录：

```powershell
# 先看 profile 路径
echo $env:DSH_PROFILE_DIR

# 复制（目标不存在时）
Copy-Item -Recurse "C:\path\to\cuoti-system" "$env:DSH_PROFILE_DIR\.dsh\skills\cuoti-system"

# 或者用自带安装脚本（会拒绝覆盖已有目录）
python scripts/install.py --dest "$env:DSH_PROFILE_DIR\.dsh\skills"
```

装好后**新开一个会话**，发 `/错题 建库`（或说“帮我建初中数学错题系统”）。DSH 会在新会话加载 skill。

### Claude Code

```bash
# 用户级
cp -R cuoti-system ~/.claude/skills/cuoti-system

# 或项目级
mkdir -p .claude/skills && cp -R cuoti-system .claude/skills/cuoti-system
```

### 其他 agent

把整个目录放到该 agent 的 skills 目录，或直接告诉它：

```text
请读 C:\path\to\cuoti-system\SKILL.md，按里面的流程工作；
脚本在 C:\path\to\cuoti-system\scripts\。
```

不要只复制 `SKILL.md`：脚本、模板、标准文档都在同目录。

## 第一次使用

1. 新会话发 `/错题 建库`。
2. agent 会运行 `setup.py scan --json`，给你位置选项。
3. 你选位置、文件夹名、学生姓名、年级，以及学生上面要不要加一层（不分/按班级/按年级）。
4. agent 运行 `setup.py init`，建好目录和配置。
5. 问你要不要每周日 20:00 的周报定时任务。
6. 发 `/错题 录入 学生名`，再把第一道错题拍照/粘贴发给它。

位置只列盘符和常用目录，不会翻看个人文件。

> `docs/` 是给老师看的手册，agent 不需要读；agent 只按 `SKILL.md` 和 `_系统/技能/` 执行。

## 数据长什么样

```text
错题系统/
├─ 使用说明.md
├─ _系统/
│  ├─ 标准/          # 专题大纲、错因、年级边界、解析标准
│  ├─ 技能/          # 01–08 工作流（给 agent 读）
│  ├─ 模板/
│  ├─ _索引/         # index.json、错题总览.md
│  └─ 配置.json
├─ 初二(3)班/         # 可选：按班级/按年级分组时才有
│  └─ 张三/
│     ├─ 学生档案.md
│     ├─ 学情/        # 学情数据、学生画像
│     └─ 2026-11-28/
│        ├─ 全等三角形_2026-11-28_01.md
│        ├─ 同类题_全等三角形_2026-11-28_01.md
│        └─ 周报_2026-11-28.md
```

不分层时没有“初二(3)班”这一层，直接是 `错题系统/张三/...`。

文件名固定 `专题_日期_序号.md`；同一天同一专题自动编号。不要手动改名。

## 常用命令

```bash
# 状态/扫盘/建库/加学生
python scripts/setup.py status --json
python scripts/setup.py scan --json
python scripts/setup.py init --base "E:\\" --folder "错题系统" --student "张三" --grade "八上" --json
python scripts/setup.py add-student --name "李四" --grade "七下" --json
python scripts/setup.py set-grade --student "张三" --grade "九上" --json
python scripts/setup.py set-group --student "张三" --group "初三(1)班" --json
python scripts/setup.py doctor --json

# 专题/错因/年级边界
python scripts/taxonomy.py list --grade "八上" --json
python scripts/taxonomy.py search "全等"
python scripts/taxonomy.py causes
python scripts/taxonomy.py difficulty --json
python scripts/taxonomy.py validate --topic "A11" --grade "八上" --json

# 新建/校验/索引/检索
python scripts/new_card.py --student "张三" --topic "B05" --point "SAS" --cause "C02" --json
python scripts/verify.py --student "张三" --json
python scripts/index.py build --json
python scripts/index.py search --student "张三" --topic "B05" --json

# 同类题
python scripts/similar.py new --student "张三" --card "错题卡路径" --count 5 --mode web --json

# 周报/画像
python scripts/report.py weekly --student "张三" --write --json
python scripts/report.py stats --student "张三" --json
python scripts/report.py profile --student "张三" --write --json
```

## 10 类固定错因

概念不清、计算失误、审题偏差、思路不会、步骤不规范、公式定理记错、分类讨论遗漏、数形结合不足、检查与抄写失误、遗忘与迁移困难。

每题选 1 个主错因，必要时加 1 个次错因。AI 可以建议，但不替老师选。

## 年级边界

以人教版章节顺序为参考，按“七上 → 九下”累积可用知识。每次解析前用：

```bash
python scripts/taxonomy.py list --grade "八上" --json
```

只看该年级及之前；同年级内还要看进度，刚开学没学的章节按“未学”处理。题目本身超纲时标 `status: 拓展`，把超纲方法单独放“超纲提示”。

## 定制

- **改专题/知识点**：编辑数据目录 `_系统/标准/taxonomy.json`，然后：

  ```bash
  python scripts/render_standards.py --taxonomy "<数据目录>/_系统/标准/taxonomy.json" --out "<数据目录>/_系统/标准"
  ```

- **改工作流**：改 `_系统/技能/*.md`；升级技能包后 `setup.py sync` 默认保留已有文件，`--force` 才覆盖。
- **改模板**：改 `_系统/模板/*.md`。
- **换教材**：章节名在 `taxonomy.json` 的 `chapter` 字段；方法框架通用，改章节名不影响归档。

## 隐私

- 所有学生数据都在本地文件夹。
- 不要把库放进公开 Git 仓库或公开网盘。
- 周报/画像只在机构内部使用，不要发到公开群。
- 演示用“示例学生”。

## 为什么是 skill + 脚本，而不是重型插件

- 错题系统本质是“文件 + 工作流”，用 Markdown 存最透明，老师能直接打开、备份、迁移。
- 脚本负责确定性动作（扫盘、建目录、命名、校验、统计），AI 负责对话和教学判断，边界清楚。
- 任何支持 `SKILL.md` 的 agent 都能搬；以后要做 DSH 侧边栏 UI，可以在这套数据上加壳，不用重做。

## 许可

内部教学使用可自由修改。对外分发请保留来源说明，并先检查学生隐私。
