# Staybnb: Flask + SQLite

Public site (Urbanova-style layout, palette `#FFEB97` → `#583714`) with login for
**admin**, **owner**, **property management (staff)** and **seekers**, plus OpenStreetMap location pin editing.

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
5. Copy `.env.example` to `.env` and set a long random `SECRET_KEY`. No paid map API or API key is needed.
6. `python seed.py` (creates `instance/staybnb.db` with demo data)
7. `python app.py` → open http://127.0.0.1:5000

| Role | Email | Password |
|---|---|---|
| Admin | admin@staybnb.test | Admin#2026 |
| Owner | maria@staybnb.test | Owner#2026 |
| Property management | pedro@staybnb.test | Staff#2026 |
| Seeker | ana@staybnb.test | Seeker#2026 |

**Change or delete these demo accounts before going live.**

## 2. Who can do whatwa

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

### Property details shown to seekers

When creating or editing an accommodation, owners and admins can add facilities and house rules
in the **Details** section (one item per line). Property pages show the address and map, uploaded
photo, monthly and per-room prices, facilities, rules, room availability, and the owner's name.
Seekers can contact the owner through the inquiry form; private account email addresses are not
displayed publicly.

On the Properties page, selecting a property's photo, name, or **View property** opens its details
in a tabbed overlay with **Prices**, **Photos**, **Info**, and **Map** sections. The full detail
page remains available as a fallback if the overlay cannot load.

## 3. OpenStreetMap setup

The map picker, location atlas, dashboards, and listing pages use Leaflet and OpenStreetMap.
No paid map service, billing setup, or API key is needed. An internet connection is required to
load the map tiles and search addresses. OpenStreetMap tiles are provided under the
[OpenStreetMap tile usage policy](https://operations.osmfoundation.org/policies/tiles/), and
address search uses [Nominatim](https://operations.osmfoundation.org/policies/nominatim/).
The map displays OpenStreetMap attribution.

Owners/admins/managers (with access): click the map, drag the marker, search an address or use
*Use my location*, then save. Use the OpenStreetMap link to view the saved pin on OpenStreetMap.

### OpenStreetMap routes: change the start and target locations

The homepage's **See exactly where every place is** section shows active accommodations as target
pins and draws driving routes from the blue starting pin. The map is part of the existing homepage:
you do not need to create another page or HTML file to use it. It uses OpenStreetMap-based tiles
and OSRM for routes. Both services need an internet connection; no map API key is needed for the
homepage map.

#### Change the homepage starting location

The current default is Minglanilla, Cebu (latitude `10.2447`, longitude `123.7965`). To change it:

1. Open `map_utils.py`.
2. Set `DEFAULT_ORIGIN_LAT` and `DEFAULT_ORIGIN_LON` to the new location's decimal coordinates.
   Latitude comes first; longitude comes second. For example:

   ```python
   DEFAULT_ORIGIN_LAT = 10.3157  # Cebu City latitude
   DEFAULT_ORIGIN_LON = 123.8854  # Cebu City longitude
   ```

3. Save the file and restart the Flask app (`python app.py`). Reload the homepage.

The blue pin and all homepage routes will then use the new start point. This setting is currently
a project-wide default, not a location selector shown to homepage visitors.

#### Change a target accommodation

Each green target pin comes from that accommodation's saved latitude and longitude:

1. Sign in as its owner or an admin, then open the dashboard and edit the accommodation.
2. In **Location pin**, search for the address or click the map / drag the pin to the right spot.
   If address search is unavailable, enter latitude and longitude directly in the coordinate
   fields. Staff can move the pin only when the owner has granted location access.
3. Select **Save changes**. The map uses the saved pin for that accommodation's target and route.

Only active accommodations with both coordinates saved appear on the public homepage map. To add
another target, create an accommodation and set its location pin.

#### Use custom start and target locations in Python

Code elsewhere in this project can call `build_accommodation_map` directly. Pass the start
coordinates and a list of target accommodations. This is optional; the Flask homepage already
builds the map from the database.

```python
from map_utils import build_accommodation_map

targets = [
    {
        "name": "Sample accommodation",
        "address": "Minglanilla, Cebu",
        "lat": 10.2500,  # target latitude
        "lon": 123.8000,  # target longitude
        "price": 5000,
    }
]

map_view, routes = build_accommodation_map(
    user_lat=10.2447,       # starting latitude
    user_lon=123.7965,      # starting longitude
    accommodations=targets,
)

# Optional: save a standalone map when you want a separate HTML output.
map_view.save("my_map.html")
```

Coordinates are decimal degrees: latitude must be between `-90` and `90`, longitude between
`-180` and `180`. In the Python example, `routes` contains the successful OSRM routes sorted by
road distance. The standalone `create_accommodation_map()` helper uses the default starting point
and sample targets in `map_utils.py`; unlike the homepage, it saves `accommodation_map.html`.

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
static/js/     map.js (Leaflet/OpenStreetMap: overview / view / picker)
static/images/ image slots (see README.txt there)   static/uploads/ owner photos
```
For code responsibilities, common adjustments, setup, and verification guidance, see `PROJECT_GUIDE.txt`.
CSS files use readable multiline rules; format them with Prettier when editing.

## 6. Before going live

Set a strong `SECRET_KEY`; run behind HTTPS with `gunicorn` (not `app.run`); set `SESSION_COOKIE_SECURE=True`;
add login rate-limiting (Flask-Limiter); add password reset by email; back up `instance/staybnb.db`.
