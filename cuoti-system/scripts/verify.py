# -*- coding: utf-8 -*-
"""检查错题卡：结构、字段、命名、年级边界、常见空话。

用法：
  python verify.py "D:\\错题系统\\张三\\2026-11-28\\有理数_2026-11-28_01.md"
  python verify.py --student 张三
  python verify.py --all --json
  python verify.py --all --strict
"""
import argparse
import json
import re
import sys
from pathlib import Path

from common import (
    CARD_NAME_RE,
    SCHEMA_VERSION,
    ensure_stdout,
    grade_index,
    iter_cards,
    load_config,
    load_taxonomy,
    parse_date,
    print_json,
    resolve_causes,
    resolve_topics,
    root_from_config,
    scope_pattern,
)

SECTIONS = ["原题", "错因", "易错点", "解题过程", "总结"]
PLACEHOLDERS = ["（原题全文", "（直接原因", "（待补充）", "TODO", "待补充", "（把原题"]
GENERIC_PHRASES = ["要认真", "要细心", "太粗心", "马虎", "不认真", "多做题"]


def normalize_heading(h):
    h = h.strip()
    h = re.sub(r"^[一二三四五六七八九十]+[、.．]\s*", "", h)
    h = re.sub(r"^\d+[、.．]\s*", "", h)
    return h.strip()


def split_sections(body):
    sections = {}
    matches = list(re.finditer(r"^##\s+(.+?)\s*$", body, re.M))
    for i, m in enumerate(matches):
        name = normalize_heading(m.group(1))
        start = m.end()
        end = matches[i + 1].start() if i + 1 < len(matches) else len(body)
        sections[name] = body[start:end].strip()
    return sections


def get_section(sections, name):
    for key, value in sections.items():
        if key == name or key.startswith(name):
            return value
    return ""


def count_bullets(text):
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    return sum(1 for ln in lines if re.match(r"^([-*+]|\d+[.、])\s*", ln))


def check_file(path, tax, cfg, strict=False, allow_pending=False):
    path = Path(path)
    errors = []
    warnings = []
    info = []

    if not path.exists():
        return {"path": str(path), "ok": False, "errors": ["文件不存在"], "warnings": [], "info": []}
    text = path.read_text(encoding="utf-8-sig")
    from common import parse_frontmatter

    meta, body = parse_frontmatter(text)

    required = ["student", "grade", "date", "recorded_at", "topic_id", "topic", "point", "cause", "source", "difficulty", "status"]
    for key in required:
        if not str(meta.get(key, "")).strip():
            errors.append(f"缺少字段：{key}")

    student = str(meta.get("student", "")).strip()
    grade = str(meta.get("grade", "")).strip()
    date_str = str(meta.get("date", "")).strip()
    topic_id = str(meta.get("topic_id", "")).strip()
    topic_name = str(meta.get("topic", "")).strip()
    point = str(meta.get("point", "")).strip()
    cause = str(meta.get("cause", "")).strip()
    cause2 = str(meta.get("cause_2", "")).strip()
    source = str(meta.get("source", "")).strip()
    difficulty = str(meta.get("difficulty", "")).strip()
    status = str(meta.get("status", "")).strip()
    review_count = str(meta.get("review_count", "0")).strip()

    # 文件名与目录
    m = CARD_NAME_RE.match(path.name)
    if not m:
        errors.append("文件名不符合：专题_日期_序号.md")
    else:
        f_topic, f_date, f_seq = m.group(1), m.group(2), m.group(3)
        if f_date != date_str:
            errors.append(f"文件名日期 {f_date} 与字段 date {date_str} 不一致")
        if f_topic != topic_name:
            errors.append(f"文件名专题 {f_topic} 与字段 topic {topic_name} 不一致")
        if path.parent.name != f_date:
            errors.append(f"文件不在日期文件夹里：{path.parent.name}")
        if int(f_seq) < 1:
            errors.append("序号必须从 01 开始")
    if student and path.parent.parent.name != student:
        errors.append(f"文件不在学生文件夹里：{path.parent.parent.name} != {student}")
    try:
        parse_date(date_str)
    except ValueError as exc:
        errors.append(str(exc))

    # 年级 / 专题
    topic = None
    if topic_id:
        matches = resolve_topics(tax, topic_id)
        if not matches:
            errors.append(f"大纲里没有专题 ID：{topic_id}")
        else:
            exact = [t for t in matches if t.get("id") == topic_id]
            topic = exact[0] if exact else matches[0]
            if topic_name and topic.get("name") != topic_name:
                errors.append(f"专题名称与大纲不一致：{topic_name} != {topic.get('name')}")
    if grade and grade not in tax.get("grades", []):
        errors.append(f"未知年级：{grade}")
    if topic and grade and status != "拓展" and topic.get("grade") != "综合":
        try:
            gi = grade_index(tax, grade)
            tg = topic.get("grade")
            if tg in tax.get("grades", []) and tax["grades"].index(tg) > gi:
                errors.append(f"专题 {topic_id} 属于 {tg}，超出学生年级 {grade}；如确为拓展，请把 status 改为 拓展")
        except ValueError:
            pass
    if point in ("", "待选"):
        errors.append("知识点未选（point）")
    elif topic and point not in topic.get("points", []):
        warnings.append(f"知识点“{point}”不在该专题的标准列表里；确认不是笔误，或改用最接近的标准知识点")

    # 错因
    cause_names = [c.get("name") for c in tax.get("causes", [])]
    if cause and cause not in cause_names:
        errors.append(f"错因不在固定 10 类里：{cause}")
    if cause2 and cause2 not in cause_names:
        errors.append(f"次错因不在固定 10 类里：{cause2}")
    if difficulty and difficulty not in tax.get("difficulty", []):
        errors.append(f"难度只能是：{'、'.join(tax.get('difficulty', []))}")
    if status and status not in tax.get("statuses", []):
        errors.append(f"status 只能是：{'、'.join(tax.get('statuses', []))}")
    if review_count and (not review_count.isdigit() or int(review_count) < 0):
        errors.append("review_count 必须是非负整数")
    if not source:
        errors.append("缺少来源 source")

    # 内容
    sections = split_sections(body)
    for name in SECTIONS:
        value = get_section(sections, name)
        if not value.strip():
            errors.append(f"缺少内容或章节：## {name}")
        for ph in PLACEHOLDERS:
            if ph in value:
                errors.append(f"## {name} 还有占位内容：{ph}")
                break

    if status == "待分析" and not allow_pending:
        errors.append("状态还是 待分析：写完解析后改为 已分析")

    original = get_section(sections, "原题")
    cause_text = get_section(sections, "错因")
    pitfalls = get_section(sections, "易错点")
    process = get_section(sections, "解题过程")
    summary = get_section(sections, "总结")

    if len(original) < 10:
        warnings.append("原题内容偏短，确认题干、图形和已知条件都抄全了")
    if len(cause_text) < 20:
        warnings.append("错因偏短，建议写到具体错在哪一步")
    if count_bullets(pitfalls) < 2:
        warnings.append("易错点少于 2 条")
    if len(process) < 60:
        warnings.append("解题过程偏短，确认步骤完整")
    if len(summary) < 20:
        warnings.append("总结偏短，至少写清识别信号和检查点")
    for phrase in GENERIC_PHRASES:
        if phrase in cause_text and len(cause_text) < 50:
            warnings.append(f"错因里有空话“{phrase}”，请落到具体动作")
            break

    # 年级边界：后续年级关键词
    if topic and grade and status != "拓展":
        try:
            gi = grade_index(tax, grade)
            later = [t for t in tax.get("topics", []) if t.get("grade") in tax.get("grades", []) and tax["grades"].index(t["grade"]) > gi]
        except ValueError:
            later = []
        scope_hits = []
        # 跳过“超纲提示”整节和含解释词的行
        lines = body.splitlines()
        skip_section = False
        filtered = []
        for line in lines:
            if line.startswith("## "):
                skip_section = "超纲" in line or "拓展提示" in line
                if skip_section:
                    continue
            if skip_section:
                continue
            if any(k in line for k in ("超纲", "拓展", "以后会学", "高中", "未学", "不要求")):
                continue
            filtered.append(line)
        scan_text = "\n".join(filtered)
        for t in later:
            for term in t.get("scope_terms", []):
                if not term:
                    continue
                if scope_pattern(term).search(scan_text):
                    scope_hits.append(f"{term}（{t['id']} {t['name']}，{t['grade']}）")
        if scope_hits:
            warnings.append("可能用到了后续年级内容（确认学生已学；否则改为范围内方法/标拓展）：" + "；".join(scope_hits[:8]))

    if strict:
        errors.extend(warnings)
        warnings = []

    return {
        "path": str(path),
        "ok": not errors,
        "student": student,
        "date": date_str,
        "topic": {"id": topic_id, "name": topic_name},
        "errors": errors,
        "warnings": warnings,
        "info": info,
    }


def main():
    ensure_stdout()
    parser = argparse.ArgumentParser(description="校验错题卡")
    parser.add_argument("file", nargs="?", help="单个 md 文件")
    parser.add_argument("--student", default="", help="校验一个学生的全部错题")
    parser.add_argument("--all", action="store_true", help="校验所有学生")
    parser.add_argument("--strict", action="store_true", help="把警告也当错误")
    parser.add_argument("--allow-pending", action="store_true", help="允许 status=待分析")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()

    cfg = load_config()
    if not cfg:
        print("还没有建库", file=sys.stderr)
        return 2
    root = root_from_config(cfg)
    if not root or not root.exists():
        print("数据目录不存在", file=sys.stderr)
        return 2
    tax = load_taxonomy(root)

    if args.file:
        files = [Path(args.file)]
    elif args.student or args.all:
        cards = iter_cards(root, only_student=args.student or None)
        files = [Path(c["abs_path"]) for c in cards]
        if not files:
            print("没有找到错题卡")
            return 0
    else:
        parser.print_help()
        return 1

    results = [check_file(p, tax, cfg, strict=args.strict, allow_pending=args.allow_pending) for p in files]
    errors_count = sum(len(r["errors"]) for r in results)
    warnings_count = sum(len(r["warnings"]) for r in results)
    data = {
        "ok": errors_count == 0,
        "checked": len(results),
        "errors_count": errors_count,
        "warnings_count": warnings_count,
        "results": results,
    }
    if args.json:
        print_json(data)
    else:
        for r in results:
            print(("✅" if r["ok"] else "❌") + f" {r['path']}")
            for e in r["errors"]:
                print(f"   错误：{e}")
            for w in r["warnings"]:
                print(f"   提醒：{w}")
        print(f"\n共 {len(results)} 张，错误 {errors_count}，提醒 {warnings_count}")
    return 0 if errors_count == 0 else 3


if __name__ == "__main__":
    sys.exit(main())
