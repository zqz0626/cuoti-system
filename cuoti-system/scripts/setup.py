# -*- coding: utf-8 -*-
"""初中数学错题系统 - 建库、配置、体检、同步。

所有“扫盘、建文件夹、写配置”的动作都在这个脚本里完成。
agent 不需要自己写 PowerShell / Python 代码来建目录。

常用：
  python setup.py scan --json
  python setup.py init --base "D:\\" --folder "错题系统" --student "张三" --grade "八上" --json
  python setup.py status --json
  python setup.py add-student --name "李四" --grade "七下" --json
  python setup.py set-grade --student "张三" --grade "九上" --json
  python setup.py set-group --student "张三" --group "初三(1)班" --json
  python setup.py doctor
"""
import argparse
import ctypes
import json
import os
import platform
import re
import shutil
import string
import subprocess
import sys
import tempfile
from datetime import datetime
from pathlib import Path

from common import (
    ASSETS_DIR,
    CONFIG_PATH,
    PACKAGE_DIR,
    SCRIPT_DIR,
    SKILL_VERSION,
    STANDARDS_ASSETS,
    TEMPLATES_ASSETS,
    WORKFLOWS_ASSETS,
    allowed_topics,
    atomic_write,
    config_exists,
    ensure_stdout,
    fill_template,
    find_student,
    grade_index,
    load_config,
    load_taxonomy,
    now_iso,
    print_json,
    read_json,
    read_template,
    root_from_config,
    safe_component,
    save_config,
    student_path,
    students,
    today_str,
    write_json,
)


def _human_gb(n):
    return round(n / (1024 ** 3), 1)


def _write_test(path):
    path = Path(path)
    try:
        path.mkdir(parents=True, exist_ok=True)
        fd, name = tempfile.mkstemp(prefix=".cuoti_write_", dir=str(path))
        os.close(fd)
        os.unlink(name)
        return True
    except OSError:
        return False


def _windows_drives():
    result = []
    try:
        mask = ctypes.windll.kernel32.GetLogicalDrives()
        for i, letter in enumerate(string.ascii_uppercase):
            if not (mask >> i) & 1:
                continue
            root = f"{letter}:\\"
            # 先问类型，再碰盘符：断开的网络盘/空读卡器可能在 exists() 上卡很久。
            dtype = ctypes.windll.kernel32.GetDriveTypeW(ctypes.c_wchar_p(root))
            if dtype != 3:
                continue
            try:
                usage = shutil.disk_usage(root)
                free = usage.free
            except OSError:
                free = 0
            result.append(
                {
                    "root": root,
                    "letter": letter,
                    "type": "fixed",
                    "free_gb": _human_gb(free),
                    "writable": os.access(root, os.W_OK),
                }
            )
    except Exception:
        pass
    return result


def _fallback_drives():
    roots = ["/"]
    home = Path.home()
    for name in ("Documents", "Desktop", "OneDrive"):
        p = home / name
        if p.exists():
            roots.append(str(p))
    return [
        {"root": r, "letter": "", "type": "fixed", "free_gb": _human_gb(shutil.disk_usage(r).free), "writable": os.access(r, os.W_OK)}
        for r in roots
    ]


def scan_data():
    tax = _try_taxonomy()
    folder_names = tax.get("folder_names") if tax else None
    if not folder_names:
        folder_names = [
            {"name": "错题系统", "recommended": True, "note": "最直白，和本技能同名"},
            {"name": "数学错题本", "recommended": False, "note": "更像学生用的本子"},
            {"name": "学生错题档案", "recommended": False, "note": "适合机构归档多个学生"},
        ]

    drives = _windows_drives() if os.name == "nt" else _fallback_drives()
    home = Path.home()
    docs = home / "Documents"
    desktop = home / "Desktop"
    onedrive = Path(os.environ.get("OneDrive", str(home / "OneDrive")))
    common_dirs = []
    for label, p, note in (
        ("文稿（Documents）", docs, "系统默认文档目录，稳"),
        ("OneDrive", onedrive, "会同步到云端；学生隐私敏感时慎用"),
        ("桌面", desktop, "最方便找，但容易被误删"),
    ):
        if p.exists():
            common_dirs.append(
                {
                    "root": str(p),
                    "label": label,
                    "type": "folder",
                    "free_gb": _human_gb(shutil.disk_usage(str(p)).free),
                    "writable": os.access(str(p), os.W_OK),
                    "note": note,
                }
            )

    candidates = []
    seen = set()

    def add_candidate(base, label, kind, note, free_gb, writable):
        key = str(Path(base).resolve()).lower()
        if key in seen:
            return
        seen.add(key)
        candidates.append(
            {
                "base": str(Path(base)),
                "label": label,
                "kind": kind,
                "free_gb": free_gb,
                "writable": writable,
                "note": note,
            }
        )

    # 非 C 盘优先；再 Documents / OneDrive / 桌面；最后 C 盘根目录
    fixed = [d for d in drives if d["type"] == "fixed"]
    non_c = sorted([d for d in fixed if d["letter"] != "C"], key=lambda d: (-d["free_gb"], d["letter"]))
    c_drive = [d for d in fixed if d["letter"] == "C"]
    removable = [d for d in drives if d["type"] == "removable"]

    for d in non_c:
        add_candidate(d["root"], f"{d['letter']} 盘根目录", "drive", "空间大、路径短；建议放这里", d["free_gb"], d["writable"])
    for d in removable:
        add_candidate(d["root"], f"{d['letter']} 盘（可移动盘）", "drive", "U 盘/移动硬盘；注意别随手拔掉", d["free_gb"], d["writable"])
    for d in common_dirs:
        add_candidate(d["root"], d["label"], "folder", d.get("note", ""), d["free_gb"], d["writable"])
    for d in c_drive:
        add_candidate(d["root"], "C 盘根目录", "drive", "系统盘，不建议把学生资料放这里", d["free_gb"], d["writable"])

    # 推荐：第一个可写、空间 >= 2GB 的非 C 盘；否则第一个可写目录
    recommended = None
    for c in candidates:
        if c["writable"] and c["kind"] == "drive" and not c["base"].lower().startswith("c:"):
            if c["free_gb"] >= 2:
                recommended = c["base"]
                break
    if recommended is None:
        for c in candidates:
            if c["writable"]:
                recommended = c["base"]
                break

    for i, c in enumerate(candidates, 1):
        c["id"] = f"L{i}"
        c["recommended"] = (c["base"] == recommended)

    existing = []
    for c in candidates:
        for fn in folder_names:
            root = Path(c["base"]) / fn["name"]
            marker = root / "_系统" / "配置.json"
            if marker.exists() or (root / "_系统").is_dir():
                existing.append(
                    {
                        "label": f"使用已有：{root}",
                        "base": c["base"],
                        "folder": fn["name"],
                        "root": str(root),
                        "valid": marker.exists(),
                    }
                )

    return {
        "platform": platform.system(),
        "drives": drives,
        "candidates": candidates[:8],
        "folder_names": folder_names,
        "existing": existing,
        "config_path": str(CONFIG_PATH),
        "note": "这里只列盘符和常用目录，不会翻看你的个人文件。选一个位置后，再用 init 建库。",
    }


def _try_taxonomy():
    try:
        return load_taxonomy()
    except Exception:
        return None


def check_path(base, folder):
    base = Path(os.path.expanduser(str(base)))
    if not str(base):
        raise ValueError("位置不能为空")
    if not base.is_absolute():
        raise ValueError("位置必须是绝对路径，例如 D:\\ 或 C:\\Users\\你的名字\\Documents")
    if not base.exists():
        raise ValueError(f"位置不存在：{base}")
    if not base.is_dir():
        raise ValueError(f"这不是文件夹：{base}")
    folder = safe_component(folder, "文件夹名")

    if base.name == folder:
        root = base
        parent = base.parent
    else:
        root = base / folder
        parent = base

    if not _write_test(parent):
        raise ValueError(f"没有写入权限：{parent}")

    if root.exists() and not root.is_dir():
        raise ValueError(f"同名文件已存在，不能建文件夹：{root}")
    if not root.exists():
        state = "new"
    elif not any(root.iterdir()):
        state = "empty"
    elif (root / "_系统").is_dir():
        state = "existing_system"
    else:
        state = "nonempty"

    return {
        "ok": True,
        "base": str(base),
        "folder": folder,
        "root": str(root),
        "state": state,
        "writable": True,
        "has_system": (root / "_系统").is_dir(),
        "has_config": (root / "_系统" / "配置.json").exists(),
    }


def _copy_missing(src_dir, dst_dir, overwrite=False):
    src_dir = Path(src_dir)
    dst_dir = Path(dst_dir)
    copied = []
    skipped = []
    if not src_dir.exists():
        return copied, skipped
    dst_dir.mkdir(parents=True, exist_ok=True)
    for src in sorted(src_dir.iterdir()):
        if not src.is_file():
            continue
        dst = dst_dir / src.name
        if dst.exists() and not overwrite:
            skipped.append(dst.name)
            continue
        shutil.copy2(str(src), str(dst))
        copied.append(dst.name)
    return copied, skipped


def _render_standards(root):
    tax_path = Path(root) / "_系统" / "标准" / "taxonomy.json"
    out_dir = Path(root) / "_系统" / "标准"
    script = SCRIPT_DIR / "render_standards.py"
    proc = subprocess.run(
        [sys.executable, str(script), "--taxonomy", str(tax_path), "--out", str(out_dir)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    return proc.returncode == 0, (proc.stdout or "") + (proc.stderr or "")


def _write_student_profile(root, name, grade, class_name="", edition="人教版", group=""):
    sdir = Path(root) / group / name if group else Path(root) / name
    sdir.mkdir(parents=True, exist_ok=True)
    (sdir / "学情").mkdir(exist_ok=True)
    profile = sdir / "学生档案.md"
    if not profile.exists():
        text = read_template("学生档案.md")
        text = fill_template(
            text,
            {
                "student": name,
                "grade": grade,
                "group": group or "未分组",
                "class_name": class_name or "未填写",
                "edition": edition or "人教版",
                "created_at": today_str(),
            },
        )
        atomic_write(profile, text)
    return sdir


def _update_student_profile_grade(profile_path, old_grade, new_grade, note=""):
    """把学生档案里的当前年级改成新年级，并在“年级变更”表里追加一行。"""
    profile_path = Path(profile_path)
    if not profile_path.exists():
        return False
    text = profile_path.read_text(encoding="utf-8")
    if "当前年级：" not in text:
        text = text.replace(
            "## 基本信息",
            f"> 当前年级：{new_grade} ｜ 升学后发 `/错题 学生 姓名 新年级`，旧错题卡保留原年级\n\n## 基本信息",
            1,
        )
    else:
        text = re.sub(r"当前年级：[^｜\n]+", f"当前年级：{new_grade} ", text, count=1)
    text = re.sub(r"^- 年级：.*$", f"- 年级：{new_grade}", text, count=1, flags=re.M)
    row = f"| {today_str()} | {old_grade or '—'} | {new_grade} | {note or '调整'} |"
    marker = "## 年级变更"
    if marker in text:
        idx = text.index(marker)
        end = text.find("\n## ", idx + len(marker))
        section = text[idx:end] if end != -1 else text[idx:]
        section = section.rstrip() + "\n" + row + "\n"
        text = text[:idx] + section + (text[end:] if end != -1 else "")
    else:
        text = text.rstrip() + (
            "\n\n## 年级变更\n\n| 日期 | 原年级 | 新年级 | 说明 |\n|---|---|---|---|\n"
            + row
            + "\n"
        )
    atomic_write(profile_path, text)
    return True


def _resolve_group(group_by, grade, class_name="", explicit=""):
    if group_by == "grade":
        return grade
    if group_by == "class":
        value = explicit or (class_name or "").strip()
        return safe_component(value, "分组名") if value else ""
    return ""


def _remove_empty_dir(path):
    try:
        path = Path(path)
        if path.is_dir() and not any(path.iterdir()):
            path.rmdir()
    except OSError:
        pass


def _update_student_profile_group(profile_path, new_group):
    profile_path = Path(profile_path)
    if not profile_path.exists():
        return False
    text = profile_path.read_text(encoding="utf-8")
    if "- 分组：" in text:
        text = re.sub(r"^- 分组：.*$", f"- 分组：{new_group or '未分组'}", text, count=1, flags=re.M)
    else:
        text = re.sub(
            r"^- 年级：.*$",
            lambda m: m.group(0) + f"\n- 分组：{new_group or '未分组'}",
            text,
            count=1,
            flags=re.M,
        )
    atomic_write(profile_path, text)
    return True


def _merge_student(cfg, name, grade, class_name="", group=""):
    arr = cfg.setdefault("students", [])
    for s in arr:
        if s.get("name") == name:
            if grade and not s.get("grade"):
                s["grade"] = grade
            if class_name and not s.get("class_name"):
                s["class_name"] = class_name
            if group and not s.get("group"):
                s["group"] = group
            return s, False
    item = {
        "name": name,
        "grade": grade,
        "class_name": class_name or "",
        "group": group or "",
        "created_at": now_iso(),
    }
    arr.append(item)
    return item, True


def cmd_scan(args):
    data = scan_data()
    if args.json:
        print_json(data)
    else:
        print("可选位置：")
        for c in data["candidates"]:
            mark = "★" if c["recommended"] else " "
            space = f"{c['free_gb']} GB 可用" if c["free_gb"] else "空间未知"
            w = "可写" if c["writable"] else "不可写"
            print(f" {mark} [{c['id']}] {c['label']}  {c['base']}  （{space}，{w}）")
        print("\n文件夹名：")
        for f in data["folder_names"]:
            print(f" - {f['name']}" + ("（推荐）" if f.get("recommended") else ""))
        if data["existing"]:
            print("\n发现已有错题系统：")
            for e in data["existing"]:
                print(f" - {e['root']}（{'有效' if e['valid'] else '缺少配置'}）")
    return 0


def cmd_check_path(args):
    try:
        data = check_path(args.base, args.folder)
    except ValueError as exc:
        if args.json:
            print_json({"ok": False, "error": str(exc)})
        else:
            print(f"不可用：{exc}", file=sys.stderr)
        return 2
    if args.json:
        print_json(data)
    else:
        print(f"位置可用：{data['root']}（{data['state']}）")
    return 0


def cmd_init(args):
    try:
        plan = check_path(args.base, args.folder)
    except ValueError as exc:
        if args.json:
            print_json({"ok": False, "error": str(exc)})
        else:
            print(f"建库失败：{exc}", file=sys.stderr)
        return 2

    root = Path(plan["root"])
    if plan["state"] == "existing_system" and not args.use_existing:
        msg = f"这个位置已经有错题系统：{root}。如果要用它，请加 --use-existing；否则换一个文件夹名。"
        if args.json:
            print_json({"ok": False, "error": msg, "state": plan["state"], "root": str(root)})
        else:
            print(msg, file=sys.stderr)
        return 4
    if plan["state"] == "nonempty" and not args.use_existing:
        msg = f"文件夹已存在且不是空的：{root}。为了不覆盖资料，请换一个文件夹名，或确认后用 --use-existing。"
        if args.json:
            print_json({"ok": False, "error": msg, "state": plan["state"], "root": str(root)})
        else:
            print(msg, file=sys.stderr)
        return 4

    existing_cfg = read_json(root / "_系统" / "配置.json") if (root / "_系统" / "配置.json").exists() else {}
    if not isinstance(existing_cfg, dict):
        existing_cfg = {}
    requested_group_by = args.group_by or ""
    if existing_cfg:
        group_by = existing_cfg.get("group_by") or "none"
        if requested_group_by and requested_group_by != group_by:
            msg = f"已有库的分层方式是 {group_by}，不能在建库时直接改成 {requested_group_by}；用 set-group 逐个调整。"
            if args.json:
                print_json({"ok": False, "error": msg})
            else:
                print(msg, file=sys.stderr)
            return 4
    else:
        group_by = requested_group_by or ("class" if args.group else "none")
    if group_by not in ("none", "grade", "class"):
        msg = "group-by 只能是 none / grade / class"
        if args.json:
            print_json({"ok": False, "error": msg})
        else:
            print(msg, file=sys.stderr)
        return 2

    student = (args.student or "").strip()
    student_group = ""
    if student:
        try:
            student = safe_component(student, "学生姓名")
        except ValueError as exc:
            if args.json:
                print_json({"ok": False, "error": str(exc)})
            else:
                print(str(exc), file=sys.stderr)
            return 2
        if args.grade not in ["七上", "七下", "八上", "八下", "九上", "九下"]:
            msg = "年级必须是：七上、七下、八上、八下、九上、九下"
            if args.json:
                print_json({"ok": False, "error": msg})
            else:
                print(msg, file=sys.stderr)
            return 2
        student_group = _resolve_group(group_by, args.grade, args.class_name, args.group)
        if group_by == "class" and not student_group:
            msg = "按班级分层需要班级名：请加 --class-name 或 --group"
            if args.json:
                print_json({"ok": False, "error": msg})
            else:
                print(msg, file=sys.stderr)
            return 2

    if args.dry_run:
        data = {
            "ok": True,
            "dry_run": True,
            "root": str(root),
            "student": student,
            "grade": args.grade,
            "group_by": group_by,
            "group": student_group,
            "state": plan["state"],
        }
        print_json(data) if args.json else print(json.dumps(data, ensure_ascii=False, indent=2))
        return 0

    root.mkdir(parents=True, exist_ok=True)
    for sub in ("_系统/标准", "_系统/技能", "_系统/模板", "_系统/_索引"):
        (root / sub).mkdir(parents=True, exist_ok=True)

    is_new = plan["state"] in ("new", "empty")
    copied, skipped = _copy_missing(STANDARDS_ASSETS, root / "_系统" / "标准")
    _copy_missing(WORKFLOWS_ASSETS, root / "_系统" / "技能")
    _copy_missing(TEMPLATES_ASSETS, root / "_系统" / "模板")

    # 首次建库：用刚复制的大纲渲染；已有库：不覆盖老师改过的标准文档
    if is_new or args.refresh_standards:
        ok, output = _render_standards(root)
        if not ok:
            print("标准文档渲染失败（不阻断建库）：\n" + output, file=sys.stderr)

    manual = STANDARDS_ASSETS / "使用手册.md"
    if manual.exists() and not (root / "使用说明.md").exists():
        shutil.copy2(str(manual), str(root / "使用说明.md"))

    cfg = dict(existing_cfg)
    cfg["root"] = str(root)
    cfg["folder"] = plan["folder"]
    cfg["group_by"] = group_by
    cfg["edition"] = args.edition or cfg.get("edition") or "人教版"
    cfg.setdefault("created_at", now_iso())
    cfg.setdefault("students", [])
    cfg.setdefault("report", {"enabled": False, "weekday": "SU", "time": "20:00"})

    student_info = None
    if student:
        _merge_student(cfg, student, args.grade or "八上", args.class_name or "", student_group)
        _write_student_profile(
            root,
            student,
            args.grade or "八上",
            args.class_name or "",
            args.edition or "人教版",
            student_group,
        )
        cfg["default_student"] = student
        student_info = {"name": student, "grade": args.grade or "八上", "group": student_group}

    save_config(cfg)

    data = {
        "ok": True,
        "root": str(root),
        "config_path": str(CONFIG_PATH),
        "state": plan["state"],
        "group_by": group_by,
        "student": student_info,
        "students": students(cfg),
        "copied": copied,
        "skipped": len(skipped),
        "dirs": {
            "standards": str(root / "_系统" / "标准"),
            "skills": str(root / "_系统" / "技能"),
            "templates": str(root / "_系统" / "模板"),
            "index": str(root / "_系统" / "_索引"),
        },
    }
    if args.json:
        print_json(data)
    else:
        print(f"已建好：{root}")
        if student_info:
            group_text = f"，分组：{student_info['group']}" if student_info.get("group") else ""
            print(f"学生：{student_info['name']}（{student_info['grade']}{group_text}）")
        print(f"标准：{root / '_系统' / '标准'}")
        print(f"技能：{root / '_系统' / '技能'}")
        print(f"配置：{CONFIG_PATH}")
        print("\n下一步：把第一道错题发给我，或先看看《使用说明.md》。")
    return 0


def _writable(path):
    return _write_test(path)


def mongo_configured():
    if os.environ.get("MONGODB_URI"):
        return True
    home = os.environ.get("CUOTI_HOME") or str(Path.home() / ".cuoti-system")
    return Path(home, "mongo.json").is_file()


def status_data():
    cfg = load_config()
    result = {
        "configured": False,
        "config_path": str(CONFIG_PATH),
        "root": None,
        "root_exists": False,
        "writable": False,
        "students": [],
        "default_student": None,
        "group_by": None,
        "standards": {},
        "storage": "mongo" if mongo_configured() else "files",
        "issues": [],
        "next": "onboarding",
    }
    if not cfg:
        result["reason"] = "还没有建库"
        return result

    root = Path(cfg.get("root", "")) if cfg.get("root") else None
    result["root"] = str(root) if root else None
    result["default_student"] = cfg.get("default_student")
    result["group_by"] = cfg.get("group_by") or "none"
    result["students"] = students(cfg)
    if not root or not root.exists():
        result["reason"] = "配置里的数据目录不存在，可能盘符变了或文件夹被移动"
        result["next"] = "relink"
        return result

    result["root_exists"] = True
    result["writable"] = _writable(root)
    if result["storage"] == "mongo":
        result["configured"] = True
        result["next"] = "ready"
        return result
    std = root / "_系统" / "标准"
    skills = root / "_系统" / "技能"
    templates = root / "_系统" / "模板"
    result["standards"] = {
        "taxonomy": (std / "taxonomy.json").exists(),
        "outline": (std / "初中数学专题大纲.md").exists(),
        "boundary": (std / "年级边界.md").exists(),
        "causes": (std / "错因分类.md").exists(),
        "difficulty": (std / "难度标定.md").exists(),
        "skills_count": len(list(skills.glob("*.md"))) if skills.exists() else 0,
        "templates_count": len(list(templates.glob("*.md"))) if templates.exists() else 0,
    }
    if not result["writable"]:
        result["issues"].append("数据目录不可写，请检查权限或换位置")
    if not result["standards"]["taxonomy"]:
        result["issues"].append("缺少 taxonomy.json，运行 setup.py sync")
    if result["standards"]["skills_count"] < 5:
        result["issues"].append("二级技能文件不全，运行 setup.py sync")
    for s in result["students"]:
        if not student_path(root, s, cfg).is_dir():
            result["issues"].append(f"学生文件夹不存在：{s['name']}")
    result["configured"] = True
    result["next"] = "ready" if not result["issues"] else "repair"
    return result


def cmd_status(args):
    data = status_data()
    if args.json:
        print_json(data)
    else:
        if not data["configured"]:
            print(f"尚未建库：{data.get('reason', '')}")
            print(f"配置路径：{data['config_path']}")
        else:
            print(f"数据目录：{data['root']}")
            print(f"默认学生：{data.get('default_student') or '未设置'}")
            print(
                "学生："
                + (
                    "、".join(
                        s["name"] + "（" + str(s.get("grade", "")) + (f"，{s['group']}" if s.get("group") else "") + "）"
                        for s in data["students"]
                    )
                    or "无"
                )
            )
            if data["issues"]:
                print("问题：")
                for issue in data["issues"]:
                    print(f" - {issue}")
            else:
                print("状态：正常")
    return 0


def cmd_add_student(args):
    cfg = load_config()
    if not cfg:
        print("还没有建库，先运行 setup.py init", file=sys.stderr)
        return 2
    root = root_from_config(cfg)
    if not root or not root.exists():
        print("数据目录不存在，先运行 setup.py status 检查", file=sys.stderr)
        return 2
    try:
        name = safe_component(args.name, "学生姓名")
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    if args.grade not in ("七上", "七下", "八上", "八下", "九上", "九下"):
        print("年级必须是：七上、七下、八上、八下、九上、九下", file=sys.stderr)
        return 2
    if find_student(name, cfg):
        print(f"学生已存在：{name}；如果只是升学/改年级，用 set-grade", file=sys.stderr)
        return 4
    group_by = cfg.get("group_by") or "none"
    if args.group and group_by == "none":
        print("当前库没有启用分组层；不能给单个学生加分组。需要重新建库或先统一调整分层方式。", file=sys.stderr)
        return 4
    group = _resolve_group(group_by, args.grade, args.class_name, args.group)
    if group_by == "class" and not group:
        print("按班级分层需要班级名：请加 --class-name 或 --group", file=sys.stderr)
        return 2
    _merge_student(cfg, name, args.grade, args.class_name or "", group)
    _write_student_profile(root, name, args.grade, args.class_name or "", cfg.get("edition") or "人教版", group)
    if args.set_default or not cfg.get("default_student"):
        cfg["default_student"] = name
    save_config(cfg)
    sdir = student_path(root, find_student(name, cfg), cfg)
    data = {"ok": True, "student": name, "grade": args.grade, "group": group, "dir": str(sdir)}
    if args.json:
        print_json(data)
    else:
        group_text = f"，分组：{group}" if group else ""
        print(f"已添加学生：{name}（{args.grade}{group_text}）")
        print(f"目录：{sdir}")
    return 0


def cmd_set_grade(args):
    cfg = load_config()
    if not cfg:
        print("还没有建库，先运行 setup.py init", file=sys.stderr)
        return 2
    root = root_from_config(cfg)
    if not root or not root.exists():
        print("数据目录不存在，先运行 setup.py status 检查", file=sys.stderr)
        return 2
    try:
        name = safe_component(args.student, "学生姓名")
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    if args.grade not in ("七上", "七下", "八上", "八下", "九上", "九下"):
        print("年级必须是：七上、七下、八上、八下、九上、九下", file=sys.stderr)
        return 2
    stu = find_student(name, cfg)
    if not stu:
        print(f"配置里没有这个学生：{name}", file=sys.stderr)
        return 4
    old_grade = str(stu.get("grade", ""))
    old_group = str(stu.get("group", ""))
    group_by = cfg.get("group_by") or "none"
    new_group = args.grade if group_by == "grade" else old_group
    old_path = student_path(root, stu, cfg)
    new_path = root / new_group / name if new_group else root / name
    moved = False
    if str(old_path) != str(new_path):
        if old_path.exists() and new_path.exists():
            print(f"目标文件夹已存在，不能移动：{new_path}", file=sys.stderr)
            return 4
        if old_path.exists():
            new_path.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(old_path), str(new_path))
            moved = True
            _remove_empty_dir(old_path.parent)

    changed = old_grade != args.grade or old_group != new_group
    if changed:
        stu["grade"] = args.grade
        stu["group"] = new_group
        stu["grade_updated_at"] = now_iso()
        history = stu.setdefault("grade_history", [])
        history.append(
            {
                "from": old_grade or "—",
                "to": args.grade,
                "at": now_iso(),
                "note": args.note or ("升学" if group_by == "grade" else "调整"),
            }
        )
        save_config(cfg)

    profile = new_path / "学生档案.md"
    profile_updated = False
    if changed and profile.exists():
        profile_updated = _update_student_profile_grade(profile, old_grade, args.grade, args.note)
    if not profile.exists():
        _write_student_profile(
            root,
            name,
            args.grade,
            stu.get("class_name", ""),
            cfg.get("edition") or "人教版",
            new_group,
        )
        profile_updated = True

    data = {
        "ok": True,
        "student": name,
        "old_grade": old_grade,
        "grade": args.grade,
        "group": new_group,
        "moved": moved,
        "path": str(new_path),
        "changed": changed,
        "profile_updated": profile_updated,
        "note": args.note or "调整",
    }
    if args.json:
        print_json(data)
    else:
        if changed:
            print(f"已把 {name} 的当前年级改为：{args.grade}（原：{old_grade or '未填'}）")
            if moved:
                print(f"学生文件夹已移到：{new_path}")
            print("旧错题卡保留原年级；之后新录的题默认用新年级。")
        else:
            print(f"{name} 的年级已经是：{args.grade}")
    return 0


def cmd_set_group(args):
    cfg = load_config()
    if not cfg:
        print("还没有建库，先运行 setup.py init", file=sys.stderr)
        return 2
    root = root_from_config(cfg)
    if not root or not root.exists():
        print("数据目录不存在，先运行 setup.py status 检查", file=sys.stderr)
        return 2
    group_by = cfg.get("group_by") or "none"
    if group_by == "none":
        print("当前库没有启用分组层；不能单独设置分组。", file=sys.stderr)
        return 4
    if group_by == "grade":
        print("当前库按年级分组；改年级请用 set-grade。", file=sys.stderr)
        return 4
    try:
        name = safe_component(args.student, "学生姓名")
        group = safe_component(args.group, "分组名")
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    stu = find_student(name, cfg)
    if not stu:
        print(f"配置里没有这个学生：{name}", file=sys.stderr)
        return 4
    old_group = str(stu.get("group", ""))
    if old_group == group:
        data = {"ok": True, "student": name, "group": group, "moved": False, "changed": False}
        print_json(data) if args.json else print(f"{name} 已经在分组：{group}")
        return 0
    old_path = student_path(root, stu, cfg)
    new_path = root / group / name
    if old_path.exists() and new_path.exists():
        print(f"目标文件夹已存在，不能移动：{new_path}", file=sys.stderr)
        return 4
    moved = False
    if old_path.exists():
        new_path.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(old_path), str(new_path))
        moved = True
        _remove_empty_dir(old_path.parent)
    stu["group"] = group
    save_config(cfg)
    profile = new_path / "学生档案.md"
    profile_updated = _update_student_profile_group(profile, group)
    data = {
        "ok": True,
        "student": name,
        "old_group": old_group,
        "group": group,
        "moved": moved,
        "path": str(new_path),
        "changed": True,
        "profile_updated": profile_updated,
    }
    if args.json:
        print_json(data)
    else:
        print(f"已把 {name} 的分组改为：{group}（原：{old_group or '未分组'}）")
        if moved:
            print(f"学生文件夹已移到：{new_path}")
    return 0


def cmd_link(args):
    root = Path(os.path.expanduser(args.root)).resolve()
    marker = root / "_系统" / "配置.json"
    if not marker.exists():
        print(f"目标不是错题系统（缺少 {marker}）：{root}", file=sys.stderr)
        return 2
    cfg = read_json(marker)
    if not isinstance(cfg, dict):
        print("目标配置损坏，无法链接", file=sys.stderr)
        return 2
    cfg["root"] = str(root)
    save_config(cfg)
    data = {"ok": True, "root": str(root), "students": students(cfg)}
    if args.json:
        print_json(data)
    else:
        print(f"已链接到：{root}")
    return 0


def cmd_sync(args):
    cfg = load_config()
    if not cfg:
        print("还没有建库，先运行 setup.py init", file=sys.stderr)
        return 2
    root = root_from_config(cfg)
    if not root or not root.exists():
        print("数据目录不存在", file=sys.stderr)
        return 2
    std = root / "_系统" / "标准"
    skills = root / "_系统" / "技能"
    templates = root / "_系统" / "模板"
    std.mkdir(parents=True, exist_ok=True)
    skills.mkdir(parents=True, exist_ok=True)
    templates.mkdir(parents=True, exist_ok=True)

    copied = []
    skipped = []
    for src_name in ("解析标准.md", "命名与检索规范.md", "使用手册.md"):
        src = STANDARDS_ASSETS / src_name
        dst = std / src_name
        if src.exists() and (args.force or not dst.exists()):
            shutil.copy2(str(src), str(dst))
            copied.append(f"标准/{src_name}")
        else:
            skipped.append(f"标准/{src_name}")
    tax_dst = std / "taxonomy.json"
    if not tax_dst.exists() or args.force_taxonomy:
        shutil.copy2(str(STANDARDS_ASSETS / "taxonomy.json"), str(tax_dst))
        copied.append("标准/taxonomy.json")
    else:
        skipped.append("标准/taxonomy.json（已存在，保留老师修改；要覆盖加 --force-taxonomy）")

    c, s = _copy_missing(WORKFLOWS_ASSETS, skills, overwrite=args.force)
    copied += [f"技能/{x}" for x in c]
    skipped += [f"技能/{x}" for x in s]
    c, s = _copy_missing(TEMPLATES_ASSETS, templates, overwrite=args.force)
    copied += [f"模板/{x}" for x in c]
    skipped += [f"模板/{x}" for x in s]

    ok, output = _render_standards(root)
    if ok:
        copied.append("标准/初中数学专题大纲.md 等生成文档")
    else:
        print("标准文档渲染失败：\n" + output, file=sys.stderr)

    cfg["skill_version"] = SKILL_VERSION
    save_config(cfg)
    data = {"ok": True, "root": str(root), "copied": copied, "skipped": skipped, "render_ok": ok}
    if args.json:
        print_json(data)
    else:
        print(f"已同步：{root}")
        for x in copied:
            print(f" + {x}")
        if skipped:
            print(f"保留 {len(skipped)} 个已有文件（加 --force 可覆盖）")
    return 0


def cmd_doctor(args):
    checks = []
    checks.append({"name": "Python", "ok": sys.version_info >= (3, 8), "detail": platform.python_version()})
    checks.append({"name": "技能包", "ok": (ASSETS_DIR / "standards" / "taxonomy.json").exists(), "detail": str(PACKAGE_DIR)})
    checks.append({"name": "配置", "ok": CONFIG_PATH.exists(), "detail": str(CONFIG_PATH)})
    st = status_data()
    checks.append({"name": "数据目录", "ok": st.get("root_exists", False), "detail": st.get("root") or "未建库"})
    checks.append({"name": "可写", "ok": st.get("writable", False), "detail": "可写" if st.get("writable") else "不可写或未建库"})
    checks.append({"name": "标准文档", "ok": all(st.get("standards", {}).get(k, False) for k in ("taxonomy", "outline", "boundary", "causes", "difficulty")), "detail": str(st.get("standards", {}))})
    checks.append({"name": "二级技能", "ok": st.get("standards", {}).get("skills_count", 0) >= 5, "detail": f"{st.get('standards', {}).get('skills_count', 0)} 个"})
    data = {"ok": all(c["ok"] for c in checks), "checks": checks, "status": st}
    if args.json:
        print_json(data)
    else:
        for c in checks:
            print(("✅" if c["ok"] else "❌") + f" {c['name']}：{c['detail']}")
        print(f"\n数据目录：{st.get('root') or '未建库'}")
        for issue in st.get("issues", []):
            print(f" - {issue}")
    return 0 if data["ok"] else 1


def main():
    ensure_stdout()
    parser = argparse.ArgumentParser(description="初中数学错题系统：建库与配置")
    sub = parser.add_subparsers(dest="command")

    p = sub.add_parser("scan", help="扫描硬盘/常用目录，给出可选位置")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_scan)

    p = sub.add_parser("check-path", help="检查一个位置是否可用")
    p.add_argument("--base", required=True)
    p.add_argument("--folder", default="错题系统")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_check_path)

    p = sub.add_parser("init", help="建立错题系统")
    p.add_argument("--base", required=True, help="父目录，例如 D:\\ 或 C:\\Users\\你\\Documents")
    p.add_argument("--folder", default="错题系统", help="文件夹名，例如 错题系统")
    p.add_argument("--student", default="", help="第一位学生姓名")
    p.add_argument("--grade", default="", help="七上/七下/八上/八下/九上/九下")
    p.add_argument("--class-name", default="", help="班级（可选）")
    p.add_argument("--group-by", default="", choices=["", "none", "grade", "class"], help="学生上一层的分组方式：不分/按年级/按班级")
    p.add_argument("--group", default="", help="自定义分组名，如 2026级 / 初二3班")
    p.add_argument("--edition", default="人教版")
    p.add_argument("--use-existing", action="store_true", help="确认复用已有系统")
    p.add_argument("--refresh-standards", action="store_true", help="同时重新生成标准文档")
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_init)

    p = sub.add_parser("status", help="查看当前配置与数据目录状态")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_status)

    p = sub.add_parser("add-student", help="添加学生")
    p.add_argument("--name", required=True)
    p.add_argument("--grade", required=True)
    p.add_argument("--class-name", default="")
    p.add_argument("--group", default="", help="分组名（按班级分层时用）")
    p.add_argument("--set-default", action="store_true")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_add_student)

    p = sub.add_parser("set-grade", help="学生升学/调整当前年级（旧卡保留原年级）")
    p.add_argument("--student", required=True)
    p.add_argument("--grade", required=True)
    p.add_argument("--note", default="调整", help="变更说明，如 升学")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_set_grade)

    p = sub.add_parser("set-group", help="学生换班/调整分组（移动学生文件夹）")
    p.add_argument("--student", required=True)
    p.add_argument("--group", required=True)
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_set_group)

    p = sub.add_parser("link", help="数据目录被移动后，重新指向它")
    p.add_argument("--root", required=True)
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_link)

    p = sub.add_parser("sync", help="从技能包更新标准/二级技能/模板")
    p.add_argument("--force", action="store_true", help="覆盖老师可能改过的文件")
    p.add_argument("--force-taxonomy", action="store_true", help="覆盖 taxonomy.json")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_sync)

    p = sub.add_parser("doctor", help="环境体检")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_doctor)

    args = parser.parse_args()
    if not args.command:
        parser.print_help()
        return 1
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
