# -*- coding: utf-8 -*-
"""周报、学情统计、学生画像数据。

原则：数字由脚本算，判断由老师/AI 结合课堂观察写。
脚本不会自动给学生贴“粗心/不努力”之类的标签。

用法：
  python report.py weekly --student 张三 --write
  python report.py weekly --student 张三 --week 2026-11-23
  python report.py stats --student 张三 --json
  python report.py profile --student 张三 --write
"""
import argparse
import json
import sys
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path

from common import (
    atomic_write,
    ensure_stdout,
    iter_cards,
    load_config,
    load_taxonomy,
    parse_date,
    print_json,
    relative_link,
    root_from_config,
    student_path,
    students,
    week_bounds,
    write_json,
)

DIFF_ORDER = {"难": 0, "中": 1, "易": 2}


def load_cards(root, student):
    out = []
    for c in iter_cards(root, only_student=student):
        meta = c["meta"]
        try:
            d = datetime.strptime(str(meta.get("date", "")), "%Y-%m-%d").date()
        except ValueError:
            continue
        out.append(
            {
                "student": meta.get("student") or student,
                "grade": meta.get("grade", ""),
                "date": d,
                "date_str": d.isoformat(),
                "topic_id": meta.get("topic_id", ""),
                "topic": meta.get("topic", ""),
                "point": meta.get("point", ""),
                "cause": meta.get("cause", ""),
                "cause_2": meta.get("cause_2", ""),
                "source": meta.get("source", ""),
                "difficulty": meta.get("difficulty", ""),
                "status": meta.get("status", ""),
                "rel_path": c["rel_path"],
                "abs_path": c["abs_path"],
            }
        )
    out.sort(key=lambda x: (x["date_str"], x["rel_path"]))
    return out


def in_period(cards, start, end):
    return [c for c in cards if start <= c["date"] <= end]


def count_by(cards, key):
    return Counter(c.get(key, "") or "未填" for c in cards)


def pct(n, total):
    return f"{(n * 100.0 / total):.0f}%" if total else "0%"


def date_short(d):
    return f"{d.month}.{d.day}"


def main_topic_cause(cards):
    by_topic = defaultdict(list)
    for c in cards:
        by_topic[c["topic"]].append(c)
    rows = []
    for topic, arr in by_topic.items():
        causes = Counter(x["cause"] for x in arr)
        rows.append(
            {
                "topic": topic,
                "topic_id": arr[0]["topic_id"],
                "count": len(arr),
                "main_cause": causes.most_common(1)[0][0] if causes else "",
                "points": sorted({x["point"] for x in arr if x["point"] and x["point"] != "待选"}),
            }
        )
    rows.sort(key=lambda r: (-r["count"], r["topic"]))
    return rows


def summary(cards, start, end):
    by_cause = count_by(cards, "cause")
    by_topic = count_by(cards, "topic")
    by_difficulty = count_by(cards, "difficulty")
    by_day = count_by(cards, "date_str")
    return {
        "start": start.isoformat(),
        "end": end.isoformat(),
        "total": len(cards),
        "topics": len(by_topic),
        "causes": [{"name": k, "count": v} for k, v in by_cause.most_common()],
        "topic_rows": main_topic_cause(cards),
        "difficulty": dict(by_difficulty),
        "by_day": dict(sorted(by_day.items())),
        "cards": cards,
    }


def week_title(start, end):
    iso = start.isocalendar()
    return f"第 {iso[1]} 周（{date_short(start)}–{date_short(end)}）"


def render_weekly(student, grade, start, end, report_date, cur, prev, root, report_dir):
    prev_total = prev["total"]
    delta = cur["total"] - prev_total
    delta_text = "持平" if delta == 0 else (f"增加 {delta} 道" if delta > 0 else f"减少 {abs(delta)} 道")
    prev_causes = {x["name"]: x["count"] for x in prev["causes"]}
    cur_causes = {x["name"]: x["count"] for x in cur["causes"]}

    lines = []
    lines.append(f"# {student} · {week_title(start, end)}学情周报")
    lines.append("")
    lines.append(f"> 周期：{start.isoformat()} ~ {end.isoformat()} ｜ 生成：{report_date.isoformat()} ｜ 本周错题：{cur['total']} 道")
    lines.append("")
    if cur["total"] == 0:
        lines.append("本周没有新增错题。可以回顾上周的薄弱点，或让学生重做 2–3 道旧题。")
        return "\n".join(lines).rstrip() + "\n"

    lines.append("## 一、本周概览")
    lines.append("")
    lines.append(f"- 新增错题 **{cur['total']}** 道，涉及 **{cur['topics']}** 个专题；与上周相比{delta_text}（上周 {prev_total} 道）。")
    if cur["causes"]:
        top = cur["causes"][0]
        lines.append(f"- 本周最集中的错因是 **{top['name']}**（{top['count']} 次，占 {pct(top['count'], cur['total'])}）。")
    if cur["difficulty"]:
        parts = [f"{k} {v} 道" for k, v in sorted(cur["difficulty"].items(), key=lambda x: DIFF_ORDER.get(x[0], 9))]
        lines.append(f"- 难度分布：{'、'.join(parts)}。")
    lines.append("")

    lines.append("## 二、错题分布")
    lines.append("")
    lines.append("| 专题 | 题数 | 主要错因 | 知识点 |")
    lines.append("|---|---:|---|---|")
    for row in cur["topic_rows"]:
        points = "、".join(row["points"][:4]) or "—"
        lines.append(f"| {row['topic']} | {row['count']} | {row['main_cause']} | {points} |")
    lines.append("")

    lines.append("## 三、错因结构")
    lines.append("")
    lines.append("| 错因 | 本周 | 上周 | 变化 |")
    lines.append("|---|---:|---:|---|")
    for name, count in sorted(cur_causes.items(), key=lambda x: (-x[1], x[0])):
        p = prev_causes.get(name, 0)
        if p == 0 and count > 0:
            change = "新增"
        elif count > p:
            change = f"+{count - p}"
        elif count < p:
            change = f"{count - p}"
        else:
            change = "持平"
        lines.append(f"| {name} | {count} | {p} | {change} |")
    lines.append("")

    lines.append("## 四、反复出错")
    lines.append("")
    repeat_causes = [(k, v) for k, v in cur_causes.items() if v >= 2]
    repeat_topics = [(r["topic"], r["count"]) for r in cur["topic_rows"] if r["count"] >= 2]
    if repeat_causes:
        lines.append("- 本周重复错因：" + "、".join(f"{k}（{v} 次）" for k, v in sorted(repeat_causes, key=lambda x: -x[1])))
    if repeat_topics:
        lines.append("- 本周重复专题：" + "、".join(f"{k}（{v} 道）" for k, v in repeat_topics))
    # 跨周同专题
    prev_topic_names = {r["topic"] for r in prev["topic_rows"]}
    cross = sorted({r["topic"] for r in cur["topic_rows"]} & prev_topic_names)
    if not repeat_causes and not repeat_topics and not cross:
        lines.append("- 本周没有明显的重复错因或重复专题；样本较少，先继续积累。")
    if cross:
        lines.append("- 连续两周出现：" + "、".join(cross) + "；下周优先处理。")
    lines.append("")

    lines.append("## 五、本周值得重做")
    lines.append("")
    candidates = [c for c in cur["cards"] if c.get("status") == "已分析"]
    candidates.sort(key=lambda c: (DIFF_ORDER.get(c.get("difficulty", ""), 9), c["date_str"]))
    for i, c in enumerate(candidates[:3], 1):
        link = relative_link(report_dir, Path(root) / c["rel_path"])
        lines.append(f"{i}. [{c['topic']} · {c['point']}（{c['date_str']}）](<{link}>) — 错因：{c['cause']}")
    if not candidates:
        lines.append("- 本周还没有完成解析的错题；先把错题卡补全，再安排重做。")
    lines.append("")

    lines.append("## 六、学情判断")
    lines.append("")
    lines.append("<!-- AI：结合本周与上周数据、错题卡里的具体错误、课堂观察填写。写进步点、卡点、待验证的假设；不要贴“粗心/不努力”标签。 -->")
    lines.append("")
    lines.append("- 进步点：")
    lines.append("- 卡点：")
    lines.append("- 待验证：")
    lines.append("")

    lines.append("## 七、下周建议")
    lines.append("")
    lines.append("<!-- AI：写 2–3 条可执行建议；每条包含“练什么、怎么练、怎么验收”。不要写“多做题、认真点”。 -->")
    lines.append("")
    lines.append("1. ")
    lines.append("2. ")
    lines.append("3. ")
    lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def resolve_student(args, cfg):
    name = (args.student or cfg.get("default_student") or "").strip()
    if not name:
        raise ValueError("请指定学生姓名")
    match = next((s for s in students(cfg) if s["name"] == name), None)
    if not match:
        raise ValueError(f"配置里没有这个学生：{name}")
    return match


def cmd_weekly(args):
    cfg = load_config()
    if not cfg:
        print("还没有建库", file=sys.stderr)
        return 2
    root = root_from_config(cfg)
    if not root or not root.exists():
        print("数据目录不存在", file=sys.stderr)
        return 2
    try:
        stu = resolve_student(args, cfg)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    student = stu["name"]
    cards = load_cards(root, student)

    try:
        if args.date_from or args.date_to:
            start = parse_date(args.date_from) if args.date_from else (min((c["date"] for c in cards), default=date.today()))
            end = parse_date(args.date_to) if args.date_to else (max((c["date"] for c in cards), default=date.today()))
            if start > end:
                print("开始日期不能晚于结束日期", file=sys.stderr)
                return 2
        elif args.week:
            start, end = week_bounds(parse_date(args.week, "--week"))
        else:
            start, end = week_bounds(date.today())

        report_date = parse_date(args.report_date) if args.report_date else date.today()
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    if report_date < start or report_date > end:
        report_date = end

    cur_cards = in_period(cards, start, end)
    days = (end - start).days + 1
    prev_cards = in_period(cards, start - timedelta(days=days), start - timedelta(days=1))
    cur = summary(cur_cards, start, end)
    prev = summary(prev_cards, start - timedelta(days=days), start - timedelta(days=1))

    if cur["total"] == 0:
        data = {
            "ok": True,
            "student": student,
            "period": {"start": start.isoformat(), "end": end.isoformat()},
            "report_date": report_date.isoformat(),
            "total": 0,
            "previous_total": prev["total"],
            "written": False,
            "message": "本周没有新增错题，不生成空报告。",
        }
        if args.json:
            print_json(data)
        else:
            print(f"本周（{start} ~ {end}）没有新增错题，不生成空报告。")
        return 0

    report_dir = student_path(root, stu, cfg) / report_date.isoformat()
    text = render_weekly(student, stu.get("grade", ""), start, end, report_date, cur, prev, root, report_dir)
    base_data = {
        "ok": True,
        "student": student,
        "period": {"start": start.isoformat(), "end": end.isoformat()},
        "report_date": report_date.isoformat(),
        "total": cur["total"],
        "previous_total": prev["total"],
        "topics": cur["topic_rows"],
        "causes": cur["causes"],
    }

    if not args.write:
        if args.json:
            data = dict(base_data)
            data["written"] = False
            data["report_markdown"] = text if args.preview else None
            print_json(data)
        else:
            print(text)
        return 0

    path = report_dir / f"周报_{report_date.isoformat()}.md"
    if path.exists() and not args.force:
        print(f"周报已存在：{path}。要覆盖请加 --force。", file=sys.stderr)
        return 4
    atomic_write(path, text)
    data = dict(base_data)
    data["path"] = str(path)
    data["written"] = True
    if args.json:
        print_json(data)
    else:
        print(f"已生成周报：{path}")
        print(f"本周 {cur['total']} 道，上周 {prev['total']} 道。")
        print("提醒：周报里的“学情判断/下周建议”还需要 agent 结合课堂观察补写。")
    return 0


def aggregate(cards):
    by_topic = defaultdict(list)
    by_month = defaultdict(list)
    for c in cards:
        by_topic[c["topic"]].append(c)
        by_month[c["date_str"][:7]].append(c)
    topics = []
    for topic, arr in by_topic.items():
        causes = Counter(x["cause"] for x in arr)
        topics.append(
            {
                "topic_id": arr[0]["topic_id"],
                "topic": topic,
                "count": len(arr),
                "main_cause": causes.most_common(1)[0][0] if causes else "",
                "causes": dict(causes),
                "points": sorted({x["point"] for x in arr if x["point"] and x["point"] != "待选"}),
            }
        )
    topics.sort(key=lambda x: (-x["count"], x["topic"]))
    causes = [{"name": k, "count": v} for k, v in count_by(cards, "cause").most_common()]
    months = []
    for month in sorted(by_month):
        arr = by_month[month]
        months.append(
            {
                "month": month,
                "count": len(arr),
                "topics": dict(count_by(arr, "topic").most_common(5)),
                "causes": dict(count_by(arr, "cause").most_common(5)),
            }
        )
    days = sorted({c["date"] for c in cards})
    return {
        "total": len(cards),
        "range": {"start": days[0].isoformat() if days else "", "end": days[-1].isoformat() if days else ""},
        "topics": topics,
        "causes": causes,
        "months": months,
        "difficulty": dict(count_by(cards, "difficulty")),
        "status": dict(count_by(cards, "status")),
        "by_day": dict(sorted(count_by(cards, "date_str").items())),
    }


def render_profile_summary(student, data):
    lines = [f"# {student} · 学情数据摘要", "", f"> 范围：{data['range']['start'] or '—'} ~ {data['range']['end'] or '—'} ｜ 共 {data['total']} 道", ""]
    if not data["total"]:
        lines.append("还没有足够的错题数据。先积累 5–10 道，再看趋势。")
        return "\n".join(lines) + "\n"
    lines.append("## 专题 Top")
    lines.append("")
    lines.append("| 专题 | 题数 | 主要错因 |")
    lines.append("|---|---:|---|")
    for t in data["topics"][:10]:
        lines.append(f"| {t['topic']} | {t['count']} | {t['main_cause']} |")
    lines.append("")
    lines.append("## 错因结构")
    lines.append("")
    lines.append("| 错因 | 次数 |")
    lines.append("|---|---:|")
    for c in data["causes"]:
        lines.append(f"| {c['name']} | {c['count']} |")
    lines.append("")
    lines.append("## 按月变化")
    lines.append("")
    lines.append("| 月份 | 题数 | 主要专题 | 主要错因 |")
    lines.append("|---|---:|---|---|")
    for m in data["months"]:
        t = "、".join(f"{k} {v}" for k, v in list(m["topics"].items())[:3]) or "—"
        c = "、".join(f"{k} {v}" for k, v in list(m["causes"].items())[:3]) or "—"
        lines.append(f"| {m['month']} | {m['count']} | {t} | {c} |")
    lines.append("")
    lines.append("> 这些只是数据，不是结论。写学生画像时，要结合课堂观察，并注明“样本少，待验证”。")
    return "\n".join(lines).rstrip() + "\n"


def cmd_stats(args):
    cfg = load_config()
    if not cfg:
        print("还没有建库", file=sys.stderr)
        return 2
    root = root_from_config(cfg)
    if not root or not root.exists():
        print("数据目录不存在", file=sys.stderr)
        return 2
    try:
        stu = resolve_student(args, cfg)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    cards = load_cards(root, stu["name"])
    if args.date_from:
        start = parse_date(args.date_from)
        cards = [c for c in cards if c["date"] >= start]
    if args.date_to:
        end = parse_date(args.date_to)
        cards = [c for c in cards if c["date"] <= end]
    data = aggregate(cards)
    data["student"] = stu["name"]
    data["grade"] = stu.get("grade", "")
    if args.json:
        print_json({"ok": True, "data": data})
    else:
        print(render_profile_summary(stu["name"], data))
    return 0


def cmd_profile(args):
    cfg = load_config()
    if not cfg:
        print("还没有建库", file=sys.stderr)
        return 2
    root = root_from_config(cfg)
    if not root or not root.exists():
        print("数据目录不存在", file=sys.stderr)
        return 2
    try:
        stu = resolve_student(args, cfg)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    cards = load_cards(root, stu["name"])
    data = aggregate(cards)
    data["student"] = stu["name"]
    data["grade"] = stu.get("grade", "")
    data["generated_at"] = datetime.now().astimezone().isoformat(timespec="seconds")
    summary_md = render_profile_summary(stu["name"], data)

    sdir = student_path(root, stu, cfg)
    out = sdir / "学情" / "学情数据.json"
    if args.write:
        write_json(out, data)
        (sdir / "学情").mkdir(parents=True, exist_ok=True)
        (sdir / "学情" / "学情数据摘要.md").write_text(summary_md, encoding="utf-8", newline="\n")
    if args.json:
        print_json({"ok": True, "data": data, "written": bool(args.write), "path": str(out) if args.write else None})
    else:
        print(summary_md)
        if args.write:
            print(f"\n已写入：{out}")
    return 0


def main():
    ensure_stdout()
    parser = argparse.ArgumentParser(description="周报与学情统计")
    sub = parser.add_subparsers(dest="command")

    p = sub.add_parser("weekly", help="生成一周学情周报")
    p.add_argument("--student", default="")
    p.add_argument("--week", default="", help="这一周内任意一天 YYYY-MM-DD；默认本周")
    p.add_argument("--from", dest="date_from", default="")
    p.add_argument("--to", dest="date_to", default="")
    p.add_argument("--report-date", default="")
    p.add_argument("--write", action="store_true", help="写入学生日期文件夹")
    p.add_argument("--force", action="store_true")
    p.add_argument("--preview", action="store_true", help="打印完整 md")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_weekly)

    p = sub.add_parser("stats", help="统计某段时间")
    p.add_argument("--student", default="")
    p.add_argument("--from", dest="date_from", default="")
    p.add_argument("--to", dest="date_to", default="")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_stats)

    p = sub.add_parser("profile", help="生成学生画像数据")
    p.add_argument("--student", default="")
    p.add_argument("--write", action="store_true")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_profile)

    args = parser.parse_args()
    if not args.command:
        parser.print_help()
        return 1
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
