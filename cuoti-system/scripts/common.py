# -*- coding: utf-8 -*-
"""初中数学错题系统 - 公共工具。

只依赖 Python 标准库。所有路径、配置和错题卡解析都集中在这里，
避免各个脚本各写一套，导致命名或字段不一致。
"""
import json
import os
import re
import shutil
import sys
from datetime import date, datetime, timedelta
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
PACKAGE_DIR = SCRIPT_DIR.parent
ASSETS_DIR = PACKAGE_DIR / "assets"
STANDARDS_ASSETS = ASSETS_DIR / "standards"
WORKFLOWS_ASSETS = ASSETS_DIR / "workflows"
TEMPLATES_ASSETS = ASSETS_DIR / "templates"

CONFIG_DIR = Path(os.environ.get("CUOTI_HOME", str(Path.home() / ".cuoti-system")))
CONFIG_PATH = CONFIG_DIR / "config.json"

SCHEMA_VERSION = 1
SKILL_VERSION = "1.0.0"
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
CARD_NAME_RE = re.compile(r"^(.+)_(\d{4}-\d{2}-\d{2})_(\d{2,3})\.md$")
WINDOWS_BAD = re.compile(r'[<>:"/\\|?*\x00-\x1f]')


def ensure_stdout():
    """在 Windows 控制台也稳定输出 UTF-8，避免中文乱码。"""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def today_str():
    return date.today().isoformat()


def now_iso():
    return datetime.now().astimezone().isoformat(timespec="seconds")


def read_json(path, default=None):
    path = Path(path)
    if not path.exists():
        return default
    with path.open("r", encoding="utf-8-sig") as f:
        return json.load(f)


def atomic_write(path, text):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    os.replace(str(tmp), str(path))


def write_json(path, data):
    atomic_write(path, json.dumps(data, ensure_ascii=False, indent=2) + "\n")


def print_json(data):
    ensure_stdout()
    print(json.dumps(data, ensure_ascii=False, indent=2))


def load_config():
    cfg = read_json(CONFIG_PATH)
    if not isinstance(cfg, dict):
        return None
    return cfg


def config_exists():
    return CONFIG_PATH.exists()


def save_config(cfg):
    cfg = dict(cfg)
    cfg["schema"] = SCHEMA_VERSION
    cfg["skill_version"] = SKILL_VERSION
    cfg["updated_at"] = now_iso()
    write_json(CONFIG_PATH, cfg)

    root = cfg.get("root")
    if root:
        mirror = Path(root) / "_系统" / "配置.json"
        try:
            write_json(mirror, cfg)
        except OSError:
            # 数据目录暂时不可写时，不阻断主页配置更新；status 会提示。
            pass
    return cfg


def root_from_config(cfg=None):
    cfg = cfg if cfg is not None else load_config()
    if not cfg:
        return None
    root = cfg.get("root")
    return Path(root) if root else None


def students(cfg=None):
    cfg = cfg if cfg is not None else load_config()
    if not cfg:
        return []
    return [s for s in cfg.get("students", []) if isinstance(s, dict) and s.get("name")]


def find_student(name, cfg=None):
    cfg = cfg if cfg is not None else load_config()
    if not cfg:
        return None
    for s in cfg.get("students", []):
        if isinstance(s, dict) and s.get("name") == name:
            return s
    return None


def student_path(root, student, cfg=None):
    """学生文件夹：不分层是 root/学生；分层是 root/分组/学生。"""
    root = Path(root)
    if isinstance(student, str):
        name = student
        obj = find_student(name, cfg if cfg is not None else load_config())
        group = (obj or {}).get("group", "")
    else:
        name = student.get("name", "")
        group = student.get("group", "")
    if not name:
        raise ValueError("学生姓名不能为空")
    return root / group / name if group else root / name


def student_dir(root, name):
    """兼容旧调用：没有分组信息时，返回 root/学生。"""
    return Path(root) / name


def safe_component(name, kind="名称"):
    """检查 Windows/macOS/Linux 都能用的目录/文件名片段。"""
    name = (name or "").strip()
    if not name:
        raise ValueError(f"{kind}不能为空")
    if len(name) > 60:
        raise ValueError(f"{kind}太长（最多 60 个字）")
    if WINDOWS_BAD.search(name):
        raise ValueError(f'{kind}不能包含 < > : " / \\ | ? * 等字符')
    if name.endswith(".") or name.endswith(" "):
        raise ValueError(f"{kind}不能以点或空格结尾")
    reserved = {"CON", "PRN", "AUX", "NUL"} | {f"COM{i}" for i in range(1, 10)} | {f"LPT{i}" for i in range(1, 10)}
    if name.upper() in reserved:
        raise ValueError(f"{kind}不能使用 Windows 保留名：{name}")
    return name


def yaml_scalar(value):
    s = "" if value is None else str(value)
    need_quote = (
        s == ""
        or s != s.strip()
        or any(ch in s for ch in ':#"\'{}[],&*?|>')
        or s.lower() in ("null", "true", "false", "~")
    )
    if not need_quote:
        return s
    return '"' + s.replace("\\", "\\\\").replace('"', '\\"') + '"'


def parse_frontmatter(text):
    """解析错题卡开头的简单 YAML（只支持 key: value 和行内列表）。"""
    text = text.lstrip("\ufeff")
    meta = {}
    if not text.startswith("---"):
        return meta, text
    lines = text.splitlines()
    end = None
    for i in range(1, len(lines)):
        if lines[i].strip() == "---":
            end = i
            break
    if end is None:
        return meta, text
    for raw in lines[1:end]:
        line = raw.strip()
        if not line or line.startswith("#") or ":" not in line:
            continue
        key, value = line.split(":", 1)
        key = key.strip()
        value = value.strip()
        if not key:
            continue
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            quote = value[0]
            value = value[1:-1]
            if quote == '"':
                value = value.replace('\\"', '"').replace("\\\\", "\\")
        elif value.startswith("[") and value.endswith("]"):
            inner = value[1:-1].strip()
            value = [v.strip().strip("'\"") for v in inner.split(",") if v.strip()] if inner else []
        meta[key] = value
    body = "\n".join(lines[end + 1:])
    return meta, body


def load_taxonomy(root=None):
    """优先读数据目录里的可编辑大纲；未建库时读技能包自带大纲。"""
    candidates = []
    if root:
        candidates.append(Path(root) / "_系统" / "标准" / "taxonomy.json")
    candidates.append(STANDARDS_ASSETS / "taxonomy.json")
    for path in candidates:
        if path.exists():
            data = read_json(path)
            if isinstance(data, dict) and data.get("topics"):
                return data
    raise FileNotFoundError("找不到 taxonomy.json，技能包可能不完整")


def grade_index(tax, grade):
    grades = tax.get("grades", [])
    if grade not in grades:
        raise ValueError(f"年级必须是：{'、'.join(grades)}")
    return grades.index(grade)


def allowed_topics(tax, grade):
    """返回该年级（含之前）已经可以使用的专题。综合与实践始终包含。"""
    idx = grade_index(tax, grade)
    grades = tax.get("grades", [])
    result = []
    for topic in tax.get("topics", []):
        tg = topic.get("grade")
        if tg == "综合":
            result.append(topic)
        elif tg in grades and grades.index(tg) <= idx:
            result.append(topic)
    return result


def topic_allowed(tax, topic, grade):
    if topic.get("grade") == "综合":
        return True, ""
    try:
        gi = grade_index(tax, grade)
    except ValueError as exc:
        return False, str(exc)
    tg = topic.get("grade")
    if tg not in tax.get("grades", []):
        return True, ""
    if tax["grades"].index(tg) > gi:
        return False, f"{topic.get('name')}属于{tg}，学生当前是{grade}"
    return True, ""


def resolve_topics(tax, key):
    key = (key or "").strip()
    if not key:
        return []
    k = key.lower()
    exact = []
    fuzzy = []
    for topic in tax.get("topics", []):
        names = [topic.get("id", ""), topic.get("name", "")] + list(topic.get("aliases", []))
        lowered = [str(n).lower() for n in names if n]
        if k in lowered:
            exact.append(topic)
        elif any(k in n for n in lowered):
            fuzzy.append(topic)
    return exact or fuzzy


def resolve_causes(tax, key):
    key = (key or "").strip()
    if not key:
        return []
    k = key.lower()
    exact = []
    fuzzy = []
    for cause in tax.get("causes", []):
        names = [cause.get("code", ""), cause.get("name", ""), cause.get("short", "")]
        lowered = [str(n).lower() for n in names if n]
        if k in lowered:
            exact.append(cause)
        elif any(k in n for n in lowered):
            fuzzy.append(cause)
    return exact or fuzzy


def cause_names(tax):
    return [c.get("name") for c in tax.get("causes", [])]


def scope_pattern(term):
    term = str(term)
    if re.fullmatch(r"[A-Za-z0-9]+", term):
        return re.compile(r"(?<![A-Za-z0-9])" + re.escape(term) + r"(?![A-Za-z0-9])", re.I)
    return re.compile(re.escape(term))


def iter_student_dirs(root):
    root = Path(root)
    if not root.exists():
        return []
    result = []
    for child in sorted(root.iterdir(), key=lambda p: p.name):
        if not child.is_dir():
            continue
        if child.name.startswith("_") or child.name.startswith("."):
            continue
        if child.name == "学情":
            continue
        result.append(child)
    return result


def _cards_in_student_dir(sdir, root, student_name, group=""):
    result = []
    if not sdir.is_dir():
        return result
    for day in sorted(sdir.iterdir(), key=lambda p: p.name):
        if not day.is_dir() or not DATE_RE.match(day.name):
            continue
        for path in sorted(day.glob("*.md"), key=lambda p: p.name):
            if path.name.startswith("_") or path.name.startswith("."):
                continue
            try:
                text = path.read_text(encoding="utf-8-sig")
            except OSError:
                continue
            meta, body = parse_frontmatter(text)
            if meta.get("type") == "similar":
                continue
            if not meta.get("topic_id"):
                continue
            rel = path.relative_to(root).as_posix()
            result.append(
                {
                    "meta": meta,
                    "body": body,
                    "abs_path": str(path),
                    "rel_path": rel,
                    "student_dir": student_name,
                    "group": group,
                }
            )
    return result


def iter_cards(root, only_student=None, cfg=None):
    """遍历错题卡。优先按配置里的学生路径，兼容旧的“根/学生”布局。"""
    root = Path(root)
    cfg = cfg if cfg is not None else load_config()
    result = []
    if cfg and students(cfg):
        for stu in students(cfg):
            if only_student and stu["name"] != only_student:
                continue
            sdir = student_path(root, stu, cfg)
            result.extend(_cards_in_student_dir(sdir, root, stu["name"], stu.get("group", "")))
        return result

    # 没有配置时，退回旧的即时扫描（不分层）
    for sdir in iter_student_dirs(root):
        if only_student and sdir.name != only_student:
            continue
        result.extend(_cards_in_student_dir(sdir, root, sdir.name, ""))
    return result


def card_date(card):
    meta = card.get("meta", {})
    try:
        return datetime.strptime(str(meta.get("date", "")), "%Y-%m-%d").date()
    except ValueError:
        parent = Path(card.get("abs_path", "")).parent.name
        try:
            return datetime.strptime(parent, "%Y-%m-%d").date()
        except ValueError:
            return None


def week_bounds(d=None):
    d = d or date.today()
    monday = d - timedelta(days=d.weekday())
    return monday, monday + timedelta(days=6)


def parse_date(value, field="date"):
    try:
        return datetime.strptime(str(value), "%Y-%m-%d").date()
    except ValueError:
        raise ValueError(f"{field} 必须是 YYYY-MM-DD，收到：{value}")


def date_in_range(d, start=None, end=None):
    if d is None:
        return False
    if start and d < start:
        return False
    if end and d > end:
        return False
    return True


def relative_link(from_dir, target):
    rel = os.path.relpath(str(target), start=str(from_dir))
    rel = rel.replace("\\", "/")
    return rel.replace(" ", "%20")


def human_path(path):
    return str(Path(path))


def copy_tree(src, dst, force=False):
    src = Path(src)
    dst = Path(dst)
    if not src.exists():
        raise FileNotFoundError(str(src))
    dst.mkdir(parents=True, exist_ok=True)
    for item in src.rglob("*"):
        if item.is_dir():
            continue
        rel = item.relative_to(src)
        out = dst / rel
        if out.exists() and not force:
            continue
        out.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(str(item), str(out))


def read_template(name):
    path = TEMPLATES_ASSETS / name
    if path.exists():
        return path.read_text(encoding="utf-8")
    raise FileNotFoundError(f"找不到模板：{name}")


def fill_template(text, values):
    for key, value in values.items():
        text = text.replace("{{" + key + "}}", "" if value is None else str(value))
    return text
