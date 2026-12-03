# AGENTS.md

Guidance for AI coding agents working in this repository (Staybnb).

## 1. What this project is

Staybnb is a capstone/thesis accommodation-rental marketplace for Cebu,
Philippines. It is a Django JSON API plus a React single-page app.

- Backend: Django (`>=5.2,<7`; 6.x in use), Django REST Framework for newer
  endpoints, psycopg 3, PostgreSQL only.
- Frontend: React 19, React Router 7, Vite 6, Leaflet/react-leaflet 5,
  hand-written CSS. No TypeScript, Tailwind, Bootstrap, or state library.
- Auth: Django session cookies + CSRF. No JWT/DRF token auth.
- Timezone: `Asia/Manila`; currency: PHP; money is `Decimal` server-side.

The React app is the only UI; there are no Django templates
(`TEMPLATES = []`). All application data goes through `/api/`; the browser
never touches the database.

## 2. Prerequisites and commands

Run backend commands from the repository root with the local venv
(`.venv`; `.venv-1` also exists but is stale):

```powershell
# sanity checks
.\.venv\Scripts\python.exe backend\manage.py check
.\.venv\Scripts\python.exe backend\manage.py makemigrations --check --dry-run

# schema
.\.venv\Scripts\python.exe backend\manage.py makemigrations
.\.venv\Scripts\python.exe backend\manage.py migrate

# demo data (refuses to run if any user already exists)
.\.venv\Scripts\python.exe backend\manage.py seed_demo

# API on http://127.0.0.1:8000
.\.venv\Scripts\python.exe backend\manage.py runserver 8000

# tests (creates a PostgreSQL test database; DB role needs CREATE DATABASE)
.\.venv\Scripts\python.exe backend\manage.py test core
```

Frontend (Node.js 20+):

```powershell
cd frontend
npm install
npm run dev      # http://localhost:5173, proxies /api /media /static to :8000
npm run build    # writes frontend/dist (generated; never hand-edit)
npm run preview
```

There is no frontend lint or test script and no CI configuration. Verify
frontend work with `npm run build` and manual browser checks.

A `.env` file at the repo root is required (copy `.env.example`). Keys:
`SECRET_KEY`, `DEBUG`, `ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS`,
`DB_NAME`/`DB_USER`/`DB_PASSWORD`/`DB_HOST`/`DB_PORT` (or `DATABASE_URL`),
`MAYA_MODE`, `MAYA_PUBLIC_KEY`, `MAYA_SECRET_KEY`,
`MAYA_WEBHOOK_PUBLIC_KEY_1`, `MAYA_WEBHOOK_PUBLIC_KEY_2`,
`FRONTEND_BASE_URL`.

Never add a SQLite fallback: `staybnb/settings.py` deliberately raises
`ImproperlyConfigured` without PostgreSQL configuration.

## 3. Repository layout

```text
.
├── backend/
│   ├── manage.py
│   ├── staybnb/            settings, root urls (mounts /api/), wsgi/asgi
│   └── core/
│       ├── models.py       all domain models + DB constraints/indexes
│       ├── views.py        legacy plain-Django JSON views
│       ├── feature_views.py DRF views: images, reviews, pricing, payments
│       ├── urls.py         every /api/ route
│       ├── permissions.py  permissions_for(user, accommodation)
│       ├── auth.py         legacy password hash backend
│       ├── rental.py       rental dates, move-in payments, payment transitions
│       ├── tests.py        TestCase suites
│       ├── migrations/     schema history
│       └── management/commands/seed_demo.py
├── frontend/
│   ├── src/App.jsx         routes, auth bootstrap, logout
│   ├── src/main.jsx        React root + global CSS imports
│   ├── src/pages/          public pages + dashboard page
│   ├── src/components/     auth, common, dashboard, layout, maps, property
│   ├── src/services/api.js CSRF-aware fetch wrapper
│   ├── src/hooks/useLoad.js async GET/loading hook
│   ├── src/utils/app.js    TYPES, formatPrice, staffRole
│   ├── src/app.css         global tokens, reset, base and shared primitives
│   └── vite.config.js      dev proxy
├── static/images/, static/uploads/
├── instance/media/         uploaded photos (MEDIA_ROOT, gitignored)
├── DATABASE_IMPLEMENTATION.md
├── FEATURE_IMPLEMENTATION.md
├── FRONTEND_DOCUMENTATION.md
├── PROJECT_GUIDE.txt
└── README.md
```

`BASE_DIR` is three levels above `backend/staybnb/settings.py`, i.e. the repo
root; `static/`, `instance/`, and `.env` are resolved from there.

## 4. Backend architecture

### Two API styles coexist — keep them separate

1. `backend/core/views.py` — plain Django function views decorated with
   `@require_http_methods`, returning `JsonResponse`, with hand-written
   validation and `json_body`/`request_data` helpers. Covers `csrf`,
   `auth/*`, `home`, public `properties*`, inquiries, bookings, and
   `dashboard/*`.
2. `backend/core/feature_views.py` — DRF `@api_view` views with serializers
   (`ReviewSerializer`, `RentalPricingSerializer`), a
   `PageNumberPagination`, and explicit `Response(..., status=...)`. Covers
   the image API, reviews, rental pricing, payments, receipts, and the
   Maya webhook.

Rules:
- Put new endpoints in `feature_views.py` and follow the DRF pattern there.
- Fix bugs in the layer where the endpoint already lives; do not port the
  legacy views to DRF as a side effect of an unrelated task.
- Both layers use session auth. DRF's global defaults are
  `AllowAny`; endpoints opt in with `@permission_classes`, and
  `SessionAuthentication` enforces CSRF for unsafe methods. Never disable
  CSRF to "make an API call work".
- All routes are registered in `backend/core/urls.py` under `/api/`.
  `backend/staybnb/urls.py` mounts `/api/` and serves media only in DEBUG.

### Permissions

`core/permissions.py::permissions_for(user, accommodation)` returns a dict
with `details`, `location`, `manage`, `confirm_payments`, or `None`:

- admin: full access to every property.
- owner: full access to accommodations they own.
- staff: only assigned accommodations, and only permissions granted via
  `StaffPermission` codes (`edit_details`, `edit_location`,
  `confirm_cash_payments`). `manage` is always `False`.
- seeker/visitor: no dashboard access.

Staff cannot create or delete accommodations, delete rooms, or decide
bookings. Only admins manage users and system data. Always scope queries
server-side (`scoped_accommodations`, `_team_payments`, ownership checks);
never trust role/owner/amount values sent by the client.

### Core business rules

- Booking requests: seekers only, active properties only, `move_in` today or
  later, `rental_period` daily/weekly/monthly, duration 1–24, guests 1–30.
  Price always comes from `RentalPricing` (a legacy monthly row is created
  when only the old `Room`/`Accommodation` price exists). `Booking` stores
  snapshots: `rental_unit_price_snapshot`, `rental_total_amount`,
  `monthly_rent_snapshot` (legacy), `rental_end`.
- Approval: inside a transaction with `select_for_update`; the room must
  still be `available`, becomes `occupied`, other pending bookings for that
  room are declined, and one full-rent move-in payment is created. Room-less
  bookings can be approved without occupying a room.
- Move-in payments (`rental.py`): one `PaymentSchedule` row per approved
  booking for the full `rental_total_amount`, due the day before move-in;
  `add_months` clamps month-end.
- Payments: seekers pay their own approved booking's full move-in payment
  before the move-in date; the API flags it overdue after the due date and
  stops new payments once move-in has passed. One pending and one paid
  payment per payment record (DB-enforced). Cash stays pending until
  confirmed by an admin, the owner, or staff with `confirm_cash_payments`.
  Maya Checkout is created by Django; the browser return URL never mutates
  payment state. Maya webhook signatures use RSA-SHA256 over Maya's canonical
  flattened payload plus nonce, a five-minute timestamp window, either of two
  configured public keys, a canonical payment retrieval through Maya's API,
  reference/currency/amount checks, row locking, and event idempotency through
  `PaymentWebhookEvent`. Pre-Maya provider records remain `legacy_online`.
- Reviews: seekers only, one per approved booking whose `rental_end` has
  passed; ratings are 1–10. Aggregate summaries stay hidden until three
  reviews exist. Owners/staff can read but not write reviews.
- Photos: `PropertyImage` rows point at `default_storage` names under
  `uploads/`; at most one cover per accommodation (partial unique
  constraint); deleting a cover promotes the next image; uploads are
  JPG/JPEG/PNG/WEBP, 5 MB max per image.
- Money: compute on the server, store as `Decimal`, serialize as strings.
  Never derive totals from client input.

### Migrations

Never edit an applied migration; generate a new one. Models already encode
the intended constraints and indexes, and
`makemigrations --check --dry-run` should stay clean.

## 5. Frontend conventions

- CSS is co-located with the component or page that owns it. Each JSX file
  imports its own stylesheet next to it (for example `Header.jsx` imports
  `Header.css`, `HomePage.jsx` imports `HomePage.css`). `src/app.css` holds only
  global design tokens, reset/base rules, buttons, forms, and genuinely shared
  primitives such as `.panel`, `.tag`, `.card-img`, and `.map-frame`; do not
  move page-specific styles back into it. `src/main.jsx` imports Leaflet's
  stylesheet and `src/app.css` last so app-wide rules keep their cascade.
  Reuse existing class names before inventing new ones.
- Routes live in `src/App.jsx`: `/`, `/properties`, `/properties/:id`,
  `/payments`, `/login`, `/register`, `/dashboard`, plus a catch-all. The
  dashboard is guarded by `staffRole(user)`; unwrapped routes wait for the
  auth bootstrap.
- All requests go through `api()` in `src/services/api.js` (same-origin
  credentials, JSON/FormData handling, automatic CSRF token, normalized
  errors). Do not call `fetch` directly; extend `api.js` instead.
- GET pages use the `useLoad` hook; action handlers use local state and
  surface errors through `Notice` or `role="status"/"alert"` text.
- Property filters live in URL search params, not component state.
- No global state manager and no TypeScript. Data flows via props from
  `App.jsx` (for example `user`, `onLogout`) and page-local state.
- Formatting: 2 spaces, double quotes, semicolons. Some newer dashboard and
  feature components are intentionally written as compact one-line JSX
  (`RentalPricingEditor.jsx`, `PaymentManagement.jsx`, parts of
  `DashboardPage.jsx`, `GalleryModal.jsx`). Match the file you are editing;
  do not reformat whole files.
- Use `formatPrice`/`Number(...).toLocaleString()` for PHP amounts.

## 6. Testing

- Backend tests live in `backend/core/tests.py` (`TestCase`, helper
  `post_json`, `force_login`, `CsrfTests` with `enforce_csrf_checks=True`).
  Add or extend tests for every behavior change, especially permissions,
  booking/payment transitions, and validation.
- Run `manage.py test core`. It needs a PostgreSQL role that can create
  databases.
- Frontend has no automated tests: run `npm run build` and exercise the
  affected route in a browser against the Django dev server.

## 7. Repository hygiene and gotchas

- The working tree currently contains substantial uncommitted user work.
  Never `git reset`, `checkout`, `clean`, or revert files you were not asked
  to change.
- Never commit `.env`, `.venv*`, `__pycache__`, `instance/media/`,
  `static/uploads/`, `static-collected/`, `frontend/node_modules/`, or
  `frontend/dist/`.
- `.gitignore` also ignores the root `README.md` and `PROJECT_GUIDE.txt`
  (only `frontend/README.md` is tracked). Root docs are effectively local
  notes; document important changes in the tracked docs as well.
- `frontend/dist` is generated by `npm run build`; never edit it by hand.
- `backend/data.json` is an empty leftover fixture (`[]`), and `folium` is
  listed in `requirements.txt` but unused (maps are Leaflet). Leave them
  alone unless a task explicitly asks for cleanup.
- `README.md` demo credentials (`admin@staybnb.test` etc.) are public demo
  accounts; never use them in a deployed environment.
- Overdue move-in payment schedules are refreshed lazily when a relevant
  endpoint is read; there is no background worker yet. Maya Checkout sessions
  expire after one hour and can be canceled using Maya's payment API.
- Photo handling exists in both API layers:
  `/dashboard/accommodations/<id>/photos/` (legacy) and
  `/properties/<id>/images/` (DRF). The frontend uses both. Prefer the DRF
  image API for new work and keep the legacy one functioning.
- `FRONTEND_DOCUMENTATION.md` and `frontend/README.md` describe an earlier
  state of the app (before gallery/reviews/payments). Trust the code and
  `FEATURE_IMPLEMENTATION.md` when they disagree.

## 8. API map

Public / session:

```text
GET    /api/csrf/
GET    /api/auth/me/            POST /api/auth/login/  POST /api/auth/logout/
POST   /api/auth/register/
GET    /api/home/
GET    /api/properties/         GET  /api/properties/<aid>/
POST   /api/properties/<aid>/inquiries/
POST   /api/properties/<aid>/bookings/
GET,POST /api/properties/<aid>/images/     PUT,PATCH,DELETE .../images/<image_id>/
GET    /api/properties/<aid>/reviews/      GET .../reviews/summary/
GET    /api/properties/<aid>/reviews/eligible/
POST   /api/properties/<aid>/reviews/submit/
POST   /api/properties/<aid>/reviews/helpful/
PUT,PATCH,DELETE /api/reviews/<rid>/
GET,POST,PUT,PATCH,DELETE /api/properties/<aid>/pricing/
```

Dashboard and payments:

```text
GET    /api/dashboard/
GET,POST /api/dashboard/accommodations/
GET,POST,PATCH,DELETE /api/dashboard/accommodations/<aid>/
GET,POST,PATCH,DELETE .../photos/ .../rooms/ .../staff/
GET,POST /api/dashboard/requests/
GET,POST,PATCH /api/dashboard/users/       (admin)
GET    /api/dashboard/system/              (admin)
GET    /api/dashboard/payments/
GET    /api/payments/                      GET /api/payments/<id>/
POST   /api/payments/bookings/<bid>/cash/
POST   /api/payments/bookings/<bid>/maya/
POST   /api/payments/<id>/cash-confirm/    POST /api/payments/<id>/cancel/
GET    /api/payments/<id>/receipt/?download=1
POST   /api/webhooks/maya/
```

## 9. Change checklist

1. Read the relevant model, view, permission helper, and tests before editing.
2. Model change → new migration + constraints/indexes + tests.
3. Endpoint change → correct API layer, permission check, validation, tests.
4. Run `check`, `makemigrations --check --dry-run`, and `test core`.
5. Run `npm run build` for frontend changes and exercise the route.
6. Update `README.md`/`FEATURE_IMPLEMENTATION.md`/`DATABASE_IMPLEMENTATION.md`
   when commands, endpoints, schema, or env vars change.
7. Keep the diff focused: no drive-by refactors, reformatting, or dependency
   upgrades unless requested.

## 10. Mandatory Project Documentation

Before performing any coding, editing, or UI-related task:

1. Read the root `AGENTS.md` and follow all applicable project instructions.
2. Read `DESIGN.md` before making any frontend or UI changes.
3. Treat `DESIGN.md` as the primary source of truth for the website's visual design.
4. Follow its color palette, typography, spacing, layout rules, component styles, and design restrictions.
5. Do not introduce new design patterns or override existing design decisions unless explicitly requested.
6. Inspect existing components and styles before modifying them.
7. If a requested change conflicts with `DESIGN.md`, explain the conflict before proceeding.

### Documentation Priority
- `AGENTS.md`: Coding rules, project structure, development workflow, and implementation guidelines.
- `DESIGN.md`: Visual design rules, UI standards, color palette, typography, and component styling.

These documents must be consulted before every relevant task, not only when starting a new feature.
