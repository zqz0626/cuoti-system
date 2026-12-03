# -*- coding: utf-8 -*-
"""根据一道错题新建“同类题”文件。

同类题放在原错题同一个日期文件夹，文件名：
  同类题_专题_日期_序号.md
并在原错题卡末尾加一个链接，方便老师从错题跳到同类题。

搜索由 agent 完成（老师自有渠道或 web_search），这个脚本只负责
确定路径、命名、模板和链接，避免文件名/序号混乱。
"""
import argparse
import json
import re
import sys
from datetime import datetime
from pathlib import Path

from common import (
    atomic_write,
    ensure_stdout,
    fill_template,
    find_student,
    load_config,
    parse_date,
    parse_frontmatter,
    print_json,
    read_template,
    root_from_config,
    safe_component,
    student_path,
)


def fail(data, code=2, as_json=False):
    if as_json:
        print_json(data)
    else:
        print(data.get("error") or json.dumps(data, ensure_ascii=False), file=sys.stderr)
    return code


def quote(value):
    return str(value).replace("\\", "\\\\").replace('"', '\\"')


def resolve_card(root, cfg, student_name, card_arg):
    raw = (card_arg or "").strip()
    if not raw:
        raise FileNotFoundError("请提供来源错题卡路径")
    direct = Path(raw)
    if direct.is_file():
        return direct.resolve()
    stu = find_student(student_name, cfg)
    if not stu:
        raise FileNotFoundError(f"配置里没有这个学生：{student_name}")
    base = student_path(root, stu, cfg)
    if not base.is_dir():
        raise FileNotFoundError(f"学生文件夹不存在：{base}")
    matches = [p for p in base.rglob(raw) if p.is_file() and p.suffix.lower() == ".md"]
    if len(matches) == 1:
        return matches[0]
    if len(matches) > 1:
        raise FileNotFoundError(f"匹配到多个文件，请给完整路径：{raw}")
    raise FileNotFoundError(f"找不到错题卡：{raw}")


def candidate_blocks(count):
    lines = []
    for i in range(1, count + 1):
        lines.append(f"### 候选 {i}")
        lines.append("")
        lines.append("- 来源：")
        lines.append("- 链接：")
        lines.append("- 相似点：")
        lines.append("- 难度：")
        lines.append("- 题目摘录：")
        lines.append("- 答案/提示：")
        lines.append("")
    return "\n".join(lines).rstrip()


def link_from_card(card_path, similar_path, date_str):
    text = card_path.read_text(encoding="utf-8")
    link = f"- [{similar_path.name}](<{similar_path.name}>)（{date_str}）"
    heading = "## 同类题"
    if heading in text:
        # 插在标题下方，避免重复时越堆越乱
        text = text.replace(heading, heading + "\n\n" + link, 1)
    else:
        text = text.rstrip() + f"\n\n{heading}\n\n{link}\n"
    atomic_write(card_path, text)


def main():
    ensure_stdout()
    argv = sys.argv[1:]
    # 兼容 `similar.py new ...` 和 `similar.py ...` 两种写法
    if argv and argv[0] == "new":
        argv = argv[1:]
    parser = argparse.ArgumentParser(description="根据错题新建同类题文件")
    parser.add_argument("--student", default="", help="学生姓名；默认用错题卡里的 student")
    parser.add_argument("--card", required=True, help="来源错题卡路径或文件名")
    parser.add_argument("--count", type=int, default=3, help="候选题目数量，1–8")
    parser.add_argument("--mode", default="ask", choices=["ask", "teacher", "web", "mixed"], help="搜索渠道：待问/老师自有/网上/混合")
    parser.add_argument("--queries", default="", help="实际使用的搜索词，便于以后复核")
    parser.add_argument("--no-link-card", action="store_true", help="不在原错题卡里加链接")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)

    cfg = load_config()
    if not cfg:
        return fail({"ok": False, "error": "还没有建库，先运行 setup.py init"}, 2, args.json)
    root = root_from_config(cfg)
    if not root or not root.exists():
        return fail({"ok": False, "error": "数据目录不存在，先运行 setup.py status 检查"}, 2, args.json)

    student_name = (args.student or cfg.get("default_student") or "").strip()
    try:
        if student_name:
            student_name = safe_component(student_name, "学生姓名")
        card_path = resolve_card(root, cfg, student_name, args.card)
    except (ValueError, FileNotFoundError) as exc:
        return fail({"ok": False, "error": str(exc)}, 2, args.json)

    text = card_path.read_text(encoding="utf-8")
    meta, body = parse_frontmatter(text)
    if meta.get("type") == "similar":
        return fail({"ok": False, "error": "这是同类题文件，不是原始错题卡"}, 2, args.json)
    if not meta.get("topic_id") or not meta.get("date"):
        return fail({"ok": False, "error": "来源卡缺少 topic_id/date，无法生成同类题"}, 2, args.json)

    meta_student = str(meta.get("student") or "").strip()
    if meta_student:
        student_name = meta_student
    if not student_name:
        return fail({"ok": False, "error": "来源卡没有 student，请用 --student 指定"}, 2, args.json)
    stu = find_student(student_name, cfg)
    if not stu:
        return fail({"ok": False, "error": f"配置里没有这个学生：{student_name}"}, 2, args.json)
    if args.count < 1 or args.count > 8:
        return fail({"ok": False, "error": "--count 只能是 1–8"}, 2, args.json)

    try:
        parse_date(str(meta["date"]))
    except ValueError as exc:
        return fail({"ok": False, "error": str(exc)}, 2, args.json)

    topic = str(meta.get("topic", "")).strip()
    point = str(meta.get("point", "")).strip()
    cause = str(meta.get("cause", "")).strip()
    date_str = str(meta["date"]).strip()
    date_dir = card_path.parent

    seq = 1
    while True:
        filename = f"同类题_{topic}_{date_str}_{seq:02d}.md"
        if not (date_dir / filename).exists():
            break
        seq += 1
    out_path = date_dir / filename

    mode = "待确认" if args.mode == "ask" else args.mode
    created_at = datetime.now().astimezone().isoformat(timespec="seconds")
    template_path = Path(root) / "_系统" / "模板" / "同类题.md"
    template = template_path.read_text(encoding="utf-8") if template_path.exists() else read_template("同类题.md")
    text_out = fill_template(
        template,
        {
            "student": student_name,
            "grade": str(meta.get("grade", stu.get("grade", ""))),
            "date": date_str,
            "source_card": quote(card_path.name),
            "topic_id": str(meta.get("topic_id", "")),
            "topic": topic,
            "point": point,
            "cause": cause,
            "mode": mode,
            "queries": quote(args.queries or "待搜索"),
            "created_at": created_at,
            "candidates": candidate_blocks(args.count),
        },
    )

    result = {
        "ok": True,
        "path": str(out_path),
        "rel_path": out_path.relative_to(root).as_posix(),
        "source_card": str(card_path),
        "student": student_name,
        "date": date_str,
        "topic": topic,
        "point": point,
        "count": args.count,
        "mode": mode,
        "linked": False,
    }
    if args.dry_run:
        result["dry_run"] = True
    else:
        atomic_write(out_path, text_out)
        if not args.no_link_card:
            link_from_card(card_path, out_path, date_str)
            result["linked"] = True

    if args.json:
        print_json(result)
    else:
        print(f"已生成同类题文件：{out_path}")
        print(f"来源错题：{card_path.name}｜候选数量：{args.count}")
        if result["linked"]:
            print("已在原错题卡里加“同类题”链接。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
