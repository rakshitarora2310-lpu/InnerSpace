"""Local administrator CLI. Do not mark anyone verified without checking credentials."""
import argparse
from app import db, ObjectId
p = argparse.ArgumentParser()
sub = p.add_subparsers(dest="action", required=True)
v = sub.add_parser("verify")
v.add_argument("email")
v.add_argument("role", choices=["therapist", "consultant"])
r = sub.add_parser("revoke")
r.add_argument("email")
sub.add_parser("reports")
h = sub.add_parser("hide")
h.add_argument("message_id")
sub.add_parser("indexes")
a = p.parse_args()
if a.action in ("verify", "revoke"):
    if a.action == "verify" and input("Have you independently verified this person's credentials? Type YES: ") != "YES":
        raise SystemExit("Cancelled.")
    update = {"verified": a.action == "verify", "role": a.role if a.action == "verify" else "member"}
    print(db.users.update_one({"email": a.email.lower()}, {"$set": update}).matched_count, "account(s) matched")
elif a.action == "reports":
    for report in db.reports.find({"status": "pending"}):
        print(report)
elif a.action == "hide":
    mid = ObjectId(a.message_id)
    print(db.messages.update_one({"_id": mid}, {"$set": {"hidden": True}}).matched_count, "message(s) matched")
    db.reports.update_many({"message_id": mid}, {"$set": {"status": "reviewed"}})
else:
    from app import init_indexes
    init_indexes()
    print("Indexes created.")
