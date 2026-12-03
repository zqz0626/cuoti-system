# -*- coding: utf-8 -*-
"""把技能包安装到某个 skills 目录。

用法：
  python scripts/install.py --dest "$env:DSH_PROFILE_DIR\\.dsh\\skills"
  python scripts/install.py --dest ~/.claude/skills
  python scripts/install.py --dest ... --force   # 覆盖前会备份
"""
import argparse
import os
import shutil
import sys
from datetime import datetime
from pathlib import Path

from common import PACKAGE_DIR, ensure_stdout


def default_dest():
    profile = os.environ.get("DSH_PROFILE_DIR")
    if profile:
        return Path(profile) / ".dsh" / "skills"
    home = Path.home()
    candidate = home / ".dsh" / "profiles" / "desktop" / ".dsh" / "skills"
    if candidate.exists():
        return candidate
    return home / ".dsh" / "skills"


def ignore(_dir, names):
    skip = {"__pycache__", "_test", ".git", ".idea", ".vscode"}
    return [n for n in names if n in skip or n.endswith(".pyc") or n.endswith(".zip")]


def main():
    ensure_stdout()
    parser = argparse.ArgumentParser(description="安装初中数学错题系统 skill")
    parser.add_argument("--dest", default="", help="skills 目录（不是 skill 子目录）")
    parser.add_argument("--force", action="store_true", help="覆盖已有安装，先备份")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    dest_root = Path(os.path.expanduser(args.dest)) if args.dest else default_dest()
    dest = dest_root / "cuoti-system"
    src = PACKAGE_DIR.resolve()
    if src == dest.resolve():
        print("源目录和目标目录相同，不用安装。", file=sys.stderr)
        return 2
    if not (src / "SKILL.md").exists():
        print(f"源目录不像技能包（缺 SKILL.md）：{src}", file=sys.stderr)
        return 2

    print(f"技能包：{src}")
    print(f"目标：{dest}")
    if args.dry_run:
        return 0

    dest_root.mkdir(parents=True, exist_ok=True)
    if dest.exists():
        if not args.force:
            print(f"目标已存在：{dest}\n要覆盖请加 --force（会先备份）。", file=sys.stderr)
            return 4
        backup = dest.with_name(dest.name + ".bak-" + datetime.now().strftime("%Y%m%d-%H%M%S"))
        dest.rename(backup)
        print(f"已备份旧版本：{backup}")

    shutil.copytree(str(src), str(dest), ignore=ignore)
    print(f"已安装：{dest}")
    print("下一步：新开一个会话，说“帮我建初中数学错题系统”。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
