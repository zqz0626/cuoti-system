# -*- coding: utf-8 -*-
"""查询初中数学专题大纲 / 错因分类 / 年级边界。

agent 在选题、选知识点、判断是否超纲时调用，不要凭记忆编专题。
"""
import argparse
import json
import sys

from common import (
    allowed_topics,
    ensure_stdout,
    grade_index,
    load_config,
    load_taxonomy,
    print_json,
    resolve_causes,
    resolve_topics,
    root_from_config,
)


def get_tax(source):
    if source == "package":
        return load_taxonomy(None)
    cfg = load_config()
    root = root_from_config(cfg) if cfg else None
    if source == "data":
        if not root:
            raise FileNotFoundError("还没有建库，无法读取数据目录里的大纲")
        return load_taxonomy(root)
    return load_taxonomy(root)


def topic_row(t):
    return {
        "id": t.get("id"),
        "name": t.get("name"),
        "grade": t.get("grade"),
        "domain": t.get("domain"),
        "chapter": t.get("chapter"),
        "points": t.get("points", []),
        "aliases": t.get("aliases", []),
        "common_errors": t.get("common_errors", []),
        "scope_terms": t.get("scope_terms", []),
    }


def cmd_grades(args, tax):
    data = {"grades": tax.get("grades", []), "edition": tax.get("edition")}
    if args.json:
        print_json(data)
    else:
        print("、".join(data["grades"]))
        print(f"教材参考：{data.get('edition')}")
    return 0


def cmd_list(args, tax):
    if args.grade:
        grade_index(tax, args.grade)
        topics = allowed_topics(tax, args.grade)
        if args.current_only:
            topics = [t for t in topics if t.get("grade") in (args.grade, "综合")]
        mode = "current" if args.current_only else "cumulative"
    else:
        topics = list(tax.get("topics", []))
        mode = "all"

    if args.domain:
        d = args.domain.strip().lower()
        domain_ids = {
            str(dom.get("id", "")).lower()
            for dom in tax.get("domains", [])
            if d == str(dom.get("id", "")).lower() or d in str(dom.get("name", "")).lower()
        }
        if not domain_ids:
            domain_ids = {d}
        topics = [t for t in topics if str(t.get("domain", "")).lower() in domain_ids]

    if not args.include_cross:
        topics = [t for t in topics if t.get("grade") != "综合"]

    data = {
        "grade": args.grade,
        "mode": mode,
        "count": len(topics),
        "topics": [topic_row(t) for t in topics],
    }
    if args.json:
        print_json(data)
    else:
        print(f"{args.grade or '全部'}（{mode}，{len(topics)} 个专题）")
        for t in topics:
            print(f"- {t['id']} {t['name']}（{t.get('grade')}）：{'、'.join(t.get('points', [])[:4])}")
    return 0


def cmd_show(args, tax):
    matches = resolve_topics(tax, args.topic)
    if not matches:
        print(f"没有找到专题：{args.topic}", file=sys.stderr)
        return 2
    if len(matches) > 1 and not any(m.get("id", "").lower() == args.topic.lower() for m in matches):
        data = {"ok": False, "ambiguous": [topic_row(t) for t in matches]}
        if args.json:
            print_json(data)
        else:
            print("匹配到多个专题，请用 ID 指定：", file=sys.stderr)
            for t in matches:
                print(f"  {t['id']} {t['name']}（{t.get('grade')}）", file=sys.stderr)
        return 2
    t = matches[0]
    data = {"ok": True, "topic": topic_row(t)}
    if args.json:
        print_json(data)
    else:
        print(f"{t['id']} {t['name']}（{t.get('grade')}）")
        print(f"章节：{t.get('chapter')}")
        print(f"知识点：{'、'.join(t.get('points', []))}")
        print(f"常见错误：{'、'.join(t.get('common_errors', []))}")
        print(f"检索词：{'、'.join(t.get('aliases', []))}")
        print(f"年级边界关键词：{'、'.join(t.get('scope_terms', []))}")
    return 0


def cmd_search(args, tax):
    q = (args.keyword or "").strip().lower()
    if not q:
        print("请给一个关键词", file=sys.stderr)
        return 2
    hits = []
    for t in tax.get("topics", []):
        hay = " ".join(
            [str(t.get("id", "")), str(t.get("name", "")), str(t.get("chapter", ""))]
            + [str(x) for x in t.get("aliases", [])]
            + [str(x) for x in t.get("points", [])]
            + [str(x) for x in t.get("common_errors", [])]
        ).lower()
        if q in hay:
            hits.append(t)
    data = {"keyword": args.keyword, "count": len(hits), "topics": [topic_row(t) for t in hits]}
    if args.json:
        print_json(data)
    else:
        for t in hits:
            print(f"{t['id']} {t['name']}（{t.get('grade')}）：{'、'.join(t.get('points', [])[:5])}")
        if not hits:
            print("没有匹配。换个说法，或直接问老师。")
    return 0


def cmd_difficulty(args, tax):
    rubric = tax.get("difficulty_rubric", [])
    data = {"note": tax.get("difficulty_note", ""), "rubric": rubric}
    if args.json:
        print_json(data)
    else:
        print(tax.get("difficulty_note", ""))
        for item in rubric:
            print(f"- {item.get('level')}（{item.get('score')}）：{item.get('summary')}")
    return 0


def cmd_causes(args, tax):
    data = {"causes": tax.get("causes", [])}
    if args.json:
        print_json(data)
    else:
        for c in tax.get("causes", []):
            print(f"{c['code']} {c['name']}：{c.get('definition', '')}")
    return 0


def cmd_validate(args, tax):
    matches = resolve_topics(tax, args.topic)
    if not matches:
        print_json({"ok": False, "error": f"未知专题：{args.topic}"})
        return 2
    if len(matches) > 1:
        exact = [m for m in matches if m.get("id", "").lower() == args.topic.lower()]
        if exact:
            matches = exact
        else:
            print_json({"ok": False, "error": "专题不唯一", "candidates": [topic_row(t) for t in matches]})
            return 2
    t = matches[0]
    if t.get("grade") == "综合":
        data = {"ok": True, "topic": topic_row(t), "allowed": True, "reason": "综合与实践可作标签"}
        print_json(data)
        return 0
    gi = grade_index(tax, args.grade)
    tg = t.get("grade")
    allowed = tg in tax.get("grades", []) and tax["grades"].index(tg) <= gi
    data = {
        "ok": True,
        "topic": topic_row(t),
        "grade": args.grade,
        "allowed": allowed,
        "reason": "" if allowed else f"{t['name']}属于{tg}，学生当前是{args.grade}",
    }
    if args.json:
        print_json(data)
    else:
        print(("可用" if allowed else "超纲") + f"：{t['id']} {t['name']}（{tg}）")
        if not allowed:
            print(data["reason"])
    return 0 if allowed else 3


def main():
    ensure_stdout()
    parser = argparse.ArgumentParser(description="查询初中数学专题大纲")
    parser.add_argument("--source", choices=["auto", "data", "package"], default="auto")
    sub = parser.add_subparsers(dest="command")

    p = sub.add_parser("grades", help="列出年级顺序")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_grades)

    p = sub.add_parser("list", help="列出专题")
    p.add_argument("--grade", default="", help="七上/七下/八上/八下/九上/九下")
    p.add_argument("--current-only", action="store_true", help="只列本学期，不累积之前")
    p.add_argument("--domain", default="", help="A/B/C/D 或领域名")
    p.add_argument("--no-cross", dest="include_cross", action="store_false", help="不显示综合与实践")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_list, include_cross=True)

    p = sub.add_parser("show", help="看一个专题详情")
    p.add_argument("topic")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_show)

    p = sub.add_parser("search", help="按关键词搜专题")
    p.add_argument("keyword")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_search)

    p = sub.add_parser("causes", help="列出固定错因")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_causes)

    p = sub.add_parser("difficulty", help="查看难度标定标准")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_difficulty)

    p = sub.add_parser("validate", help="检查某专题是否在年级范围内")
    p.add_argument("--topic", required=True)
    p.add_argument("--grade", required=True)
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_validate)

    args = parser.parse_args()
    if not args.command:
        parser.print_help()
        return 1
    try:
        tax = get_tax(args.source)
    except Exception as exc:
        print(f"读取大纲失败：{exc}", file=sys.stderr)
        return 2
    return args.func(args, tax)


if __name__ == "__main__":
    sys.exit(main())
