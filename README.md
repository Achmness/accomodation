# Staybnb

Staybnb is a Django-powered accommodation platform with a React single-page
frontend. The Django API handles accounts, permissions, properties, rooms,
inquiries and booking requests; React powers the public listings and staff
dashboards. Data is stored in SQLite by default.

## Run locally

Requirements: Python 3.10+ and Node.js 20+.

1. Create and activate a Python virtual environment:

   ```powershell
   python -m venv .venv
   .venv\Scripts\activate
   ```

2. Install backend requirements and configure `.env`:

   ```powershell
   pip install -r requirements.txt
   if (-not (Test-Path .env)) { Copy-Item .env.example .env }
   ```

   Set `SECRET_KEY` to a long random value before using the app beyond local
   development.

3. Apply Django migrations:

   ```powershell
   python backend\manage.py migrate
   ```

4. To carry over users, properties, rooms, assignments, inquiries and bookings
   from the previous Flask app, run:

   ```powershell
   python backend\manage.py import_legacy
   ```

   The command reads `instance\staybnb.db` and imports into the new
   `instance\staybnb-django.db`. It is safe to run again and leaves the original
   database untouched. Legacy passwords are verified on first login and
   upgraded to Django's password format.

   For an empty installation instead, add sample accounts and listings:

   ```powershell
   python backend\manage.py seed_demo
   ```

5. Start the Django API in one terminal:

   ```powershell
   python backend\manage.py runserver 8000
   ```

6. Start the React app in another terminal:

   ```powershell
   cd frontend
   npm install
   npm run dev
   ```

   Open the Vite URL shown in the terminal (normally
   `http://localhost:5173`). Vite proxies `/api`, `/media` and `/static` to
   Django. See [frontend/README.md](frontend/README.md) for the frontend
   structure, routes and API workflow.

For the demo dataset, accounts are:

| Role | Email | Password |
|---|---|---|
| Admin | `admin@staybnb.test` | `Admin#2026` |
| Owner | `maria@staybnb.test` | `Owner#2026` |
| Property management | `pedro@staybnb.test` | `Staff#2026` |
| Seeker | `ana@staybnb.test` | `Seeker#2026` |

Change or delete demo accounts before deployment.

## Features

- Public home page, property search/filter/sort, detail pages, map pins and
  monthly pricing.
- Seeker registration, property inquiries and booking requests.
- Admin, owner and staff dashboards with role-scoped property access, room
  availability, inquiry handling and booking decisions.
- Admin account management; owners/admins can grant staff access and choose
  whether staff may edit property details or location.
- OpenStreetMap maps with Leaflet. Map tiles require an internet connection.

## Configuration

`.env` supports:

- `SECRET_KEY` — Django signing key.
- `DEBUG` — defaults to `true` for local development.
- `ALLOWED_HOSTS` — comma-separated host names.
- `CSRF_TRUSTED_ORIGINS` — comma-separated trusted origins; defaults to the
  local Vite development origins.
- `DATABASE` — optional SQLite database path; defaults to
  `instance\staybnb-django.db`.
- `LEGACY_DATABASE` — optional source path for `import_legacy`.

The React interface displays property pins directly using
Leaflet/OpenStreetMap.

## Deployment

Use Django's WSGI/ASGI application behind a production server, set
`DEBUG=false`, configure `ALLOWED_HOSTS`, use HTTPS and a strong `SECRET_KEY`,
run `python backend\manage.py collectstatic`, and serve the React `frontend\dist`
build alongside the API. Serve collected static files and uploaded photos from
a persistent, appropriately protected storage location. SQLite is suitable for
local and small single-instance deployments; consider PostgreSQL for concurrent
writes or multi-instance hosting.
