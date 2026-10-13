# Staybnb: Flask + SQLite

Public site (Urbanova-style layout, palette `#FFEB97` → `#583714`) with login for
**admin**, **owner**, **property management (staff)** and **seekers**, plus Google Maps pin editing.

## 1. Run it in VS Code

1. Install **Python 3.10+** and VS Code with the extensions *Python*, *SQLite Viewer* and *Prettier*.
2. `File > Open Folder…` → this folder. Open a terminal (`Ctrl+` `` ` ``).
3. Create and activate a virtual environment:
   ```
   python -m venv .venv
   .venv\Scripts\activate        (Windows)
   source .venv/bin/activate     (Mac / Linux)
   ```
   Then `Ctrl+Shift+P` → *Python: Select Interpreter* → choose `.venv`.
4. `pip install -r requirements.txt`
5. Copy `.env.example` to `.env`, set a long random `SECRET_KEY` and your `GOOGLE_MAPS_API_KEY`.
6. `python seed.py` (creates `instance/staybnb.db` with demo data)
7. `python app.py` → open http://127.0.0.1:5000

| Role | Email | Password |
|---|---|---|
| Admin | admin@staybnb.test | Admin#2026 |
| Owner | maria@staybnb.test | Owner#2026 |
| Property management | pedro@staybnb.test | Staff#2026 |
| Seeker | ana@staybnb.test | Seeker#2026 |

**Change or delete these demo accounts before going live.**

## 2. Who can do what

| | Admin | Owner (own listings) | Property mgmt (assigned) | Seeker |
|---|---|---|---|---|
| Users & accounts, system page | ✅ | | | |
| Add / delete accommodation | ✅ | ✅ | | |
| Edit details (name, price, photo) | ✅ | ✅ | only if granted | |
| **Place / move map pin** | ✅ | ✅ | only if granted | |
| Rooms and availability | ✅ | ✅ | ✅ (cannot delete rooms) | |
| Inquiries | ✅ | ✅ | ✅ | can send |
| Approve / decline bookings | ✅ | ✅ | view only | can request |
| Grant staff access | ✅ | ✅ | | |

Owners grant a manager access per property under **Accommodations → Staff access**. The rules
live in one place: `security.py` (`perms`). Change them there.

## 3. Google Maps setup

1. console.cloud.google.com → create a project → enable billing (Maps has a free monthly credit).
2. Enable **Maps JavaScript API** and **Geocoding API** (address search).
3. Credentials → Create API key → restrict it to *HTTP referrers*: `http://127.0.0.1:5000/*` (add your real domain later) and to those two APIs.
4. Put it in `.env` as `GOOGLE_MAPS_API_KEY`. Without a key the site still works; maps show a notice and you can type latitude/longitude by hand.

Owners/admins/managers (with access): click the map, drag the marker, search an address or use
*Use my location*, then Save. Everyone gets a **Get directions** link that opens Google Maps navigation.

## 4. Which database?

**SQLite is the right choice to start.** It is built into Python, needs no server, is one file you can open in VS Code, and handles a boarding-house system with hundreds of users comfortably.

Move to **PostgreSQL** (with the PostGIS extension for "nearest to me" searches) when you have: many people writing at the same time, several app servers, or you deploy somewhere with no persistent disk. The schema is plain SQL, so the move is mostly changing the connection code in `db.py` (or switching to SQLAlchemy at that point).

## 5. Layout

```
app.py  config.py  db.py  security.py  schema.sql  seed.py
routes/        public.py  auth.py  dashboard.py
templates/     public/  auth/  dashboard/  partials/
static/css/    global header navigation hero about projects showcase insights
               skills contact footer listing auth dashboard
static/js/     map.js (Google Maps: overview / view / picker)
static/images/ image slots (see README.txt there)   static/uploads/ owner photos
```
CSS is written compactly; in VS Code turn on Prettier (*format on save*) to expand it to one property per line.

## 6. Before going live

Set a strong `SECRET_KEY`; run behind HTTPS with `gunicorn` (not `app.run`); set `SESSION_COOKIE_SECURE=True`;
add login rate-limiting (Flask-Limiter); add password reset by email; back up `instance/staybnb.db`.
