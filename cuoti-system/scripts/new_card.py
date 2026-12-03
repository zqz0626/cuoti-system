# -*- coding: utf-8 -*-
"""新建一张错题卡：确定专题、年级边界、文件名和序号。

老师/agent 不要手动拼文件名，避免同一天同一专题序号冲突。
"""
import argparse
import json
import re
import sys
from datetime import datetime
from pathlib import Path

from common import (
    CARD_NAME_RE,
    TEMPLATES_ASSETS,
    atomic_write,
    ensure_stdout,
    fill_template,
    find_student,
    grade_index,
    load_config,
    load_taxonomy,
    parse_date,
    print_json,
    read_template,
    resolve_causes,
    resolve_topics,
    root_from_config,
    safe_component,
    student_path,
    topic_allowed,
)


def main():
    ensure_stdout()
    parser = argparse.ArgumentParser(description="新建错题卡")
    parser.add_argument("--student", default="", help="学生姓名；默认用配置里的默认学生")
    parser.add_argument("--topic", required=True, help="专题 ID 或名称，如 A11 / 一元二次方程")
    parser.add_argument("--point", default="", help="知识点，如 判别式")
    parser.add_argument("--cause", default="", help="主错因代码或名称，如 C02 / 计算失误")
    parser.add_argument("--cause2", default="", help="次错因（可选）")
    parser.add_argument("--date", default="", help="YYYY-MM-DD，默认今天")
    parser.add_argument("--grade", default="", help="学生做这道题时的年级，默认取学生档案")
    parser.add_argument("--source", default="未注明", help="来源，如 期中卷第18题")
    parser.add_argument("--difficulty", default="", help="易/中/难；按《难度标定》先打分再折算")
    parser.add_argument("--status", default="待分析", help="待分析/已分析/拓展")
    parser.add_argument("--review-count", type=int, default=0, help="已复习次数，默认 0")
    parser.add_argument("--out-of-scope", action="store_true", help="确认这是拓展/超纲题")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()

    def fail(data, code=2):
        if args.json:
            print_json(data)
        else:
            print(data.get("error") or json.dumps(data, ensure_ascii=False), file=sys.stderr)
        return code

    cfg = load_config()
    if not cfg:
        return fail({"ok": False, "error": "还没有建库，先运行 setup.py init"}, 2)
    root = root_from_config(cfg)
    if not root or not root.exists():
        return fail({"ok": False, "error": "数据目录不存在，先运行 setup.py status 检查"}, 2)

    student_name = (args.student or cfg.get("default_student") or "").strip()
    if not student_name:
        return fail({"ok": False, "error": "请指定学生姓名"}, 2)
    try:
        student_name = safe_component(student_name, "学生姓名")
    except ValueError as exc:
        return fail({"ok": False, "error": str(exc)}, 2)
    stu = find_student(student_name, cfg)
    if not stu:
        return fail({"ok": False, "error": f"配置里没有这个学生：{student_name}"}, 2)
    sdir = student_path(root, stu, cfg)
    if not sdir.is_dir():
        return fail({"ok": False, "error": f"学生文件夹不存在：{sdir}，运行 setup.py status 修复"}, 2)

    try:
        taxonomy = load_taxonomy(root)
    except Exception as exc:
        return fail({"ok": False, "error": f"读取大纲失败：{exc}"}, 2)

    matches = resolve_topics(taxonomy, args.topic)
    if not matches:
        return fail(
            {
                "ok": False,
                "error": f"大纲里没有这个专题：{args.topic}",
                "hint": "先运行 taxonomy.py search 关键词，或问老师；不要自己造专题。",
            },
            2,
        )
    if len(matches) > 1:
        exact = [m for m in matches if m.get("id", "").lower() == args.topic.lower()]
        if exact:
            matches = exact
        else:
            return fail(
                {
                    "ok": False,
                    "error": "专题不唯一，请用 ID 指定",
                    "candidates": [{"id": t["id"], "name": t["name"], "grade": t.get("grade")} for t in matches],
                },
                2,
            )
    topic = matches[0]

    grade = (args.grade or stu.get("grade") or "").strip()
    if not grade:
        return fail({"ok": False, "error": "学生档案缺少年级，请先在 setup.py add-student 或档案里补上"}, 2)
    try:
        grade_index(taxonomy, grade)
    except ValueError as exc:
        return fail({"ok": False, "error": str(exc)}, 2)

    allowed, reason = topic_allowed(taxonomy, topic, grade)
    if not allowed and not args.out_of_scope:
        return fail(
            {
                "ok": False,
                "error": reason,
                "allowed": False,
                "hint": "先确认这道题是不是拓展/高年级题；如果是，加 --out-of-scope 并标 status=拓展。不要硬用超纲方法讲。",
                "topic": {"id": topic["id"], "name": topic["name"], "grade": topic.get("grade")},
            },
            3,
        )

    status = args.status
    if args.out_of_scope:
        status = "拓展"
    if status not in ("待分析", "已分析", "拓展"):
        return fail({"ok": False, "error": "status 只能是 待分析/已分析/拓展"}, 2)
    difficulty_explicit = bool(args.difficulty)
    if not args.difficulty:
        args.difficulty = "中"
    if args.difficulty not in ("易", "中", "难"):
        return fail({"ok": False, "error": "difficulty 只能是 易/中/难"}, 2)
    if args.review_count < 0:
        return fail({"ok": False, "error": "review_count 不能小于 0"}, 2)

    cause = ""
    cause2 = ""
    if args.cause:
        cms = resolve_causes(taxonomy, args.cause)
        exact = [c for c in cms if c.get("code", "").lower() == args.cause.lower() or c.get("name") == args.cause]
        if exact:
            cause = exact[0]["name"]
        elif len(cms) == 1:
            cause = cms[0]["name"]
        elif len(cms) > 1:
            return fail({"ok": False, "error": "错因不唯一，请用代码或全名", "candidates": [c["name"] for c in cms]}, 2)
        else:
            return fail({"ok": False, "error": f"不在固定错因里：{args.cause}", "causes": [c["name"] for c in taxonomy.get("causes", [])]}, 2)
    if args.cause2:
        cms = resolve_causes(taxonomy, args.cause2)
        exact = [c for c in cms if c.get("code", "").lower() == args.cause2.lower() or c.get("name") == args.cause2]
        if exact:
            cause2 = exact[0]["name"]
        elif len(cms) == 1:
            cause2 = cms[0]["name"]
        else:
            return fail({"ok": False, "error": f"次错因无法确定：{args.cause2}"}, 2)

    point = (args.point or "").strip()
    warnings = []
    if not difficulty_explicit:
        warnings.append("难度未显式标定，暂按“中”；建议按《难度标定》打分后确认")
    if not point:
        point = "待选"
        warnings.append("知识点还没选；解析前补上，否则 verify 会提示")
    elif point not in topic.get("points", []):
        warnings.append(f"“{point}”不在该专题的标准知识点里，确认不是笔误")

    date_str = args.date or datetime.today().strftime("%Y-%m-%d")
    try:
        parse_date(date_str)
    except ValueError as exc:
        return fail({"ok": False, "error": str(exc)}, 2)

    date_dir = sdir / date_str
    if not args.dry_run:
        date_dir.mkdir(parents=True, exist_ok=True)

    topic_name = topic["name"]
    seq = 1
    while True:
        filename = f"{topic_name}_{date_str}_{seq:02d}.md"
        if not (date_dir / filename).exists():
            break
        seq += 1

    path = date_dir / filename
    if path.exists():
        return fail({"ok": False, "error": f"文件已存在：{path}"}, 4)

    template_path = Path(root) / "_系统" / "模板" / "错题卡.md"
    if template_path.exists():
        template = template_path.read_text(encoding="utf-8")
    else:
        template = read_template("错题卡.md")

    source_value = str(args.source).replace("\\", "\\\\").replace('"', '\\"')
    recorded_at = datetime.now().astimezone().isoformat(timespec="seconds")
    text = fill_template(
        template,
        {
            "student": student_name,
            "grade": grade,
            "date": date_str,
            "recorded_at": recorded_at,
            "topic_id": topic["id"],
            "topic": topic_name,
            "point": point,
            "cause": cause or "待选",
            "cause_2": cause2,
            "source": source_value,
            "difficulty": args.difficulty,
            "status": status,
            "review_count": args.review_count,
            "seq": seq,
        },
    )
    # 兼容旧模板：如果模板里没有 recorded_at 占位符，补在 date 后面。
    if "recorded_at:" not in text:
        text = text.replace(f"date: {date_str}\n", f'date: {date_str}\nrecorded_at: "{recorded_at}"\n', 1)
    if "review_count:" not in text:
        text = text.replace(f"status: {status}\n", f"status: {status}\nreview_count: {args.review_count}\n", 1)

    result = {
        "ok": True,
        "path": str(path),
        "rel_path": path.relative_to(root).as_posix(),
        "student": student_name,
        "date": date_str,
        "recorded_at": recorded_at,
        "seq": seq,
        "topic": {"id": topic["id"], "name": topic_name, "grade": topic.get("grade")},
        "grade": grade,
        "allowed": allowed,
        "status": status,
        "difficulty": args.difficulty,
        "review_count": args.review_count,
        "cause": cause or "待选",
        "point": point,
        "warnings": warnings,
    }
    if args.dry_run:
        result["dry_run"] = True
        if args.json:
            print_json(result)
        else:
            print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0

    atomic_write(path, text)
    if args.json:
        print_json(result)
    else:
        print(f"已新建：{path}")
        print(f"专题：{topic['id']} {topic_name}｜年级：{grade}｜序号：{seq:02d}")
        for w in warnings:
            print(f"提示：{w}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
