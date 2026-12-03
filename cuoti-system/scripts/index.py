# -*- coding: utf-8 -*-
"""错题索引：按专题、错因、日期、关键词检索；生成错题总览。

结构化查询优先走这里，不要用 grep 翻 md。
"""
import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

from common import (
    DATE_RE,
    atomic_write,
    ensure_stdout,
    iter_cards,
    load_config,
    load_taxonomy,
    parse_date,
    print_json,
    relative_link,
    resolve_topics,
    root_from_config,
    student_dir,
    students,
    write_json,
)


def card_entry(card, root):
    meta = card["meta"]
    return {
        "student": meta.get("student") or card["student_dir"],
        "grade": meta.get("grade", ""),
        "date": meta.get("date", ""),
        "recorded_at": meta.get("recorded_at", ""),
        "topic_id": meta.get("topic_id", ""),
        "topic": meta.get("topic", ""),
        "point": meta.get("point", ""),
        "cause": meta.get("cause", ""),
        "cause_2": meta.get("cause_2", ""),
        "source": meta.get("source", ""),
        "difficulty": meta.get("difficulty", ""),
        "status": meta.get("status", ""),
        "rel_path": card["rel_path"],
        "abs_path": card["abs_path"],
    }


def build(root, cfg):
    cards = [card_entry(c, root) for c in iter_cards(root)]
    by_student = defaultdict(list)
    for c in cards:
        by_student[c["student"]].append(c)
    for arr in by_student.values():
        arr.sort(key=lambda x: (x["date"], x["rel_path"]), reverse=True)
    order = [s["name"] for s in students(cfg)]
    for name in by_student:
        if name not in order:
            order.append(name)
    data = {
        "schema": 1,
        "generated_at": datetime.now().astimezone().isoformat(timespec="seconds"),
        "students": {name: by_student.get(name, []) for name in order},
        "count": len(cards),
    }
    out_dir = Path(root) / "_系统" / "_索引"
    out_dir.mkdir(parents=True, exist_ok=True)
    write_json(out_dir / "index.json", data)
    atomic_write(out_dir / "错题总览.md", render_overview(data, root, out_dir))
    return data


def render_overview(data, root, out_dir):
    lines = ["# 错题总览", "", f"> 生成：{data['generated_at']} ｜ 共 {data['count']} 道", ""]
    if not data["count"]:
        lines.append("还没有错题。录入第一道后，运行 `index.py build` 生成索引。")
        return "\n".join(lines) + "\n"

    for student, cards in data["students"].items():
        if not cards:
            continue
        lines.append(f"## {student}")
        lines.append("")
        topic_count = Counter(c["topic"] for c in cards)
        cause_count = Counter(c["cause"] for c in cards)
        lines.append(f"- 共 **{len(cards)}** 道；涉及 **{len(topic_count)}** 个专题")
        lines.append(f"- 专题分布：" + "、".join(f"{k} {v}" for k, v in topic_count.most_common(6)))
        lines.append(f"- 错因分布：" + "、".join(f"{k} {v}" for k, v in cause_count.most_common(6)))
        lines.append("")
        lines.append("| 日期 | 专题 | 知识点 | 错因 | 难度 | 状态 | 链接 |")
        lines.append("|---|---|---|---|---|---|---|")
        for c in cards:
            link = relative_link(out_dir, Path(root) / c["rel_path"])
            lines.append(
                f"| {c['date']} | {c['topic']} | {c['point']} | {c['cause']} | {c['difficulty']} | {c['status']} | [打开](<{link}>) |"
            )
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def load_or_build(root, cfg, rebuild=False):
    path = Path(root) / "_系统" / "_索引" / "index.json"
    if rebuild or not path.exists():
        return build(root, cfg)
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict) and "students" in data:
            return data
    except Exception:
        pass
    return build(root, cfg)


def matches(c, args):
    if args.student and c.get("student") != args.student:
        return False
    if args.topic:
        q = args.topic.lower()
        if q not in str(c.get("topic_id", "")).lower() and q not in str(c.get("topic", "")).lower():
            return False
    if args.point and args.point.lower() not in str(c.get("point", "")).lower():
        return False
    if args.cause and args.cause.lower() not in str(c.get("cause", "")).lower():
        return False
    if args.status and c.get("status") != args.status:
        return False
    if args.keyword:
        q = args.keyword.lower()
        hay = " ".join(str(c.get(k, "")) for k in ("topic", "point", "cause", "source", "date", "grade")).lower()
        if q not in hay:
            return False
    try:
        d = datetime.strptime(c.get("date", ""), "%Y-%m-%d").date()
    except ValueError:
        return False
    if args.date_from and d < parse_date(args.date_from, "from"):
        return False
    if args.date_to and d > parse_date(args.date_to, "to"):
        return False
    return True


def cmd_build(args):
    cfg = load_config()
    if not cfg:
        print("还没有建库", file=sys.stderr)
        return 2
    root = root_from_config(cfg)
    if not root or not root.exists():
        print("数据目录不存在", file=sys.stderr)
        return 2
    data = build(root, cfg)
    out = root / "_系统" / "_索引" / "index.json"
    if args.json:
        print_json({"ok": True, "count": data["count"], "index": str(out), "students": {k: len(v) for k, v in data["students"].items()}})
    else:
        print(f"已生成索引：{out}")
        print(f"共 {data['count']} 道；" + "、".join(f"{k} {len(v)}" for k, v in data["students"].items() if v))
    return 0


def cmd_search(args):
    cfg = load_config()
    if not cfg:
        print("还没有建库", file=sys.stderr)
        return 2
    root = root_from_config(cfg)
    if not root or not root.exists():
        print("数据目录不存在", file=sys.stderr)
        return 2
    data = load_or_build(root, cfg, rebuild=args.rebuild)
    cards = []
    for arr in data.get("students", {}).values():
        cards.extend(arr)
    try:
        hits = [c for c in cards if matches(c, args)]
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    hits.sort(key=lambda x: (x.get("date", ""), x.get("rel_path", "")), reverse=True)
    if args.limit and args.limit > 0:
        hits = hits[: args.limit]
    out = {
        "ok": True,
        "count": len(hits),
        "filters": {
            "student": args.student,
            "topic": args.topic,
            "cause": args.cause,
            "point": args.point,
            "from": args.date_from,
            "to": args.date_to,
            "status": args.status,
            "keyword": args.keyword,
        },
        "cards": hits,
    }
    if args.json:
        print_json(out)
    else:
        if not hits:
            print("没有匹配的错题。")
        else:
            print(f"找到 {len(hits)} 道：")
            for c in hits:
                print(f"- {c['date']}｜{c['topic']}｜{c['point']}｜{c['cause']}｜{c['rel_path']}")
    return 0


def main():
    ensure_stdout()
    parser = argparse.ArgumentParser(description="错题索引与检索")
    sub = parser.add_subparsers(dest="command")

    p = sub.add_parser("build", help="重建索引和错题总览")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_build)

    p = sub.add_parser("search", help="检索错题")
    p.add_argument("--student", default="")
    p.add_argument("--topic", default="", help="专题 ID 或名称")
    p.add_argument("--point", default="")
    p.add_argument("--cause", default="")
    p.add_argument("--status", default="")
    p.add_argument("--keyword", default="")
    p.add_argument("--from", dest="date_from", default="")
    p.add_argument("--to", dest="date_to", default="")
    p.add_argument("--limit", type=int, default=50)
    p.add_argument("--rebuild", action="store_true", help="检索前重建索引")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_search)

    args = parser.parse_args()
    if not args.command:
        parser.print_help()
        return 1
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
