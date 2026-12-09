# InnerSpace
## Emotion check-ins, personal journaling, community support and ambient audio

A student MongoDB CA project built with Python, Flask, PyMongo, HTML, CSS and JavaScript.

### Before running

- Python 3.10 or later
- A running MongoDB Community Server or an Atlas connection string. MongoDB Compass is a GUI client, not a database server by itself.
- An internet connection for the initial facial-expression model download; the rest of the app does not need the model.
- A camera-enabled browser for optional expression analysis (use localhost or HTTPS).

### Run in VS Code (macOS / Linux)

Open this folder in VS Code and run in its terminal:

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
export MONGO_URI="mongodb://127.0.0.1:27017"
export SECRET_KEY="$(python -c 'import secrets; print(secrets.token_hex(32))')"
python app.py
```

If using Atlas, set MONGO_URI to your own Atlas driver connection string instead. Do not share your credentials or commit them to Git. Make sure your database user and network access are configured.

### Windows PowerShell

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
$env:MONGO_URI = "mongodb://127.0.0.1:27017"
$env:SECRET_KEY = python -c "import secrets; print(secrets.token_hex(32))"
python app.py
```

Open **http://127.0.0.1:5000**. Create an account and make a check-in, journal entry or message. Collections appear in the **innerspace** database after creation. The startup console should show "MongoDB connected: innerspace". If MongoDB is temporarily unavailable, the API returns an error rather than claiming data was stored.

### MongoDB collections

| Collection | Fields | Purpose |
|---|---|---|
| users | _id, name, email, password_hash, role, verified, created_at | Registration and authorization |
| moods | _id, user_id, mood, source, created_at | Confirmed self-reported check-ins (no camera imagery) |
| journals | _id, user_id, title, content, created_at, updated_at | Private personal reflections |
| messages | _id, sender_id, room, content, hidden, created_at | Community discussion |
| reports | _id, message_id, reporter_id, reason, created_at, status | Moderation queue |

Sound presets are generated locally in the browser using Web Audio, not stored as audio files in MongoDB.

### CA demonstration

1. Register two separate test accounts and show their user documents in MongoDB Compass. Passwords are stored as hashes.
2. Open Emotion check-in. Enable the camera and analyze a single face, or choose a mood manually. Confirm your own mood and save it.
3. Open My journal, create an entry, edit it and then delete it. This demonstrates insert, find, update and delete.
4. Use two browsers (or an incognito window) with different accounts. Send a message in the shared Community Lounge and observe the other browser update within a few seconds.
5. Report a message, inspect the reports collection, and optionally hide a test message using the admin CLI.
6. Return to Overview: the mood frequency breakdown uses a MongoDB aggregation pipeline.
7. Visit Sound sanctuary and play an ambient sound, adjust volume, stop it, and optionally start/stop the breathing rhythm.

Example MongoDB Shell commands:

```javascript
use innerspace
show collections
db.users.find({}, {name:1, role:1, verified:1})
db.moods.find().sort({created_at:-1})
db.journals.find({}, {title:1, created_at:1})
db.messages.find({room:"general",hidden:false}).sort({created_at:-1})
db.moods.aggregate([{$group:{_id:"$mood", count:{$sum:1}}},{$sort:{count:-1}}])
db.reports.find({status:"pending"})
```

Only use fictional demonstration data when presenting a classroom project.

### Professional verification and moderation

New accounts are ordinary members, and the client cannot assign professional roles. After independently checking credentials, an administrator with local database access can run:

```sh
python admin.py verify person@example.com therapist
python admin.py revoke person@example.com
python admin.py reports
python admin.py hide MESSAGE_OBJECT_ID
```

The verification command requests confirmation that an independent credentials check was performed. No real consultants or therapists are enrolled by default. Do not mark fictional accounts as actual verified professionals.

### Architecture

Camera → on-device face-api.js expression classifier → user confirmation → Flask API → MongoDB.
Journal, chat, reports and stats use JSON API endpoints and MongoDB. Chat uses polling every three seconds when open. Sound generation is entirely local.

### Boundaries

This is a classroom prototype, not a medical product. Facial expressions are not reliable proof of a person's inner emotional state; the classifier recognizes visual patterns, and users select their own mood. The browser does not send or persist camera frames. Journals are access-controlled by account, not end-to-end encrypted. Community messages are shared with signed-in members, not private therapy. This is not an emergency service. Before real-world deployment, add HTTPS, secure cookies, persistent secrets, rate limits, account recovery, stronger moderation and crisis procedures, professional credential verification, retention/deletion policies, consent, accessibility review and security testing.

The expression model loads a pinned face-api.js release from jsDelivr and its associated weights. If unavailable or blocked, manual check-ins still work. The app does not need an OpenAI API key.

References:
- PyMongo: https://www.mongodb.com/docs/languages/python/pymongo-driver/current/
- face-api.js: https://github.com/justadudewhohacks/face-api.js

### Validation

Python modules and JavaScript have been syntax-checked. Running the complete system requires installing Flask/PyMongo and connecting to MongoDB, and camera inference requires a browser and model access.

The Community Lounge combines the existing three legacy room histories into one chronological feed (latest 60 visible messages), without moving or deleting old documents. New messages use the general room. Mood memes are the seven supplied cat photographs, mapped to the seven model expressions, with optional pinned captions.
