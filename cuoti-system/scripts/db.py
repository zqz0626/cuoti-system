#!/usr/bin/env python3
"""MongoDB query and card-import helper for the DSH cuoti skill.

Never scan Markdown one-by-one when MongoDB is enabled. Use this helper:

  python scripts/db.py status --json
  python scripts/db.py students --json
  python scripts/db.py cards --student "王小明" --json
  python scripts/db.py search --query "全等" --json
  python scripts/db.py card --path "..." --json
  python scripts/db.py dashboard --json
  python scripts/db.py documents --student "王小明" --json
  python scripts/db.py papers --json
  python scripts/db.py add-card --json-file card.json --json

When MongoDB is enabled, cards are written directly to MongoDB; no Markdown file is created.
"""
import argparse
import json
import os
import re
import sys
import uuid
from datetime import date as date_cls, datetime
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass

try:
    from pymongo import MongoClient
except ImportError:
    print(json.dumps({"ok": False, "error": "pymongo 未安装，先运行 pip install pymongo"}, ensure_ascii=False))
    sys.exit(2)


def mongo_config_path():
    home = os.environ.get("CUOTI_HOME") or str(Path.home() / ".cuoti-system")
    return Path(home) / "mongo.json"


def mongo_config():
    try:
        path = mongo_config_path()
        if not path.exists():
            return {}, str(path)
        return json.loads(path.read_text(encoding="utf-8")), str(path)
    except Exception:
        return {}, str(mongo_config_path())


def connection_settings():
    file_config, file_path = mongo_config()
    uri = os.environ.get("MONGODB_URI", "").strip() or str(file_config.get("uri", "")).strip()
    db_name = os.environ.get("MONGODB_DB", "").strip() or str(file_config.get("db", "")).strip() or "cuoti"
    return uri, db_name, file_path


def connect():
    uri, db_name, _ = connection_settings()
    if not uri:
        raise RuntimeError("MONGODB_URI 未设置，也没有 ~/.cuoti-system/mongo.json；Skill 应回退到 Markdown 文件")
    client = MongoClient(uri, serverSelectionTimeoutMS=4000)
    db = client.get_default_database(db_name)
    client.admin.command("ping")
    return client, db


def clean(value):
    if value is None:
        return ""
    return value


def student_list(db):
    rows = list(db.students.find({}, {"_id": 0, "name": 1, "grade": 1, "class_name": 1, "group": 1}))
    counts = {}
    for row in db.cards.aggregate([{"$group": {"_id": "$student", "count": {"$sum": 1}}}]):
        counts[row["_id"]] = row["count"]
    for row in rows:
        row["cards"] = counts.get(row.get("name"), 0)
    rows.sort(key=lambda item: (-item["cards"], item.get("name", "")))
    return rows


def card_projection():
    return {
        "_id": 0, "relPath": 1, "student": 1, "grade": 1, "date": 1, "topicId": 1,
        "topic": 1, "point": 1, "cause": 1, "status": 1, "difficulty": 1,
        "reviewCount": 1, "tags": 1,
    }


def add_card(payload, db):
    student = str(payload.get("student", "")).strip()
    question = str(payload.get("question", "")).strip()
    if not student or not question:
        raise RuntimeError("缺少 student 或 question")
    if not db.students.find_one({"name": student}):
        raise RuntimeError(f"MongoDB 里没有学生：{student}，先建学生")
    topic = str(payload.get("topic") or payload.get("customTopic") or "未分类").strip() or "未分类"
    point = str(payload.get("point", "")).strip()
    cause = str(payload.get("cause", "")).strip() or "待分析"
    answer = str(payload.get("correctAnswer") or payload.get("answer") or "").strip()
    analysis = str(payload.get("analysis", "")).strip()
    notes = str(payload.get("notes", "")).strip()
    status = "已分析" if str(payload.get("status", "")) == "已分析" else "待分析"
    tags = payload.get("tags") or []
    if isinstance(tags, str):
        tags = [item for item in re.split(r"[,，\s]+", tags) if item]
    tags = [str(item).strip() for item in tags if str(item).strip()][:20]
    steps = payload.get("steps") or []
    step_lines = []
    for index, step in enumerate(steps):
        if isinstance(step, str):
            step_lines.append(f"{index + 1}. {step}")
        elif isinstance(step, dict) and step.get("detail"):
            step_lines.append(f"{index + 1}. **{step.get('title') or f'第 {index + 1} 步'}**：{step['detail']}")
    image = payload.get("image") if isinstance(payload.get("image"), str) and payload["image"].startswith("data:image/") else ""
    step_text = "\n".join(step_lines)
    body = payload.get("body")
    if not body:
        body = (
            f"> 这里只写关键步骤和检查点，不整篇复制解析。\n\n## 原题\n\n{question}\n\n"
            f"**我的答案：** {str(payload.get('myAnswer', '')).strip()}\n\n**正确答案：** {answer}\n\n"
            f"## 错因\n\n{cause}\n\n## 易错点\n\n- 先看清题目条件和范围\n- 每一步检查符号和依据\n\n"
            f"## 解题过程\n\n**思路：** {analysis or '先提取条件，再按对应知识点一步步处理。'}\n\n"
            f"{'**分析过程：**\n\n' + step_text + '\n\n' if step_text else ''}**答案：** {answer}\n\n"
            f"{'## 补充备注\n\n' + notes + '\n\n' if notes else ''}"
            f"## 总结\n\n- 识别信号：{point or topic}\n- 通法：先列条件，再计算，最后检验\n"
            f"- 检查点：符合题目所有限制\n- 下次遇到：不要跳步，先写清依据\n"
        )
    day = datetime.now().strftime("%Y-%m-%d")
    card_id = f"mongo_{int(datetime.now().timestamp() * 1000)}_{uuid.uuid4().hex[:10]}"
    meta = {
        "student": student,
        "grade": str(payload.get("grade", "")),
        "date": day,
        "recorded_at": datetime.now().astimezone().isoformat(timespec="seconds"),
        "topic_id": str(payload.get("topic_id", "")),
        "topic": topic,
        "point": point,
        "cause": cause,
        "cause_2": "",
        "source": str(payload.get("source", "DSH 录入")),
        "difficulty": payload.get("difficulty") if payload.get("difficulty") in ("易", "中", "难") else "中",
        "status": status,
        "tags": tags,
        "review_count": "0",
    }
    doc = {
        "_id": card_id,
        "relPath": card_id,
        "student": student,
        "grade": meta["grade"],
        "topicId": meta["topic_id"],
        "topic": topic,
        "point": point,
        "cause": cause,
        "status": status,
        "difficulty": meta["difficulty"],
        "reviewCount": 0,
        "date": day,
        "dir": "",
        "images": [{"name": "题图", "path": image}] if image else [],
        "meta": meta,
        "body": body,
        "similar": [],
        "tags": tags,
        "notes": notes,
        "createdAt": datetime.now().astimezone(),
    }
    db.cards.insert_one(doc)
    return {"path": card_id, "date": day, "topic": topic, "status": status}


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="command", required=True)

    for name in ("status", "students", "dashboard", "papers"):
        sub.add_parser(name).add_argument("--json", action="store_true")

    documents = sub.add_parser("documents")
    documents.add_argument("--student")
    documents.add_argument("--type")
    documents.add_argument("--json", action="store_true")

    configure = sub.add_parser("configure")
    configure.add_argument("--uri", required=True)
    configure.add_argument("--db", default="cuoti")
    configure.add_argument("--json", action="store_true")

    cards = sub.add_parser("cards")
    cards.add_argument("--json", action="store_true")
    cards.add_argument("--student")
    cards.add_argument("--topic")
    cards.add_argument("--status")
    cards.add_argument("--limit", type=int, default=100)

    search = sub.add_parser("search")
    search.add_argument("--query", required=True)
    search.add_argument("--limit", type=int, default=30)
    search.add_argument("--json", action="store_true")

    card = sub.add_parser("card")
    card.add_argument("--path", required=True)
    card.add_argument("--json", action="store_true")

    add = sub.add_parser("add-card")
    add.add_argument("--json-file", required=True)
    add.add_argument("--json", action="store_true")

    add_student = sub.add_parser("add-student")
    add_student.add_argument("--name", required=True)
    add_student.add_argument("--grade", required=True)
    add_student.add_argument("--class-name", default="")
    add_student.add_argument("--group", default="")
    add_student.add_argument("--json", action="store_true")

    args = parser.parse_args()
    client = None
    try:
        if args.command == "configure":
            path = mongo_config_path()
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps({"uri": args.uri, "db": args.db}, ensure_ascii=False, indent=2), encoding="utf-8")
            try:
                os.chmod(path, 0o600)
            except Exception:
                pass
            print(json.dumps({"ok": True, "path": str(path), "db": args.db}, ensure_ascii=False))
            return 0
        client, db = connect()
        if args.command == "add-card":
            payload = json.loads(Path(args.json_file).read_text(encoding="utf-8-sig"))
            data = {"ok": True, "card": add_card(payload, db)}
        elif args.command == "add-student":
            name = args.name.strip()
            if not name:
                raise RuntimeError("学生姓名不能为空")
            if db.students.find_one({"name": name}):
                raise RuntimeError(f"学生「{name}」已经存在")
            student = {
                "name": name,
                "grade": args.grade.strip(),
                "class_name": args.class_name.strip(),
                "group": args.group.strip(),
                "created_at": datetime.now().astimezone().isoformat(timespec="seconds"),
            }
            result = db.students.insert_one(student)
            saved = {key: value for key, value in student.items() if key != "_id"}
            data = {"ok": True, "student": {**saved, "id": str(result.inserted_id)}}
        elif args.command == "status":
            data = {
                "ok": True,
                "database": db.name,
                "cards": db.cards.count_documents({}),
                "students": db.students.count_documents({}),
                "papers": db.papers.count_documents({}),
                "documents": db.documents.count_documents({}),
                "snapshot": bool(db.snapshots.find_one({"_id": "dashboard"}, {"_id": 1})),
            }
        elif args.command == "students":
            data = {"ok": True, "students": student_list(db)}
        elif args.command == "dashboard":
            snapshot = db.snapshots.find_one({"_id": "dashboard"})
            data = {"ok": True, "dashboard": snapshot.get("data") if snapshot else None}
        elif args.command == "papers":
            rows = list(db.papers.find({}, {"_id": 0, "path": 1, "title": 1, "student": 1, "date": 1, "completedAt": 1}).sort("createdAt", -1))
            data = {"ok": True, "papers": rows}
        elif args.command == "documents":
            query = {}
            if args.student:
                query["student"] = args.student
            if args.type:
                query["type"] = args.type
            rows = list(db.documents.find(query, {"content": 0}).sort("updatedAt", -1))
            for row in rows:
                if hasattr(row.get("updatedAt"), "isoformat"):
                    row["updatedAt"] = row["updatedAt"].isoformat()
            data = {"ok": True, "documents": rows}
        elif args.command == "cards":
            query = {}
            if args.student:
                query["student"] = args.student
            if args.topic:
                query["topic"] = args.topic
            if args.status:
                query["status"] = args.status
            rows = list(db.cards.find(query, card_projection()).sort("date", -1).limit(max(1, args.limit)))
            data = {"ok": True, "cards": rows, "count": len(rows)}
        elif args.command == "search":
            pattern = re.escape(args.query)
            query = {"$or": [
                {"topic": {"$regex": pattern, "$options": "i"}},
                {"point": {"$regex": pattern, "$options": "i"}},
                {"cause": {"$regex": pattern, "$options": "i"}},
                {"body": {"$regex": pattern, "$options": "i"}},
                {"tags": {"$regex": pattern, "$options": "i"}},
            ]}
            rows = list(db.cards.find(query, card_projection()).sort("date", -1).limit(max(1, args.limit)))
            data = {"ok": True, "cards": rows, "count": len(rows)}
        elif args.command == "card":
            row = db.cards.find_one({"_id": args.path})
            if not row:
                data = {"ok": False, "error": "找不到题卡"}
            else:
                row.pop("_id", None)
                row.pop("syncedAt", None)
                data = {"ok": True, "card": row}
        else:
            data = {"ok": False, "error": "未知命令"}
        print(json.dumps(data, ensure_ascii=False))
        return 0
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)}, ensure_ascii=False))
        return 1
    finally:
        if client is not None:
            client.close()


if __name__ == "__main__":
    sys.exit(main())
