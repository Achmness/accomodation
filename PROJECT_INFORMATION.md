# Staybnb Real Estate — Project Knowledge Reference

**Purpose:** consolidated, source-grounded reference for understanding and continuing development of Staybnb.

**Reviewed:** 2026-11-24  
**Status labels:** **Verified** means visible in the current repository source; **Conversation decision** means explicitly requested or decided in the conversation; **Documented** means stated in project documentation but not necessarily independently runtime-tested; **Recommendation** is a proposed next step; **Unknown/unverified** means the available local evidence cannot establish the fact.

This document summarizes the current code and the project materials available in this workspace. It does not replace source code. For implementation details, the code paths named below are authoritative. Do not treat planned requirements, screenshots, previous assistant conclusions, or older documentation as proof that a feature works in the current deployment.

## 1. Project Overview

**Official project name:** Staybnb Real Estate (also referred to as Staybnb Real Estate Accommodation Finder). **Verified** in `DESIGN.md`, `README.md`, and the UI.

**What it does:** Staybnb is a web marketplace for finding rental accommodations. Visitors and seekers browse active properties, compare prices, photos, facilities, rooms and locations, contact a property team, and request a stay. Owners and authorized staff maintain listings and handle inquiries/booking requests. Admins manage accounts and system-wide data. Approved bookings require one full-rent move-in payment through cash or Xendit hosted Payment Link.

**Project framing:** The implemented problem is the fragmented process of finding a place, judging its location and information, and communicating with its property team. This phrasing is derived from the product and website copy; no separate formal thesis problem-statement document was found in the inspected root files.

**Target roles:** seeker, owner, admin, and staff (called “property manager” in some UI copy). Public visitors can browse without an account.

**Geographic scope:** The latest explicit user decision limits the initial system to accommodations in Minglanilla, Cebu. Current code validates the city name and a coordinate envelope, and filters public discovery/markers accordingly. Exact boundary limitations are described in Sections 5 and 18.

## 2. Project Background and Rationale

The product emphasizes actionable listing information: rent, room availability, map pins, photos, rules and facilities. It adds account-based management for owners/staff and moves beyond a static directory by allowing inquiries, booking decisions, rental pricing, move-in payments, payment verification, receipts, and booking-based reviews.

The design direction is warm earthy/terracotta: cream and beige surfaces, dark chocolate-brown text, terracotta emphasis, and a serif/sans-serif pairing. `DESIGN.md` is the visual source of truth. It prohibits gradients. The map itself retains OpenStreetMap’s map colors.

## 3. Problem Statement

**Confirmed product need:** provide a single place where prospective tenants can discover accommodations, assess actual location and rental information, and contact the responsible property team; provide owners/admins/staff a role-scoped way to manage listing details, rooms and requests.

**Not found:** an approved academic problem statement, research questions, hypotheses, or formal evaluation instrument. These should be supplied by the project author before being represented as thesis-approved wording.

## 4. Project Objectives

The following are product objectives derived from current behavior, not a separately approved objective list:

1. Make active accommodation listings searchable and comparable.
2. Show location using owner-provided coordinates and Leaflet/OpenStreetMap.
3. Let seekers submit inquiries and booking requests.
4. Let property teams maintain accommodation/room data and decide eligible requests according to their permissions.
5. Support daily, weekly and monthly rates, booking price snapshots, move-in payments and auditable payment records.
6. Collect reviews only from seekers with completed approved bookings.
7. Keep the public discovery scope initially within Minglanilla, Cebu.

## 5. Scope and Limitations

### Implemented scope

- React single-page frontend and Django JSON API.
- Public browsing, URL-driven property filters/sorting, property detail experience, image gallery, reviews, map and property inquiries.
- Seeker booking requests for a room or without a selected room; owners/admins approve or decline.
- Owner/admin/staff dashboards, role-based data scope, staff permissions, room management and staff assignments.
- Accommodation/room rental rates by day, week or month; server-calculated totals and move-in payment records.
- Cash payment requests and confirmation; Xendit Payment Session hosted checkout and verified webhook processing.
- Session-cookie authentication, CSRF protection, PostgreSQL schema/migrations, media uploads.

### Delimitation and implementation caveats

- **Conversation decision:** the initial research area is Minglanilla only. Current property registration accepts the city name Minglanilla and validates coordinates against an approximate rectangular envelope. Public property search, home featured listings and map markers filter to the Minglanilla city value; marker code also checks the envelope.
- **Not an exact administrative boundary:** a rectangle cannot prove that a point lies inside the municipality polygon. Coordinates just across a boundary could fall inside the envelope. No municipal boundary geometry was found in the project. A polygon from an authoritative dataset is needed for strict point-in-boundary validation.
- **Seed-data conflict:** `backend/core/management/commands/seed_demo.py` directly inserts demo properties in Mandaue City, Cebu City and Lapu-Lapu City. Those rows bypass request validation and are excluded from public search under the current Minglanilla-only query. Update or replace the seed data before using it to demonstrate the current delimitation.
- Visitors can browse public listings; booking requires an authenticated seeker. Contact inquiries accept visitor-submitted name/email/message as well as an optional logged-in seeker association.
- No automatic accommodation discovery exists. Map markers are built from stored accommodation coordinates.
- No notifications model, email/SMS delivery pipeline, or background job worker was found. UI notices are inline status/error messages. Overdue move-in payments are refreshed lazily on relevant reads.
- No verified production host/provider, backup policy, monitoring setup, or deployment automation was found. `README.md` contains deployment guidance, not proof of deployment.

## 6. Target Users and User Roles

| Role | Responsibilities and access | Restrictions / implementation |
|---|---|---|
| Visitor | Browse home, search active properties, view public details, photos and reviews, send an inquiry. | No dashboard access and cannot book or submit a verified review. Django sessions still identify an anonymous request. |
| Seeker | Register/sign in, search/view, send inquiries, request a booking, view own move-in payments/history/receipts, make cash or Xendit online payment, review an eligible completed stay. | Cannot manage property data or approve bookings. Payment endpoints scope to the authenticated tenant's approved booking and stop accepting payment after move-in. |
| Owner | Manage owned accommodations, rooms, photos, rental rates, assigned staff, inquiries and booking decisions; view/confirm own property payments. | Server checks ownership through `permissions_for()` and property-scoped queries. Cannot act on other owners’ data. |
| Staff | Work only on assigned properties, see scoped dashboard requests/payments, edit details/location when granted, confirm cash only when explicitly granted. | `manage` is always false for staff. They cannot create/delete properties, delete rooms, or decide bookings. Permission codes are `edit_details`, `edit_location`, and `confirm_cash_payments`. |
| Admin | System-wide property access, account/user management, staff and booking administration, payment oversight. | Sensitive actions remain on Django endpoints; hiding a React tab is not authorization. |

`core.permissions.permissions_for(user, accommodation)` is the shared property-scope rule. Frontend `staffRole(user)` is only for navigation/route presentation; the backend remains authoritative.

## 7. Functional Requirements

### Confirmed and implemented

- Property browsing with text query, type, maximum monthly price and sorting; public results are server-filtered to active Minglanilla listings.
- Property detail data includes photos, rental pricing, rooms, location, facilities, rules and owner-facing contact/booking interfaces.
- Multiple accommodation/room photos with category, caption, display order and an accommodation cover image.
- Review submission based on a seeker’s approved booking after its end date; one review per booking; 1–10 overall and optional category ratings.
- Server-derived review averages, rating bands and category samples; language filter values come from actual rows; paginated reviews.
- Booking request validation and status transitions; approval of a room booking marks that room occupied and declines other pending requests for the same room.
- Booking status includes `cancelled`; owner/admin can cancel a still-pending request. Later decisions on a non-pending request return a conflict. No seeker-facing booking-cancel route is registered.
- Daily/weekly/monthly pricing and one full-rent move-in payment based on approved booking snapshots.
- Cash remains pending until an authorized person confirms receipt; successful payments create a receipt.
- Xendit Payment Session hosted checkout creation and webhook processing with callback-token, canonical session/payment status, amount/currency/reference, row-locking, and idempotency checks in source.
- Admin account management; owner-managed staff assignments and per-property permission rows.

### Not implemented or not verified

- **AI review summaries:** no AI service/client/model is present. Summary data is normal aggregation and selected snippets from genuine reviews. Aggregate summary content is withheld until three reviews exist.
- **Automated notifications:** not found.
- **Scheduled overdue/checkout worker:** not found; status refresh is lazy.
- **Relevance ranking:** “relevant” sorts by newest; there is no relevance algorithm for individual reviews.
- **Xendit account and webhooks:** The user confirmed Test Mode and showed the Dashboard webhook verification-token page. No secrets were read or shared. Test Mode API credentials and callback token must be configured locally; no real Xendit transaction has been verified.
- **Cross-browser account favorites:** gallery favorites use browser `localStorage`, not a server-side favorite model.
- **Analytics/report exports:** admin overview exposes counts/recent account summaries; no report export or analytics pipeline was found.

## 8. System Features and Modules

| Feature/module | How it works | Main users / dependencies |
|---|---|---|
| Home and featured properties | `HomePage` loads `/api/home/`; renders metrics, featured `PropertyCard`s, categories, map, marketing sections and footer. | Public; depends on active accommodation/room data and property photos. |
| Search and map | `Header` stores query filters in URL search params; `PropertiesPage` reloads `/api/properties/` and renders results plus `LocationMap`. | Public; backend filters active Minglanilla rows; map uses stored coordinates and OSM tiles. |
| Property details | `PropertyDetailsPage` loads one detail payload; displays location, rates, gallery, facilities, rules, rooms and booking/inquiry forms. Its `GalleryModal` can open at Photos/Prices/Reviews/Info/Map. | Public; booking requires seeker session; property response joins related database records. |
| Image gallery/management | `PropertyImage` stores media path and metadata; files go through Django `default_storage` under media. Owners and appropriately authorized staff can upload/update/delete. Gallery categories/counts derive from image rows. | Owner/staff manage; public view. Room images use optional `room` FK while retaining the accommodation FK. |
| Booking lifecycle | Seeker request uses server rental pricing and snapshots; owner/admin decision is transactional. For a room, approval locks/checks availability, occupies it, declines competing pending requests and creates the move-in payment. | Seeker, owner, admin; depends on room status, rates, booking and the move-in payment. Staff cannot decide. |
| Rental pricing | Owner/authorized detail staff maintain active rates for property or room by period and minimum duration. | Owner/staff; serializer ensures selected room belongs to the accommodation. |
| Payment and receipt | Payment rows link tenant, booking and the internal move-in payment record. Cash awaits manual confirmation; Xendit state changes only after callback-token validation and canonical API payment verification. Paid transition marks the move-in payment paid and creates one receipt. | Seeker and scoped property team/admin; depends on the approved booking and payment permissions. |
| Reviews | Review records link one-to-one to Booking; backend checks completed approved booking ownership. Summary endpoint computes dynamic values; feedback is one per user/property. | Public read; seeker submit/edit/delete own review. Owner/staff read only. |
| Dashboard | `DashboardPage` loads role-scoped data and composes Overview, accommodations/editor, requests, staff access, user/system management and payment management. Current worktree UI also includes request/payment filters, detail modals, status badges, payment summaries and transaction history. | Admin/owner/staff; endpoint scope enforced server side. |

## 9. System Workflows

### Seeker registration and browsing

1. User opens `/register`; `AuthPage` sends name/email/password/confirmation and selected role (`seeker` or `owner`) to `/api/auth/register/`.
2. Django validates fields, creates the user with Django password hashing, logs them into a session, and returns a user payload.
3. `App` bootstraps CSRF and `/api/auth/me/` on load. `Header` presents role-aware navigation.
4. Home/search pages call the Django APIs via `api()`. Search filters are encoded in the URL; the backend returns matching property records and aggregate review values.
5. The detail route fetches `/api/properties/<id>/`; the seeker can inspect photos/prices/map/reviews, send an inquiry or submit a booking request.

### Booking and payment

1. Seeker submits rental period, duration, move-in date, optional room, guest count and note.
2. Django checks seeker role, property, date, period, quantity, room availability and configured rate. It calculates the total and stores a rent/rental snapshot; the client’s displayed estimate is not authoritative.
3. Owner/admin approves or declines. Approval is transactional; a room must still be available. Approval creates one full-rent move-in payment due the day before move-in.
4. The seeker dashboard displays the full amount, due date, paid/remaining balance, and history. The server makes the payment payable only while the booking is approved, unpaid, and the move-in date has not passed.
5. Cash selection creates a pending payment; an owner/admin/authorized staff member verifies cash. Xendit selection creates/reuses a hosted Payment Session. Xendit success/cancel returns redirect through Django to the seeker dashboard's Rental payments sidebar tab; returns do not mark a payment paid.
6. Xendit callback-token validation, canonical session/payment retrieval, amount/reference/currency checks, and idempotency precede payment/schedule transition and receipt creation. The UI reads current state from `/api/payments/`.

### Owner/staff operations

1. Owner creates an accommodation and rooms, sets location/rental prices, uploads images, and can assign an active staff user by email.
2. Owner chooses staff permission codes per property.
3. Assigned staff query only their assigned accommodation IDs; actions additionally require the matching permission. Owners/admins handle booking decisions; assigned staff cannot.
4. Owner/staff handle inquiries, update permissible property data, and view payment information in scoped dashboards.

### Admin operations

Admin dashboard uses `/api/dashboard/users/` for account creation/role/active changes and `/api/dashboard/system/` for system counts and database name. Admin can manage properties and requests across the system.

## 10. Non-Functional Requirements

**Verified in source/configuration:** CSRF middleware and `SessionAuthentication`; `HttpOnly` session cookies, `SameSite=Lax`, secure cookies when `DEBUG=false`; Django password validation/hashers; server-side authorization and input validation; PostgreSQL relational constraints/indexes; `Decimal` money; transaction and row locks around important payment/approval transitions; media type/size checks; Manila timezone; React responsive styles.

**Not established:** production HTTPS enforcement beyond cookie secure setting, backup/restore drills, monitoring/alerting, rate limiting, formal accessibility audit, load/performance benchmarks, high availability, retention/privacy policy, and compliance review. These require deployment and organizational decisions.

## 11. Technology Stack

| Technology | State and purpose |
|---|---|
| Python / Django 5.2–6.x | Confirmed backend framework; settings show Django 6.1.3 environment and Django JSON endpoints. |
| Django REST Framework | Confirmed for image, review, pricing and payment feature endpoints; legacy endpoints remain plain Django. |
| PostgreSQL / psycopg 3 | Intended and selected when DB_* variables are used; `requirements.txt` includes psycopg. With no URL, settings require `DB_NAME` and explicitly choose PostgreSQL. |
| React 19 / React DOM | Confirmed client UI. |
| React Router 7 | Routes, links, query parameters and route IDs. |
| Vite 6 / React plugin | Dev server/build; proxies `/api`, `/media`, `/static` to Django in development. |
| Leaflet 1.9 / React Leaflet 5 | Interactive map markers, popups, pin selection; tiles from OpenStreetMap. |
| `requests` | Django-to-Xendit Payment Session and status APIs; legacy Maya calls remain only for pending historical records. |
| `dj-database-url`, `python-dotenv` | Database URL parsing and root `.env` loading. |
| Handwritten CSS | Global tokens in `frontend/src/app.css`; component/page styles colocated. |
| Xendit Payment Session | Current hosted-checkout integration. Test Mode setup is user-confirmed; successful live/provider delivery is unverified. |
| Deployment/hosting | Unknown. README gives general Django/static/media/PostgreSQL guidance only. |

There is no TypeScript, Tailwind, Bootstrap, frontend state library, frontend database driver, JWT auth, or Xendit browser SDK. `folium` is listed in `requirements.txt` but current map rendering uses Leaflet; it appears unused.

## 12. Database Design

The source schema lives in `backend/core/models.py`; migrations are in `backend/core/migrations/`. Primary keys are Django BigAutoFields by default unless specified. Important foreign keys and deletion behavior:

| Model/table | Important columns | Relationships / rules |
|---|---|---|
| `User` | `name`, unique `email`, `password`, `role`, `is_active`, `is_staff`, `created_at` plus `PermissionsMixin` fields | Custom email login; role check (`admin/owner/staff/seeker`); role/active index. |
| `Accommodation` | `owner`, `name`, `type`, descriptive text, `address`, `city`, integer `price`, optional `lat/lng`, `status`, `featured`, `created_at` | Owner FK cascades; status/type/coordinate checks; indexes for status/type/price, featured order and newest order. |
| `Room` | accommodation, `label`, `room_type`, integer `price`, `status` | Accommodation delete cascades; status check; `(accommodation,status)` index. |
| `StaffAssignment` | staff, accommodation | Both cascade; unique staff/property pair. |
| `StaffPermission` | assignment, constrained permission `code` | Assignment cascade; unique assignment/code; code check. |
| `PropertyImage` | accommodation, optional room, media path, caption, category, sort order, cover flag, created time | Accommodation cascade; room deletion sets room null; one cover per accommodation via conditional unique constraint; category check/order index. |
| `Inquiry` | accommodation, optional seeker, name/email/message/status/time | Property delete cascades; seeker delete sets null; status check and property/status index. |
| `Booking` | accommodation, optional room, seeker, move-in/note/status, monthly rent snapshot, rental period/duration/end, unit/total snapshots, currency, guests, time | Property/seeker deletion cascades; room deletion sets null. One property/status and room/status index; checks period, status, amounts, duration and guest count. |
| `RentalPricing` | accommodation, optional room, period, decimal price, minimum duration, active, timestamps | Property/room cascade. Partial unique active property-period or room-period; model validation checks room belongs to property. |
| `PaymentSchedule` | booking, decimal amount, due date/status/paid time | Internal single full-rent move-in payment record. Booking delete protected; positive amount and status checks; status/due-date index. |
| `Payment` | booking, schedule, tenant, decimal amount, method/status, unique public reference, unique optional idempotency/provider IDs, checkout URL, verifier, paid/expiry/timestamps | Related financial records use `PROTECT`; positive amount/method/status checks; at most one pending and one paid payment per schedule; tenant recent and status/method indexes. |
| `PaymentReceipt` | one-to-one payment, unique receipt number, issued time | Payment delete protected; one receipt per payment. |
| `PaymentWebhookEvent` | unique event ID, type, processing state, payload hash, received/processed times, error | Event idempotency record; status/received index. |
| `Review` | one-to-one booking, accommodation, reviewer, rating/text/language/display name/source, optional category ratings, timestamps | Booking/accommodation/reviewer deletes protected; overall/category 1–10 constraints; accommodation/date, rating and language indexes. |
| `ReviewSummaryFeedback` | accommodation, user, helpful, updated time | Both cascade; unique user/property vote. |

### Relationship sketch

```mermaid
erDiagram
  USER ||--o{ ACCOMMODATION : owns
  USER ||--o{ STAFF_ASSIGNMENT : assigned
  ACCOMMODATION ||--o{ STAFF_ASSIGNMENT : has
  STAFF_ASSIGNMENT ||--o{ STAFF_PERMISSION : grants
  ACCOMMODATION ||--o{ ROOM : contains
  ACCOMMODATION ||--o{ PROPERTY_IMAGE : displays
  ROOM o|--o{ PROPERTY_IMAGE : optionally_tags
  ACCOMMODATION ||--o{ INQUIRY : receives
  USER o|--o{ INQUIRY : sends
  ACCOMMODATION ||--o{ BOOKING : receives
  ROOM o|--o{ BOOKING : requested
  USER ||--o{ BOOKING : submits
  ACCOMMODATION ||--o{ RENTAL_PRICING : defines
  ROOM o|--o{ RENTAL_PRICING : overrides
  BOOKING ||--o{ PAYMENT_SCHEDULE : splits_into
  BOOKING ||--o{ PAYMENT : records
  PAYMENT_SCHEDULE ||--o{ PAYMENT : settled_by
  USER ||--o{ PAYMENT : tenant
  PAYMENT ||--o| PAYMENT_RECEIPT : issues
  BOOKING ||--o| REVIEW : verified_review
  ACCOMMODATION ||--o{ REVIEW : receives
  USER ||--o{ REVIEW : writes
  ACCOMMODATION ||--o{ REVIEW_SUMMARY_FEEDBACK : receives
  USER ||--o{ REVIEW_SUMMARY_FEEDBACK : votes
```

**Storage:** Property image rows store a storage path; uploaded file bytes are kept under Django `MEDIA_ROOT` (`instance/media/` locally), not inside PostgreSQL. PostgreSQL stores relational application data. Static assets under root `static/images/` are separate from uploaded media.

**Query/index strategy:** explicit indexes support listing ordering/filter patterns, room availability, dashboard requests, payment status/history, reviews and image ordering. Foreign keys and unique constraints add supporting indexes. The public search uses `icontains` substring matching; normal B-tree indexes do not accelerate it. Docs report `pg_trgm` is not installed because the database role cannot create extensions; consider only after examining actual query plans.

**Database state not verified:** current migration model state reports `No changes detected`; however, the environment could not connect to `127.0.0.1:5432`, so this review could not inspect actual database contents or migration application state. The local `.env` was not opened to avoid exposing credentials. No SQLite database file was found in the enumerated project files.

**PostgreSQL-only enforcement discrepancy:** `backend/staybnb/settings.py` uses PostgreSQL when `DB_NAME` is configured, but when `DATABASE_URL` is set it passes the URL directly to `dj_database_url.parse()` and does not assert that the parsed engine is PostgreSQL. A local read-only parser check confirmed that `sqlite:///db.sqlite3` is accepted and produces a SQLite engine configuration. Therefore the code does not fully enforce the documented “PostgreSQL only” rule. The private `.env` was not read, so the database engine selected by this particular installation remains unknown. This conflicts with the PostgreSQL-only requirement in `AGENTS.md` and past user decisions.

## 13. System Architecture

```mermaid
flowchart LR
  Browser[React SPA<br/>Vite in development] -->|same-origin /api, session cookie, CSRF| Django[Django JSON API]
  Browser -->|Leaflet tiles| OSM[OpenStreetMap tile service]
  Django -->|ORM + migrations| PG[(PostgreSQL)]
  Django -->|default_storage media paths| Media[(instance/media or configured storage)]
  Django -->|Payment Session API| Xendit[Xendit Hosted Checkout]
  Xendit -->|callback token webhook| Django
```

In local development Vite proxies API/media/static paths to Django. In production, a reverse proxy/web server must serve the React build, route `/api/` to Django, and serve persistent media/static storage. No direct browser-to-database connection exists.

The backend deliberately has two endpoint styles. `core/views.py` uses ordinary Django views, manual validation and `JsonResponse`; `core/feature_views.py` uses DRF decorators, serializers and `Response`. New feature endpoints should follow the latter; bugs should be fixed in their existing layer.

### Repository structure and responsibility

```text
backend/
  manage.py                    Django command entry point
  staybnb/                     project settings, root URL config, WSGI/ASGI
  core/                        application domain and API
    models.py                  database schema and constraints
    views.py                   legacy JSON endpoints and dashboard workflows
    feature_views.py           DRF images/reviews/rates/payments/webhook endpoints
    permissions.py             role and property scope helper
    rental.py                  date math, move-in payments, payment state transitions
    auth.py                    Django auth plus legacy password compatibility
    urls.py                    /api route registry
    tests.py                   Django backend tests
    migrations/                schema history (including current untracked 0011)
    management/commands/       demo seeder
frontend/
  index.html, package.json, vite.config.js
  src/App.jsx, main.jsx        route/auth shell and React entry point
  src/pages/                   home, search, details, auth, payment, dashboard pages
  src/components/              auth, common, dashboard, layout, maps and property UI
  src/services/api.js          CSRF-aware same-origin API helper
  src/hooks/useLoad.js         async page-load state helper
  src/utils/app.js             types, price formatting and role helper
  src/app.css                  global tokens, reset and shared primitives
static/images/                 checked-in site/static visual assets
instance/media/                local uploaded media (ignored/generated)
```

Root references include `AGENTS.md` (engineering instructions), `DESIGN.md` (UI system), `FEATURE_IMPLEMENTATION.md` (gallery/review/rent/payment notes), `DATABASE_IMPLEMENTATION.md` (schema/index/migration notes), `FRONTEND_DOCUMENTATION.md` (frontend notes with stale sections), `README.md` (setup/deployment), and `requirements.txt`. `backend/data.json` is an empty leftover fixture, not the live database. The root `.env` is present but was not read.

## 14. API and Third-Party Integrations

All paths below are prefixed `/api/`. Full route registrations are in `backend/core/urls.py`.

| Method and path | Purpose/access (source behavior) |
|---|---|
| `GET /csrf/` | Set/read CSRF token for unsafe session-authenticated requests. |
| `GET /auth/me/`, `POST /auth/login/`, `POST /auth/logout/`, `POST /auth/register/` | Session identity/login/logout; registration supports seeker/owner only, default seeker. |
| `GET /home/` | Counts, featured properties, types, categories and approved-area map markers. |
| `GET /properties/` | Active listing results; `q`, `type`, `max_price`, `sort` query filters. |
| `GET /properties/<aid>/` | Public property details; inactive/out-of-scope property is hidden from users without property-team permission. |
| `POST /properties/<aid>/inquiries/` | Validate and record inquiry; visitor or seeker. |
| `POST /properties/<aid>/bookings/` | Authenticated seeker booking request; validates dates/room/rate/duration/guests and computes total server side. |
| `GET,POST /properties/<aid>/images/` | Public image list/category filter; authorized upload via DRF. Multipart supports multiple images and optional room assignment. |
| `PUT,PATCH,DELETE /properties/<aid>/images/<image_id>/` | Authorized image metadata and file deletion. |
| `GET /properties/<aid>/reviews/` | Public paginated reviews; sorting, rating band and language filters. |
| `GET /properties/<aid>/reviews/summary/` | Dynamic overall rating/distribution/category summaries/helpful counts. |
| `GET /properties/<aid>/reviews/eligible/`, `POST /properties/<aid>/reviews/submit/` | Seeker eligible completed bookings; create verified review. |
| `POST /properties/<aid>/reviews/helpful/` | Authenticated review-summary feedback vote. |
| `PUT,PATCH,DELETE /reviews/<rid>/` | Review owner edits/deletes own review. |
| `GET,POST,PUT,PATCH,DELETE /properties/<aid>/pricing/` | Public rates; authorized property team manages/deactivates rates. |
| `GET,POST /dashboard/accommodations/` | Scoped listing read/create (staff cannot create). |
| `GET,PATCH,DELETE /dashboard/accommodations/<aid>/` | Scoped accommodation read/update/delete; staff cannot delete. |
| `GET,POST,PATCH,DELETE /dashboard/accommodations/<aid>/photos/` | Legacy photo endpoint; retain compatibility. |
| `GET,POST,PATCH,DELETE /dashboard/accommodations/<aid>/rooms/` | Scoped room list/create/update/delete with staff restrictions. |
| `GET,POST,PATCH,DELETE /dashboard/accommodations/<aid>/staff/` | Manage staff assignments and permission rows. |
| `GET,POST /dashboard/requests/` | Read scoped booking/inquiry queue; owners/admins decide bookings, authorized role updates inquiry status. |
| `GET,POST,PATCH /dashboard/users/`, `GET /dashboard/system/` | Admin account management and system counts. |
| `GET /payments/`, `GET /payments/<payment_id>/` | Seeker move-in payment/history and authorized payment detail. |
| `POST /payments/bookings/<id>/cash/`, `POST /payments/bookings/<id>/xendit/` | Create/reuse payment for the booking's full move-in payment; server determines amount. |
| `POST /payments/<id>/cash-confirm/`, `POST /payments/<id>/cancel/` | Authorized cash verification; tenant cancellation through Xendit or legacy provider path. |
| `GET /payments/<id>/receipt/` | Authorized receipt view/download, only for paid payment. |
| `GET /dashboard/payments/` | Owner/admin aggregates; staff scoped to assignments and payment permission. |
| `POST /webhooks/xendit/` | Xendit callback; validates callback token and canonical Payment Session/Payment state idempotently. |
| `POST /webhooks/maya/` | Legacy callback retained only for pending historical Maya transactions. |

**Map integration:** `LocationMap.jsx` and `LocationPicker.jsx` use React Leaflet and `https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png`. Property coordinates come from owner/team input and are stored as accommodation latitude/longitude. The latest current default is `[10.268, 123.79]`, zoom `13`; normal panning/zooming is enabled. No `fitBounds()` or `setView()` override is present in the current map source.

**Payment integration:** Django reads `XENDIT_MODE`, `XENDIT_SECRET_KEY`, and `XENDIT_WEBHOOK_TOKEN` from environment variables; the React app never receives them. Xendit Test/Live is selected by using the matching mode-specific API key. A callback token plus authenticated canonical Session and Payment reads, not a checkout return URL, is required before paid status. Xendit Test Mode payment channels are simulated; Live channels depend on account activation. Existing Maya and legacy PayMongo rows/IDs remain historical, and the legacy Maya callback/cancel behavior exists only for in-flight records.

## 15. User Interface and Design

Routes in `frontend/src/App.jsx`:

| Route | Page / purpose |
|---|---|
| `/` | Home/landing sections, featured listings, categories, map, contact CTA/footer. |
| `/properties` | Search results, query filters, listing cards and map. |
| `/properties/:id` | Property detail, gallery, rates, rooms, map, booking/inquiry. |
| `/payments` | Seeker move-in payments, payment history and receipts. |
| `/login`, `/register` | Shared `AuthPage` with mode-specific form. |
| `/dashboard` | Role-specific admin/owner/staff dashboard, protected in React and backend. |
| `*` | Not-found fallback. |

“About”, “Map”, “Categories” and “Contact” are landing-page anchors, not separate routes. Header shows role-aware Dashboard/Payments actions and changes to search/filter controls on `/properties`.

**Main components:** `App` owns session bootstrap/route composition; `Header` and `SiteFooter` provide layout; `PropertyCard` is the home feature card; `PropertiesPage` manages result-modal navigation and filters; `PropertyDetailsPage` owns property actions and booking form; `GalleryModal` owns gallery tabs, image viewer, favorite/share and `ReviewsPanel`; `LocationMap` renders maps and markers; `LocationPicker` captures map clicks; `PropertyEditor` edits property/photos; `RentalPricingEditor` edits rental rates; dashboard components divide overview, requests, staff access, users, system and payment management. `Notice` renders status/error feedback. `useLoad` centralizes page GET loading/error state. `api.js` centralizes requests.

Dashboard-specific current files include `Overview.jsx` (summary cards, availability, recent requests/payments and role-specific shortcuts), `Requests.jsx` (booking/inquiry filters, detail modal and owner/admin decisions), `PaymentManagement.jsx` (payment totals, status/property/date/search filters, sorting, paging/detail and authorized cash confirmation), and `StatusBadge.jsx` (human-readable account, room, request and payment states). Some of these files have current uncommitted worktree changes; this records local source, not a released deployment.

**Design tokens:** `frontend/src/app.css` defines warm cream `#F4EEE5`, soft cream `#EFE5D9`, ivory `#FFF9F1`, dark brown `#3B2415`, medium brown `#8B6238`, terracotta `#B96F45`/`#A65F3B`, beige `#EDE2D3`, muted text `#786B60`, and border `#DDCDBB`, plus semantic success/warning/danger colors. Headings prefer Instrument Serif; body/UI prefers DM Sans, both with system fallbacks. CSS is handwritten and colocated; there is no font package or Tailwind/Bootstrap. Gradients are prohibited by `DESIGN.md`.

## 16. Security Requirements and Current Controls

- Session cookie authentication; unsafe Django and DRF session-authenticated requests require CSRF.
- Passwords use Django hashing/validators; `core.auth.LegacyCompatibleBackend` supports legacy Werkzeug hashes and upgrades on successful login (per `PROJECT_GUIDE.txt` and source).
- DRF defaults to `AllowAny`, so endpoint decorators opt into `IsAuthenticated` where appropriate. Do not infer an endpoint is protected from UI routing alone.
- Property/team access is checked server-side using role, ownership, assignment and explicit permission codes.
- Payment amount is determined by the server; staff cash confirmation and Xendit webhooks are separately verified.
- Payment references are unique, state transitions are transactional, and duplicate webhook events are tracked.
- Uploaded image extension and 2 MB per-file size limits are checked. Files are not stored in the relational DB.
- Production must set `DEBUG=false`, strong `SECRET_KEY`, valid `ALLOWED_HOSTS`, HTTPS, secure persistent media and a public HTTPS webhook. Never expose Xendit API keys/webhook tokens in React or commit `.env`.

## 17. Project Status and Progress

**Implemented in source:** PostgreSQL-only settings, role-based UI/API, property/room/booking lifecycle, multi-photo gallery, rates/move-in payments, reviews, payments/Xendit logic, and warm earthy design.

**Recent conversation decisions reflected in the worktree:** multiple property photos and rent snapshots; applied database constraints/indexes; no-gradient design; listing-card image presentation; Minglanilla default map and service area; current map defaults at 10.268/123.79 zoom 13. These are distinguished from independently tested production behavior.

**Repository state:** there are existing modified files in the working tree from prior user-approved work. Do not reset/revert them as housekeeping. The current `.env` exists but was not read. `frontend/dist`, media and virtual environments are generated/local data.

The current worktree also contains an untracked `backend/core/migrations/0011_remove_booking_booking_status_valid_and_more.py` and untracked `frontend/src/components/dashboard/StatusBadge.jsx`, plus modified booking/payment/dashboard code and tests. Migration `0011` adds `cancelled` to the booking status check. `makemigrations --check --dry-run` reported no model-state changes, but the migration file is untracked; retain/review and include it in the delivered repository before deploying code that relies on that status. Whether it has been applied to PostgreSQL is unverified.

**Verification available from this review:** Django model-state command reported `No changes detected`, but warned that it could not connect to PostgreSQL on `127.0.0.1:5432`; therefore migration history/data are unverified. A prior Django system check and frontend builds completed successfully during recent tasks. Build output has warned about static-image references left for runtime and a large JS chunk; it still completes.

**Historical provider incident (not diagnosed here):** before the provider replacements, a screenshot showed QRPh success while Staybnb still displayed unpaid. The current Xendit flow requires a validated webhook and canonical provider status before marking records paid; a return alone never changes state. Without the historical database rows and provider/webhook logs, the earlier cause remains unknown.

## 18. Missing Requirements, Conflicts, and Risks

1. **Exact service-area boundary:** city string plus rectangular coordinate envelope is not a true Minglanilla municipal polygon. Add a versioned authoritative polygon source, validate every submitted pin with point-in-polygon on the backend, use the same data for marker filters, and document its provenance/license. This is the highest-priority delimitation gap.
2. **Seed data mismatch:** `seed_demo.py` populates out-of-area Cebu properties. Align demo fixtures with Minglanilla and create in-scope pins before demos/tests.
3. **Database runtime and engine enforcement unknown:** PostgreSQL server/database, applied migrations, production records and backups could not be inspected in this environment. In addition, `DATABASE_URL` currently accepts a SQLite scheme, contrary to the stated PostgreSQL-only rule. Enforce the parsed backend vendor as PostgreSQL and confirm the selected local engine before deployment/schema claims.
4. **Xendit end-to-end test pending:** Test Mode access and webhook verification-token page are user-confirmed, but successful API credentials/webhook delivery have not been tested. Configure local Test Mode credentials and callback token, then verify a real test transaction.
5. **Lazy schedule state:** overdue calculation only happens on reads; a user who does not open a dashboard may not see an updated status until next read. A scheduled worker and retry/monitoring policy are future work.
6. **No active checkout expiry worker:** tenants can cancel a pending online payment. Checkout sessions are time-limited, but missed expiry notifications and abandoned sessions need scheduled reconciliation.
7. **Review summary language:** “AI-style” was requested but actual implementation is deterministic aggregation and review excerpts, not AI. This is safer and avoids invented reviews; describe it as data-derived summary unless an AI requirement is separately approved.
8. **Individual review relevance:** “relevant” is newest-first, not a ranking based on helpfulness/quality.
9. **Photo API duplication:** both legacy dashboard photo routes and DRF property image routes coexist. Their validation/serialization differ (for example, the DRF endpoint supports room assignment). Preserve compatibility but converge carefully to one canonical route after frontend migration.
10. **Operational hardening:** no background worker, production monitoring, backup evidence, or delivery pipeline was found. Accessibility and load tests are not demonstrated.
11. **Public review display name:** serializer permits a reviewer-supplied display name. If identity integrity matters, decide whether to allow arbitrary pseudonyms or restrict editing to a privacy-safe account name.
12. **Image storage robustness:** uploads use `default_storage`; confirm persistent storage and orphan-file cleanup behavior in deployment.

## 19. Recommendations and Future Improvements

**Immediate:** enforce PostgreSQL after parsing `DATABASE_URL`; establish a sourced Minglanilla polygon and unify backend/frontend scope rules; make demo seed data in-scope; inspect actual database and payment webhook records in a permitted environment; add tests for service-area boundaries, marker inclusion, role access, booking/payment transitions and webhook idempotency.

**Next:** add scheduled jobs for overdue move-in payments and checkout reconciliation; log/alert on payment event failures; document backup/restore and retention; decide review relevance ranking and display-name policy; consolidate photo API behavior; measure PostgreSQL search before enabling trigram indexes; run browser checks at desktop/tablet/mobile sizes and accessibility review.

**Before defense/deployment:** replace demo credentials, configure HTTPS and production secrets, validate Xendit Test Mode end-to-end with a real webhook, confirm map tile attribution/network expectations, and ensure uploaded media survives deployments.

## 20. Complete Project Summary

Staybnb is a Django + React rental accommodation marketplace backed by PostgreSQL. Its core flow connects public property discovery to owner/team listing management, seeker inquiries and booking requests, owner/admin booking decisions, booking-derived move-in payments, cash/Xendit payments, receipts and reviews from completed stays. The frontend uses session/CSRF-aware same-origin API calls; Django owns validation, authorization, pricing, database operations and payment state. Uploaded photos are files in media storage with metadata in PostgreSQL. Leaflet displays owner-entered coordinates on OpenStreetMap tiles.

The strongest architectural decisions are server-side permission checks, booking price snapshots, transactional room approval, move-in payment/payment separation, Xendit callback and Payment verification, relational constraints, and session/CSRF auth. Key follow-up items are exact Minglanilla polygon enforcement, correcting out-of-area demo fixtures, runtime PostgreSQL/Xendit verification, and scheduled reconciliation of overdue/expired payment state.

### Source and evidence index

- **Current implementation:** `backend/core/models.py`, `views.py`, `feature_views.py`, `permissions.py`, `rental.py`, `urls.py`, `backend/staybnb/settings.py`, `frontend/src/`.
- **Project rules/design:** `AGENTS.md`, `DESIGN.md`.
- **Feature/database notes:** `FEATURE_IMPLEMENTATION.md`, `DATABASE_IMPLEMENTATION.md`.
- **Setup/deployment:** `README.md`, `.env.example`, `requirements.txt`, `frontend/package.json`, `frontend/vite.config.js`.
- **Older-state documentation:** `FRONTEND_DOCUMENTATION.md` and `frontend/README.md` explicitly predate portions of gallery/reviews/payments; trust current source when they disagree.
- **Demo fixture:** `backend/core/management/commands/seed_demo.py`.
- **Verification/tests:** `backend/core/tests.py`; frontend currently defines only `dev`, `build`, and `preview` scripts.
- **Current worktree additions:** migration `backend/core/migrations/0011_remove_booking_booking_status_valid_and_more.py`, component `frontend/src/components/dashboard/StatusBadge.jsx`, and modified payment/dashboard source/tests; some are not tracked yet.
- **Conversation decisions:** user requests in this Staybnb thread, including warm earthy palette, multi-photo support, booking snapshots, move-in payment/cash/Xendit requirements, and Minglanilla-only scope. Screenshots are visual/incident references, not evidence of backend state.
