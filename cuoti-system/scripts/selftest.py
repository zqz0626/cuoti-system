# -*- coding: utf-8 -*-
"""错题系统一键自测。

在系统临时目录里建隔离的库，不会碰真实学生数据。

覆盖：
  none 布局：建库、建卡、校验、索引、同类题、周报、画像、升学
  class 布局：建库、换班移动
  grade 布局：建库、升学移动

用法：
  python scripts/selftest.py
  python scripts/selftest.py --keep      # 保留临时目录，方便排查
"""
import argparse
import json
import os
import shutil
import subprocess
import sys

try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass
import tempfile
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
PY = sys.executable


class TestFailure(Exception):
    pass


def run(args, home, expect=0):
    cmd = [PY, str(SCRIPT_DIR / args[0])] + [str(x) for x in args[1:]]
    env = os.environ.copy()
    env["CUOTI_HOME"] = str(home)
    env["PYTHONIOENCODING"] = "utf-8"
    proc = subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
    )
    if proc.returncode != expect:
        raise TestFailure(
            f"命令失败（期望 {expect}，实际 {proc.returncode}）：{' '.join(cmd)}\n"
            f"STDOUT:\n{proc.stdout[-2000:]}\nSTDERR:\n{proc.stderr[-2000:]}"
        )
    return proc


def run_json(args, home, expect=0):
    proc = run(args + ["--json"], home, expect=expect)
    text = proc.stdout.strip()
    if not text:
        raise TestFailure(f"命令没有 JSON 输出：{' '.join(args)}")
    try:
        return json.loads(text)
    except json.JSONDecodeError as exc:
        raise TestFailure(f"JSON 解析失败：{exc}\n输出：{text[-2000:]}")


def require(condition, message):
    if not condition:
        raise TestFailure(message)


def fill_card(path):
    text = path.read_text(encoding="utf-8")
    end = text.find("\n---", 3)
    require(end != -1, "错题卡 frontmatter 不完整")
    head = text[: end + 4].replace("status: 待分析", "status: 已分析")
    body = """# 全等三角形 · 2026-06-20 · 第1题

## 原题

如图，点 B、E、C、F 在同一条直线上，AB=DE，AC=DF，BE=CF。
求证：△ABC≌△DEF。

**我的答案：** 由 BE=CF 得 BC=EF，又 AB=DE，AC=DF，所以 △ABC≌△DEF（SSS）。

**正确答案：** 先由 BE=CF 得 BE+EC=CF+EC，即 BC=EF，再用 SSS 证明。

## 错因

把 BE=CF 直接当成了 BC=EF，跳过了两边同时加 EC 这一步，导致条件链不成立。
深层原因是没有逐条核对对应边，看到两组线段相等就急着下结论。

## 易错点

- 看到 BE=CF 就直接写 BC=EF，忽略公共线段 EC；应先写 BE+EC=CF+EC。
- 全等判定要逐条核对对应，不能只凭图形像。
- 证明题每一步都要有依据，不能跳步。

## 解题过程

**思路：** 先把 BE=CF 转化成 BC=EF，再凑齐三组对应边。

1. 因为 BE=CF，两边同时加上 EC，得 BE+EC=CF+EC，即 BC=EF。
2. 在 △ABC 和 △DEF 中：AB=DE，AC=DF，BC=EF。
3. 所以 △ABC≌△DEF（SSS）。

**答案：** △ABC≌△DEF，依据是 SSS。

## 总结

- 识别信号：共线线段相等，要求证全等，先想加公共线段。
- 通法：转化线段 → 凑判定条件 → 写依据。
- 检查点：三组边是否对应，每一步是否有依据。
- 下次遇到：先画图标条件，再写“因为……所以……”。
"""
    path.write_text(head + "\n\n" + body, encoding="utf-8", newline="\n")


def init_library(base, home, student, grade, extra=None):
    base.mkdir(parents=True, exist_ok=True)
    args = [
        "setup.py",
        "init",
        "--base",
        str(base),
        "--folder",
        "错题系统",
        "--student",
        student,
        "--grade",
        grade,
    ]
    args += extra or []
    data = run_json(args, home)
    require(data.get("ok"), f"建库失败：{data}")
    root = Path(data["root"])
    require((root / "_系统" / "标准" / "难度标定.md").is_file(), "难度标定.md 没有复制到数据目录")
    return root


def test_none(tmp):
    print("• none 布局：建库 → 建卡 → 校验 → 索引 → 同类题 → 周报 → 画像 → 升学")
    base = tmp / "none"
    home = tmp / "home-none"
    root = init_library(base, home, "张三", "八上", ["--group-by", "none"])

    card_data = run_json(
        ["new_card.py", "--student", "张三", "--topic", "B05", "--point", "SAS", "--cause", "C02", "--date", "2026-06-20", "--difficulty", "中"],
        home,
    )
    require(card_data.get("ok"), f"建卡失败：{card_data}")
    card = Path(card_data["path"])
    require(card.is_file(), f"卡片不存在：{card}")
    fill_card(card)

    verified = run_json(["verify.py", str(card)], home)
    require(verified.get("ok"), f"校验失败：{verified}")
    require(verified.get("checked") == 1, "校验数量不是 1")

    index1 = run_json(["index.py", "build"], home)
    require(index1.get("count") == 1, "索引数量不是 1")

    sim = run_json(
        [
            "similar.py", "new",
            "--student", "张三",
            "--card", str(card),
            "--count", "2",
            "--mode", "web",
            "--queries", "八上 全等三角形 SAS 证明题",
        ],
        home,
    )
    require(sim.get("ok"), f"同类题生成失败：{sim}")
    similar_path = Path(sim["path"])
    require(similar_path.is_file(), "同类题文件不存在")
    require("## 同类题" in card.read_text(encoding="utf-8"), "原卡没有同类题链接")

    index2 = run_json(["index.py", "build"], home)
    require(index2.get("count") == 1, "同类题被误算进错题索引")
    verified2 = run_json(["verify.py", "--student", "张三"], home)
    require(verified2.get("checked") == 1, "verify 把同类题当成了错题卡")

    weekly = run_json(["report.py", "weekly", "--student", "张三", "--week", "2026-06-20", "--write"], home)
    require(weekly.get("written") is True, f"周报未写入：{weekly}")
    require(Path(weekly["path"]).is_file(), "周报文件不存在")

    profile = run_json(["report.py", "profile", "--student", "张三", "--write"], home)
    require(profile.get("written") is True, "画像数据未写入")
    require(profile["data"]["total"] == 1, "画像总错题数不是 1")

    grade = run_json(["setup.py", "set-grade", "--student", "张三", "--grade", "九上"], home)
    require(grade.get("changed") is True, "升学没有变更年级")
    status = run_json(["setup.py", "status"], home)
    require(status["students"][0]["grade"] == "九上", "状态里的年级没有更新")

    dry = run_json(
        ["new_card.py", "--student", "张三", "--topic", "A11", "--point", "公式法", "--cause", "C06", "--date", "2026-11-28", "--difficulty", "中", "--dry-run"],
        home,
    )
    require(dry.get("ok") and dry.get("grade") == "九上", "升学后 A11 没有按九上放行")
    require(card.is_file(), "none 布局升学不应移动学生文件夹")
    require((home / "config.json").is_file(), "配置没有写到 CUOTI_HOME")


def test_class(tmp):
    print("• class 布局：建库 → 换班移动 → 升学不移动")
    base = tmp / "class"
    home = tmp / "home-class"
    root = init_library(
        base,
        home,
        "李四",
        "七下",
        ["--group-by", "class", "--class-name", "初二(3)班"],
    )
    old = root / "初二(3)班" / "李四"
    require(old.is_dir(), "class 布局学生目录不对")

    moved = run_json(["setup.py", "set-group", "--student", "李四", "--group", "初三(1)班"], home)
    require(moved.get("moved") is True, "换班没有移动文件夹")
    new = root / "初三(1)班" / "李四"
    require(new.is_dir(), "换班后新目录不存在")
    require(not old.exists(), "换班后旧目录还在")

    grade = run_json(["setup.py", "set-grade", "--student", "李四", "--grade", "八上"], home)
    require(grade.get("changed") is True, "class 布局改年级失败")
    require(grade.get("moved") is False, "class 布局改年级不应移动文件夹")
    require(new.is_dir(), "class 布局改年级后学生目录丢了")


def test_grade(tmp):
    print("• grade 布局：建库 → 升学移动 → 新题按新年级")
    base = tmp / "grade"
    home = tmp / "home-grade"
    root = init_library(base, home, "王五", "八上", ["--group-by", "grade"])
    old = root / "八上" / "王五"
    require(old.is_dir(), "grade 布局学生目录不对")

    card_data = run_json(
        ["new_card.py", "--student", "王五", "--topic", "B05", "--point", "SAS", "--cause", "C02", "--date", "2026-06-20", "--difficulty", "中"],
        home,
    )
    card = Path(card_data["path"])
    require("/八上/王五/" in card.as_posix(), "grade 布局卡片不在八上目录")

    grade = run_json(["setup.py", "set-grade", "--student", "王五", "--grade", "九上"], home)
    require(grade.get("moved") is True, "grade 布局升学没有移动文件夹")
    new = root / "九上" / "王五"
    require(new.is_dir(), "升学后新年级目录不存在")
    require(not old.exists(), "升学后旧年级目录还在")
    moved_card = new / "2026-06-20" / card.name
    require(moved_card.is_file(), "旧错题卡没有跟着学生文件夹移动")
    require("grade: 八上" in moved_card.read_text(encoding="utf-8"), "旧卡的做题年级被改掉了")

    dry = run_json(
        ["new_card.py", "--student", "王五", "--topic", "A11", "--point", "公式法", "--cause", "C06", "--date", "2026-11-28", "--difficulty", "中", "--dry-run"],
        home,
    )
    require(dry.get("ok") and dry.get("grade") == "九上", "升学后新题没有用九上")
    require("/九上/王五/" in Path(dry.get("path", "")).as_posix(), "升学后新题路径不在九上")


def main():
    parser = argparse.ArgumentParser(description="错题系统自测")
    parser.add_argument("--keep", action="store_true", help="保留临时目录")
    args = parser.parse_args()

    tmp = Path(tempfile.mkdtemp(prefix="cuoti-selftest-"))
    print(f"临时目录：{tmp}")
    try:
        test_none(tmp)
        test_class(tmp)
        test_grade(tmp)
    except TestFailure as exc:
        print(f"\n❌ 自测失败：{exc}")
        if args.keep:
            print(f"临时目录已保留：{tmp}")
        else:
            shutil.rmtree(tmp, ignore_errors=True)
        return 1
    except Exception as exc:
        print(f"\n❌ 自测异常：{type(exc).__name__}: {exc}")
        if args.keep:
            print(f"临时目录已保留：{tmp}")
        else:
            shutil.rmtree(tmp, ignore_errors=True)
        return 1

    print("\n✅ 全部通过：none / class / grade 三种布局；建卡、校验、索引、同类题、周报、画像、升学/换班。")
    if args.keep:
        print(f"临时目录已保留：{tmp}")
    else:
        shutil.rmtree(tmp, ignore_errors=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
