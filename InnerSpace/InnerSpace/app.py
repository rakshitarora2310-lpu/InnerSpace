import os
import secrets
from datetime import datetime, timezone
from functools import wraps

from bson import ObjectId
from flask import Flask, request, jsonify, session
from pymongo import MongoClient, ASCENDING, DESCENDING
from pymongo.errors import DuplicateKeyError, PyMongoError
from werkzeug.security import generate_password_hash, check_password_hash

app = Flask(__name__, static_folder="static", static_url_path="/static")
app.secret_key = os.environ.get("SECRET_KEY") or secrets.token_hex(32)
app.config.update(SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE="Lax",
                  SESSION_COOKIE_SECURE=os.environ.get("SECURE_COOKIE") == "1",
                  MAX_CONTENT_LENGTH=64 * 1024)
client = MongoClient(os.environ.get("MONGO_URI", "mongodb://127.0.0.1:27017"), serverSelectionTimeoutMS=4000)
db = client["innerspace"]
MOODS = ["happy", "sad", "angry", "fearful", "disgusted", "surprised", "neutral"]
ROOMS = ["general"]
LEGACY_ROOMS = ["general", "student-life", "small-wins"]
def now():
    return datetime.now(timezone.utc)
def body():
    value = request.get_json(silent=True)
    return value if isinstance(value, dict) else {}
def clean(value, limit):
    return value.strip()[:limit] if isinstance(value, str) else ""
def serialized(doc):
    result = {}
    for k, v in doc.items():
        if k in ("password", "password_hash"):
            continue
        if isinstance(v, ObjectId):
            result[k] = str(v)
        elif isinstance(v, datetime):
            result[k] = v.replace(tzinfo=timezone.utc).isoformat()
        else:
            result[k] = v
    return result
def error(message, status=400):
    return jsonify(error=message), status
def auth(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        uid = session.get("uid")
        if not uid:
            return error("Please sign in.", 401)
        user = db.users.find_one({"_id": ObjectId(uid)})
        if not user:
            session.clear()
            return error("Please sign in again.", 401)
        return fn(user, *args, **kwargs)
    return wrapper
@app.before_request
def guard():
    if request.path.startswith("/api/") and request.method in ("POST", "PATCH", "DELETE"):
        # JSON-only requests avoid browser form-based cross-site submissions.
        if not request.is_json:
            return error("JSON required.", 415)
@app.errorhandler(PyMongoError)
def db_error(exc):
    return error("MongoDB is unavailable. Start it or check MONGO_URI.", 503)
@app.route("/")
def index():
    return app.send_static_file("index.html")
@app.post("/api/register")
def register():
    data = body()
    name, email, password = clean(data.get("name"), 40), clean(data.get("email"), 120).lower(), data.get("password", "")
    if not name or "@" not in email or not isinstance(password, str) or not 8 <= len(password) <= 128:
        return error("Enter a name, valid email and password (8–128 characters).")
    db.users.create_index("email", unique=True)
    try:
        res = db.users.insert_one({"name": name, "email": email, "password_hash": generate_password_hash(password), "role": "member", "verified": False, "created_at": now()})
    except DuplicateKeyError:
        return error("That email is already registered.", 409)
    session.clear()
    session["uid"] = str(res.inserted_id)
    return jsonify(user=serialized(db.users.find_one({"_id": res.inserted_id}))), 201
@app.post("/api/login")
def login():
    data = body()
    user = db.users.find_one({"email": clean(data.get("email"), 120).lower()})
    password = data.get("password", "")
    if not user or not isinstance(password, str) or not check_password_hash(user["password_hash"], password):
        return error("Incorrect email or password.", 401)
    session.clear()
    session["uid"] = str(user["_id"])
    return jsonify(user=serialized(user))
@app.post("/api/logout")
def logout():
    session.clear()
    return jsonify(ok=True)
@app.get("/api/me")
@auth
def me(user):
    return jsonify(user=serialized(user))
@app.get("/api/moods")
@auth
def moods(user):
    docs = db.moods.find({"user_id": user["_id"]}).sort("created_at", DESCENDING).limit(40)
    return jsonify(items=[serialized(d) for d in docs])
@app.post("/api/moods")
@auth
def mood_add(user):
    data = body()
    mood = data.get("mood")
    if mood not in MOODS:
        return error("Select a valid mood.")
    source = "expression-confirmed" if data.get("source") == "expression-confirmed" else "self-report"
    doc = {"user_id": user["_id"], "mood": mood, "source": source, "created_at": now()}
    db.moods.insert_one(doc)
    return jsonify(item=serialized(doc)), 201
@app.get("/api/journal")
@auth
def journal(user):
    docs = db.journals.find({"user_id": user["_id"]}).sort("created_at", DESCENDING).limit(100)
    return jsonify(items=[serialized(d) for d in docs])
@app.post("/api/journal")
@auth
def journal_add(user):
    data = body()
    title, content = clean(data.get("title"), 80), clean(data.get("content"), 5000)
    if not title or not content:
        return error("Enter a title and some thoughts.")
    doc = {"user_id": user["_id"], "title": title, "content": content, "created_at": now(), "updated_at": now()}
    db.journals.insert_one(doc)
    return jsonify(item=serialized(doc)), 201
@app.route("/api/journal/<entry_id>", methods=["PATCH","DELETE"])
@auth
def journal_change(user, entry_id):
    if not ObjectId.is_valid(entry_id):
        return error("Invalid entry.", 404)
    query = {"_id": ObjectId(entry_id), "user_id": user["_id"]}
    if request.method == "DELETE":
        return jsonify(ok=True) if db.journals.delete_one(query).deleted_count else error("Entry not found.", 404)
    data = body()
    title, content = clean(data.get("title"), 80), clean(data.get("content"), 5000)
    if not title or not content:
        return error("Enter a title and some thoughts.")
    if not db.journals.update_one(query, {"$set": {"title": title, "content": content, "updated_at": now()}}).matched_count:
        return error("Entry not found.", 404)
    return jsonify(ok=True)
@app.get("/api/chat/<room>")
@auth
def chat(user, room):
    if room not in ROOMS:
        return error("Room not found.", 404)
    docs = list(db.messages.find({"room": {"$in": LEGACY_ROOMS}, "hidden": {"$ne": True}}, {"user_id": 0}).sort("created_at", DESCENDING).limit(60))
    # Resolve verification from current server-side account record, not client input.
    for d in docs:
        sender = db.users.find_one({"_id": d.pop("sender_id")}, {"name": 1, "role": 1, "verified": 1})
        d["name"] = sender.get("name", "Former member") if sender else "Former member"
        d["verified"] = bool(sender and sender.get("verified") and sender.get("role") in ["therapist", "consultant"])
        d["role"] = sender.get("role", "member") if d["verified"] else "member"
    return jsonify(items=[serialized(d) for d in reversed(docs)])
@app.post("/api/chat/<room>")
@auth
def chat_send(user, room):
    if room not in ROOMS:
        return error("Room not found.", 404)
    content = clean(body().get("content"), 700)
    if not content:
        return error("Write a message first.")
    db.messages.insert_one({"sender_id": user["_id"], "room": room, "content": content, "hidden": False, "created_at": now()})
    return jsonify(ok=True), 201
@app.post("/api/reports")
@auth
def report(user):
    data = body()
    mid = data.get("message_id")
    if not isinstance(mid, str) or not ObjectId.is_valid(mid):
        return error("Invalid message.")
    if not db.messages.find_one({"_id": ObjectId(mid)}):
        return error("Message not found.", 404)
    db.reports.update_one({"message_id": ObjectId(mid), "reporter_id": user["_id"]},
        {"$setOnInsert": {"reason": clean(data.get("reason"), 250) or "Needs review", "created_at": now(), "status": "pending"}}, upsert=True)
    return jsonify(ok=True)
@app.get("/api/stats")
@auth
def stats(user):
    counts = list(db.moods.aggregate([{"$match": {"user_id": user["_id"]}}, {"$group": {"_id": "$mood", "count": {"$sum": 1}}}, {"$sort": {"count": -1}}]))
    return jsonify(moods=[{"mood": d["_id"], "count": d["count"]} for d in counts],
                   journals=db.journals.count_documents({"user_id": user["_id"]}))
def init_indexes():
    db.users.create_index("email", unique=True)
    db.moods.create_index([("user_id", ASCENDING), ("created_at", DESCENDING)])
    db.journals.create_index([("user_id", ASCENDING), ("created_at", DESCENDING)])
    db.messages.create_index([("room", ASCENDING), ("created_at", DESCENDING)])
    db.reports.create_index([("message_id", ASCENDING), ("reporter_id", ASCENDING)], unique=True)
if __name__ == "__main__":
    try:
        client.admin.command("ping")
        init_indexes()
        print("MongoDB connected: innerspace")
    except PyMongoError:
        print("MongoDB not connected. Start MongoDB or set MONGO_URI, then restart.")
    app.run(host="127.0.0.1", port=5000, debug=False)
