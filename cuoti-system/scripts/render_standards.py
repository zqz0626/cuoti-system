# -*- coding: utf-8 -*-
"""根据 taxonomy.json 生成三份给人看的标准文档。

生成物：
  初中数学专题大纲.md
  年级边界.md
  错因分类.md

用法：
  python render_standards.py            # 生成到 assets/standards
  python render_standards.py --out DIR  # 生成到指定目录
  python render_standards.py --check    # 只检查是否最新
"""
import argparse
import sys
from pathlib import Path

from common import STANDARDS_ASSETS, allowed_topics, ensure_stdout, load_taxonomy, read_json


def esc(value):
    return str(value).replace("|", "\\|").replace("\n", " ")


def topic_map(tax):
    return {t["id"]: t for t in tax.get("topics", [])}


def render_outline(tax):
    topics = tax.get("topics", [])
    grades = tax.get("grades", [])
    domains = tax.get("domains", [])
    by_domain = {d["id"]: [] for d in domains}
    for t in topics:
        by_domain.setdefault(t.get("domain", ""), []).append(t)

    lines = []
    lines.append(f"# {tax.get('name', '初中数学错题专题大纲')}")
    lines.append("")
    lines.append(f"> 版本 {tax.get('version', '1.0.0')} ｜ 教材参考：{tax.get('edition', '人教版')}")
    lines.append("")
    if tax.get("curriculum_note"):
        lines.append(f"> 注意：{tax['curriculum_note']}")
        lines.append("")
    lines.append("这份大纲是错题归档和检索的“共同语言”。每题只选 **一个主专题**（综合题选主考点，D01 只作标签），再选 1–2 个知识点。")
    lines.append("")
    lines.append("## 怎么用")
    lines.append("")
    lines.append("1. 先在下面找到专题，记下 ID（如 `A11`）和名称。")
    lines.append("2. 在错题卡里写 `topic_id` 与 `topic`，名称必须与大纲一致。")
    lines.append("3. `point` 从该专题的“知识点”里选；实在没有合适的，写最接近的一个，并在解析里说明。")
    lines.append("4. 拿不准时不要自己造专题，先运行 `taxonomy.py search 关键词`，或问老师。")
    lines.append("")
    lines.append("## 年级总览")
    lines.append("")
    lines.append("| 年级 | 本学期专题 | 归档时注意 |")
    lines.append("|---|---|---|")
    for grade in grades:
        ts = [t for t in topics if t.get("grade") == grade]
        names = "、".join(f"{t['id']} {t['name']}" for t in ts)
        note = "只学本学期内容；跨年级综合题按主考点归档，并在解析里标注。" if grade == grades[0] else "可用此前全部内容，但不要提前使用后续年级方法。"
        lines.append(f"| {grade} | {esc(names)} | {esc(note)} |")
    cross = [t for t in topics if t.get("grade") == "综合"]
    if cross:
        lines.append(f"| 综合 | {'、'.join(t['id'] + ' ' + t['name'] for t in cross)} | 只作标签，必须同时选一个主专题。 |")
    lines.append("")

    for domain in domains:
        did = domain.get("id")
        ts = by_domain.get(did, [])
        if not ts:
            continue
        lines.append(f"## {did} {domain.get('name')}")
        lines.append("")
        lines.append("| ID | 专题 | 年级 | 教材章节 | 核心知识点 | 常见错误 |")
        lines.append("|---|---|---|---|---|---|")
        for t in ts:
            points = "、".join(t.get("points", []))
            errors = "、".join(t.get("common_errors", []))
            lines.append(
                f"| {t['id']} | {esc(t['name'])} | {esc(t.get('grade', ''))} | {esc(t.get('chapter', ''))} | {esc(points)} | {esc(errors)} |"
            )
        lines.append("")

    lines.append("## 专题详解")
    lines.append("")
    for domain in domains:
        did = domain.get("id")
        ts = by_domain.get(did, [])
        if not ts:
            continue
        lines.append(f"### {did} {domain.get('name')}")
        lines.append("")
        for t in ts:
            lines.append(f"#### {t['id']} {t['name']}（{t.get('grade', '')}）")
            lines.append("")
            lines.append(f"- 教材章节：{t.get('chapter', '—')}")
            if t.get("aliases"):
                lines.append(f"- 别名/检索词：{'、'.join(t['aliases'])}")
            lines.append(f"- 知识点：{'、'.join(t.get('points', [])) or '—'}")
            lines.append(f"- 常见错误：{'、'.join(t.get('common_errors', [])) or '—'}")
            if t.get("scope_terms"):
                lines.append(f"- 年级边界关键词：{'、'.join(t['scope_terms'])}")
            lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def render_boundary(tax):
    topics = tax.get("topics", [])
    grades = tax.get("grades", [])
    lines = []
    lines.append("# 年级边界")
    lines.append("")
    lines.append("> 目的：给当前年级的学生讲题时，**只用他已经学过的方法**。不是降低难度，而是避免用后续知识“秒杀”，让学生听不懂、也不会迁移。")
    lines.append("")
    lines.append("## 四条原则")
    lines.append("")
    lines.append("1. **以学生当前年级为准**：错题卡里的 `grade` 是学生做这道题时的年级，不是老师现在教的年级。")
    lines.append("2. **同年级也要看进度**：刚开学还没学到的章节，按“未学”处理；先问老师“这章学了吗”。")
    lines.append("3. **主解法必须在范围内**：超纲方法最多放在最后“超纲提示”里，不能作为主要解法，更不能默认学生应该会。")
    lines.append("4. **题目本身超纲就标出来**：如果是高年级题/竞赛题给低年级学生做，标 `status: 拓展`，问老师是否保留，不要硬编一个“低年级解法”。")
    lines.append("")
    lines.append("## 各年级可用范围")
    lines.append("")
    for grade in grades:
        allowed = allowed_topics(tax, grade)
        names = "、".join(f"{t['id']} {t['name']}" for t in allowed if t.get("grade") != "综合")
        lines.append(f"### {grade}")
        lines.append("")
        lines.append(f"**可以使用**：{names or '—'}")
        lines.append("")
        later = [t for t in topics if t.get("grade") in grades and grades.index(t["grade"]) > grades.index(grade)]
        if later:
            lines.append("**这个阶段不要作为主要方法**（出现这些词要警惕，可能是提前用了后续知识）：")
            lines.append("")
            lines.append("| 专题 | 属于 | 警惕词 |")
            lines.append("|---|---|---|")
            for t in later:
                terms = "、".join(t.get("scope_terms", [])) or "—"
                lines.append(f"| {t['id']} {esc(t['name'])} | {esc(t.get('grade'))} | {esc(terms)} |")
            lines.append("")
    lines.append("## 判断“是否超纲”的步骤")
    lines.append("")
    lines.append("1. 看错题卡的 `grade`。")
    lines.append("2. 运行 `python scripts/taxonomy.py list --grade <年级> --json`，得到可用专题列表。")
    lines.append("3. 如果解题需要列表外的知识，先停下来：题目是否本身超纲？学生是否已经学过？")
    lines.append("4. 能在范围内解决 → 用范围内的方法讲；不能 → 标 `拓展`，把超纲方法单独放在“超纲提示”，并告诉老师。")
    lines.append("")
    lines.append("> 说明：这里的“不要用”是**教学顺序**上的提醒，不是数学上的禁区。老师明确说“已经讲过”时，以老师判断为准，并在卡片里记一句“已学，可用”。")
    return "\n".join(lines).rstrip() + "\n"


def render_difficulty(tax):
    rubric = tax.get("difficulty_rubric", [])
    lines = []
    lines.append("# 难度标定")
    lines.append("")
    lines.append("> " + tax.get("difficulty_note", "先按 1–5 分打分，再折算成易/中/难。"))
    lines.append("")
    lines.append("难度不是“学生做没做出来”，也不是“老师觉得难不难”。按下面四步打 1–5 分，再折算。")
    lines.append("")
    lines.append("## 标定四步")
    lines.append("")
    lines.append("1. **数步骤**：从读题到答案，大概需要几步？1–2 步、3–4 步、还是 5 步以上？")
    lines.append("2. **数知识点**：只考 1 个知识点，还是 2 个、3 个以上？")
    lines.append("3. **看陷阱**：有没有隐藏条件、分类讨论、辅助线、新定义、动点/参数？")
    lines.append("4. **看预计正确率**：当前年级中等学生大概多少人能做对？80% 以上 / 40%–70% / 30% 以下。")
    lines.append("")
    lines.append("## 折算表")
    lines.append("")
    lines.append("| 1–5 分 | 等级 | 一句话 |")
    lines.append("|---|---|---|")
    for item in rubric:
        lines.append(f"| {esc(item.get('score'))} | {esc(item.get('level'))} | {esc(item.get('summary'))} |")
    lines.append("")
    lines.append("## 逐级标准")
    lines.append("")
    for item in rubric:
        lines.append(f"### {item.get('level')}（{item.get('score')}）")
        lines.append("")
        lines.append(f"**一句话**：{item.get('summary')}")
        lines.append("")
        lines.append("**判断标准**：")
        for c in item.get("criteria", []):
            lines.append(f"- {c}")
        lines.append("")
        if item.get("examples"):
            lines.append("**例子**：")
            for e in item["examples"]:
                lines.append(f"- {e}")
            lines.append("")
    lines.append("## 边界情况")
    lines.append("")
    lines.append("- **学生做错 ≠ 题难**：易题也可能因为计算/审题错；难度按题本身，不按这次结果。")
    lines.append("- **学生做对 ≠ 题易**：尖子生做对难题，题仍然是难。")
    lines.append("- **3 分但班级正确率低于 30%**：可以上调为“难”，但要在卡片里写清原因。")
    lines.append("- **4 分但步骤常规、只是计算长**：可以下调为“中”，不要用“计算量大”冒充难。")
    lines.append("- **同一道题给不同年级**：按做题学生的年级标定；高年级题给低年级做，标“拓展”，难度另算。")
    lines.append("")
    lines.append("## 写进卡片")
    lines.append("")
    lines.append("错题卡的 frontmatter 写：`difficulty: 易` / `中` / `难`。录题时由老师确认，AI 可以按上面的标准先给建议，但不能替老师拍板。")
    lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def render_causes(tax):
    causes = tax.get("causes", [])
    lines = []
    lines.append("# 错因分类（固定 10 类）")
    lines.append("")
    lines.append("> 错因由**老师或学生本人选**，AI 可以给建议，但不能替选。每题选 1 个主错因，必要时加 1 个次错因。")
    lines.append("")
    lines.append("## 速查表")
    lines.append("")
    lines.append("| 代码 | 错因 | 一句话判断 |")
    lines.append("|---|---|---|")
    for c in causes:
        lines.append(f"| {c['code']} | {esc(c['name'])} | {esc(c['definition'])} |")
    lines.append("")
    lines.append("## 逐类说明")
    lines.append("")
    for c in causes:
        lines.append(f"### {c['code']} {c['name']}")
        lines.append("")
        lines.append(f"**定义**：{c['definition']}")
        lines.append("")
        lines.append(f"**典型表现**：")
        for s in c.get("signals", []):
            lines.append(f"- {s}")
        lines.append("")
        lines.append(f"**怎么补**：{c.get('remedy', '')}")
        lines.append("")
        if c.get("confusions"):
            lines.append("**容易混淆**：")
            for s in c["confusions"]:
                lines.append(f"- {s}")
            lines.append("")
    lines.append("## 选择时的三个提醒")
    lines.append("")
    lines.append("1. **不要都选“粗心”**：粗心要落到具体动作上——是算错（C02）、抄错（C09）、还是没检查（C09）。")
    lines.append("2. **不要都选“不会”**：不会要区分没学过（C10/超纲）、学过但想不起来（C10）、还是知识会但找不到入口（C04）。")
    lines.append("3. **错因要能指导下一步**：选完之后，至少能说出“接下来练什么、怎么验收”。说不出来，就再往下问一层。")
    return "\n".join(lines).rstrip() + "\n"


def main():
    parser = argparse.ArgumentParser(description="生成初中数学错题系统的标准文档")
    parser.add_argument("--out", default=str(STANDARDS_ASSETS), help="输出目录")
    parser.add_argument("--taxonomy", default=str(STANDARDS_ASSETS / "taxonomy.json"), help="taxonomy.json 路径")
    parser.add_argument("--check", action="store_true", help="只检查是否最新，不写文件")
    args = parser.parse_args()

    ensure_stdout()
    out = Path(args.out)
    tax = read_json(args.taxonomy)
    if not tax:
        print("找不到 taxonomy.json", file=sys.stderr)
        return 2

    files = {
        "初中数学专题大纲.md": render_outline(tax),
        "年级边界.md": render_boundary(tax),
        "错因分类.md": render_causes(tax),
        "难度标定.md": render_difficulty(tax),
    }

    if args.check:
        stale = []
        for name, content in files.items():
            path = out / name
            old = path.read_text(encoding="utf-8") if path.exists() else ""
            if old != content:
                stale.append(name)
        if stale:
            print("需要重新生成：" + "、".join(stale))
            return 1
        print("标准文档已是最新。")
        return 0

    out.mkdir(parents=True, exist_ok=True)
    for name, content in files.items():
        (out / name).write_text(content, encoding="utf-8", newline="\n")
        print(f"已生成：{out / name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
