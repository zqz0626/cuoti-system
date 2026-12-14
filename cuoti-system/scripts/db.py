#!/usr/bin/env python3
"""Read-only MongoDB query helper for the DSH cuoti skill.

Never scan Markdown one-by-one when MongoDB is enabled. Use this helper:

  python scripts/db.py status --json
  python scripts/db.py students --json
  python scripts/db.py cards --student "王小明" --json
  python scripts/db.py search --query "全等" --json
  python scripts/db.py card --path "王小明/2026-11-27/..." --json
  python scripts/db.py dashboard --json

Requires MONGODB_URI. Falls back only when the caller decides to use files.
"""
import argparse
import json
import os
import re
import sys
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


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="command", required=True)

    for name in ("status", "students", "dashboard"):
        sub.add_parser(name).add_argument("--json", action="store_true")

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
        if args.command == "status":
            data = {
                "ok": True,
                "database": db.name,
                "cards": db.cards.count_documents({}),
                "students": db.students.count_documents({}),
                "snapshot": bool(db.snapshots.find_one({"_id": "dashboard"}, {"_id": 1})),
            }
        elif args.command == "students":
            data = {"ok": True, "students": student_list(db)}
        elif args.command == "dashboard":
            snapshot = db.snapshots.find_one({"_id": "dashboard"})
            data = {"ok": True, "dashboard": snapshot.get("data") if snapshot else None}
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
