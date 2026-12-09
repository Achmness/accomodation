# Staybnb gallery, reviews, rental pricing, and payments

This implementation extends the existing Django project and React client. It keeps the current session-cookie login, CSRF protection, PostgreSQL database, booking request flow, owner/staff dashboards, and media storage.

## What changed

### Property photos and gallery

`PropertyImage` remains the single image table. The new nullable `room` foreign key associates an image with a room while retaining the accommodation foreign key for property-level listing and authorization. Existing uploads remain property photos. New category values support dining and building/facility photos. An owner or assigned staff member with property-detail permission can upload several images using the existing media storage. Owners can manage image captions, category, ordering, cover, and deletion through the existing property editor and image API. Deleting a cover promotes the next image.

The existing property details route now opens a responsive lightbox. Its tabs switch between rates, photos, reviews, property information, and the map. Category counts are computed from current images. Clicking a photo opens the keyboard-accessible full-screen viewer. The share action uses the system share sheet or clipboard; favorites persist in browser local storage for that browser.

### Verified reviews

`Review` has a one-to-one protected foreign key to `Booking`, plus reviewer and accommodation foreign keys. Its 1–10 overall score and optional category scores have database check constraints. A database one-to-one constraint prevents multiple reviews for a booking. The API checks that the logged-in seeker owns an approved booking whose `rental_end` has passed. Owners and staff can read reviews but cannot create or change them. Reviewers can edit or delete their own review.

Summary data is computed from real reviews. The response includes overall average, rating bands, category averages/counts, and helpful votes. The UI withholds the summary section's aggregate until three reviews exist. This version does not call an AI service and does not invent review text. “Most Relevant” currently sorts newest first because Staybnb has no helpfulness or relevance ranking for individual reviews. Language choices come from the accommodation's existing review rows. Reviews use page-number pagination.

### Rates and booking snapshots

`RentalPricing` stores daily, weekly, or monthly prices for a property or one of its rooms, the minimum period count, and whether the rate is active. Partial unique constraints allow one active row per property/period and room/period. A request amount is calculated only by Django. `Booking` snapshots the chosen period, duration, unit rate, total, currency, guest count, and end date. The old `monthly_rent_snapshot` stays for compatibility with existing screens and historical records. The owner form defaults to a monthly period and one minimum period. A whole-property rate is used for entire-house bookings and the public listing; room bookings use that room's rate, or the room's monthly price when no room rate exists. Dormitory totals multiply the rate by occupants; Boarding House and Apartment totals apply the rate once per booking.

`add_months()` clamps to the last valid day of the target month. Each approved booking receives one full-rent move-in payment (`PaymentSchedule`) for `rental_total_amount`, due the day before move-in. Approval and payment creation run inside a transaction. When an approval fills a room, other pending requests for that room are declined; when capacity remains, they stay pending and are rechecked at approval time.

### Payments

`PaymentSchedule`, `Payment`, `PaymentReceipt`, and `PaymentWebhookEvent` remain the payment ledger. Each approved booking has one full-rent move-in payment. Amounts come from the approved booking's schedule, never from the browser. Cash requests remain pending until the owner, administrator, or explicitly permitted assigned staff member confirms receipt; the provider replacement does not change those permissions.

The schedule due date is the overdue source of truth in the `Asia/Manila` timezone: it is due (not overdue) on that date and becomes overdue the following calendar day. An overdue balance does not cancel an approved booking or release an occupied room. Online checkout remains available through the move-in date; after move-in, the seeker can report an overdue cash settlement for owner or authorized staff confirmation. Confirmation requires the actual amount received to equal the full balance and the payment date. Partial cash settlement is not supported. The existing `Payment.paid_at`, `Payment.verified_by`, schedule status, and receipt preserve the settlement audit trail. The team dashboard lists overdue schedules even when no cash transaction has been created yet.

New online payments use Xendit Payment Sessions in `PAYMENT_LINK` mode. The authenticated seeker calls `POST /api/payments/bookings/<booking_id>/xendit/`; Django creates a pending `Payment`, then calls `POST https://api.xendit.co/sessions` with a server-calculated PHP amount, `country=PH`, and the payment reference. Xendit returns a hosted `payment_link_url`; the React page redirects to it. Xendit uses the same API origin for Test and Live requests; the server-side key chooses the account mode. A browser return only triggers a server-side refresh and never changes the payment state by itself.

`POST /api/webhooks/xendit/` checks the `x-callback-token` against `XENDIT_WEBHOOK_TOKEN`, records an idempotency key in `PaymentWebhookEvent`, and then retrieves the session and underlying payment from Xendit. Staybnb only marks the payment paid when the canonical session matches its stored session ID/reference/amount/PHP/PH data and the retrieved Payment is `SUCCEEDED` with the matching reference, amount, and PHP currency. `payment_session.expired` is also checked against the canonical session before the local payment is expired. Row locks and the existing receipt helper keep the payment, schedule, and receipt transition atomic. Session events that cannot be verified return a retryable error; invalid callback tokens are rejected. See [Create Session](https://docs.xendit.co/apidocs/create-session), [Get Session](https://docs.xendit.co/apidocs/get-session), [Get Payment](https://docs.xendit.co/apidocs/get-payment), [Payment Session webhook](https://docs.xendit.co/apidocs/webhook-notification-sent-defined-webhook-url-updates-payment-session), and [webhook delivery behavior](https://docs.xendit.co/apidocs/webhook-behavior).

The new Xendit fields are additive: `Payment.xendit_session_id` and `Payment.xendit_payment_id`. Existing `Payment.method="maya"` rows and Maya IDs are retained as historical provider records; `legacy_online` rows and the original PayMongo identifiers remain retained too. No existing payment is relabeled or deleted. The legacy Maya webhook and cancellation route remain only to finish/resolve existing pending Maya transactions; new checkout creation is Xendit-only. A pending older online transaction must be resolved/canceled before a new provider checkout can be created for the same schedule.

The existing payment list remains `GET /api/payments/`. After redirect, the browser requests `GET /api/payments/?refresh_online=1`; Django retrieves Xendit session/payment status (and can still reconcile historical pending Maya rows). The payment dashboard refreshes after return/focus. Xendit sessions have a provider-set expiration time returned by the API; if a session expires, the next payment attempt can create a new checkout. The app still refreshes overdue move-in schedules lazily when a payment/dashboard endpoint is read; it has no background worker.

## Accommodation-type booking and capacity

The existing `Accommodation`, `Room`, and `Booking` records are reused. Boarding House rooms, Dormitory rooms, and Apartment units are all represented by `Room`; House listings remain property-level bookings with `Booking.room` empty. `Room` now stores a room type/setup, description, maximum occupants, bedroom count, bathroom count, and its existing monthly price. `Accommodation` stores the corresponding house capacity and bedroom/bathroom facts. Existing room images continue to attach through `PropertyImage.room`.

`Booking.guest_count` is the requested occupant/slot count. Pending requests do not consume capacity. Approval is the reservation point: the API locks the selected room row, recalculates approved occupants, and then approves only if the request still fits. Boarding House and Dormitory rooms remain available until their approved occupant count reaches `Room.max_occupants`; the Boarding House default is one seeker per room, while owners may raise the capacity. Apartment units and whole Houses are exclusive. A House approval locks the Accommodation row and rejects a second active property-level booking. Rejected/cancelled/completed/terminated bookings do not consume capacity. When an approved booking is cancelled or terminated, the room's derived status is recomputed. A paid booking cannot be cancelled; it can be terminated while retaining payment records.

Owners manage House facts in the existing property editor and manage rooms/units in the accommodation dashboard. Room management opens in a modal so the owner stays on the property list. The seeker property details form uses the selected room/unit capacity for its occupant input, includes the whole-house option for Houses, and multiplies Dormitory monthly rates by occupant count on the server. The property details and Prices modal show room/unit availability; Boarding House and Dormitory listings also show occupied and remaining slots. All writes remain under existing owner/admin/staff permission checks, and Staff cannot decide booking lifecycle changes.

Booking lifecycle values now include `completed` and `terminated`. Only an owner or administrator can close an approved booking; completion is rejected before the rental end date. Pending requests remain approvable/rejectable/cancellable, and competing pending requests are declined when an approval fills the space. For a capacity-based Boarding House or Dormitory room that still has slots left, other pending requests remain open and are rechecked at approval time. Apartment units and Houses remain exclusive.

The map and payment integrations use the existing accommodation and booking foreign keys; no payment or map table was added. The move-in payment continues to be created on approval. Cancelled bookings with payment records are blocked so an existing payment trail is not erased; termination preserves it.

## Owner accommodation UI and service-area validation

Owner property cards use a fixed 16:10 media frame with `object-fit: cover`, equal row heights, and aligned information/actions. Cards expose View, Edit, Manage rooms/units/listing, and Delete; the separate Photos and Update location card buttons were removed. Property photos remain available in the management modal's Photos tab, and location remains in the Edit property form. Room management opens in a scrollable dialog with a fixed header and close button, so the owner stays on the accommodation list.

The Add Room form no longer asks for a manual availability status. New rooms start available; the owner sets the room name, room type/setup, optional description, maximum occupants, and monthly price. The price label and helper text state whether the rate is per room, per bed/occupant (dormitories), or per unit (apartments). Boarding House rooms default to one occupant, Dormitory rooms default to four, and the owner can change the maximum within the backend limit of 1–30.

Property create/update validates the city string against `Minglanilla` and requires any map pin to fall inside the conservative `SERVICE_AREA_BOUNDS` envelope. The frontend repeats the same check before submission. This is not an exact municipal-boundary polygon: it rejects pins clearly outside the service area, while the city string remains authoritative. A production boundary check should use a maintained Minglanilla GeoJSON polygon with point-in-polygon validation in Django and the map picker.

## Owner account approval, accommodation approval, and account status

New property-owner registrations reuse the existing account and registration
form but start with `owner_application_status=pending`. Seekers remain active
immediately. Pending and rejected owners can verify their credentials through
the existing login page but cannot use owner APIs. Administrators review owner
applications in the existing Users & Accounts modal; rejection requires a
reason. A rejected owner can correct their name and resubmit through
`POST /api/auth/owner/reapply/`, which returns the same account to pending.
Owner application approval is separate from the active/suspended/deactivated
account status and from accommodation listing approval. Migration
`0026_user_owner_application_status_and_more.py` adds the application fields
with existing accounts defaulting to approved.

New owner-created accommodations start with `approval_status=pending`. Owners continue to see pending and rejected listings in their dashboard, can edit them and manage rooms/photos, and see an optional rejection note. Public home, category counts, featured cards, map markers, property directory/details, images, reviews, and pricing expose only active approved listings. Migration `0022_accommodation_approval_status_and_more.py` marks existing accommodations approved to preserve current public listings and maps pre-existing inactive accounts to `deactivated`.

Only owners can create accommodations. Administrators can review listings, approve or reject them (with an optional owner-visible note), and feature approved listings within the six-slot limit. Accommodation detail, photo, room, staff, and rental-pricing mutation endpoints do not grant administrators owner-level editing powers.

Admin account controls use `active`, `suspended`, and `deactivated` states. Suspending/deactivating disables authentication and blocks existing account sessions from API access; valid login attempts receive a status-specific message and optional reason. Administrators may reactivate another account, but cannot change their own status.

## Added or extended API routes

All routes are under `/api/` and use the existing Django session authentication. New filtered/paginated APIs use Django REST Framework with session authentication; POST/PATCH/PUT/DELETE requests require the existing CSRF token.

| Method | Route | Purpose / access |
| --- | --- | --- |
| GET, POST | `/properties/ <aid>/images/` | List/filter accommodation and room photos; authorized owner/detail staff may upload multipart `images`, `category`, `caption`, optional `room_id`. |
| PATCH | `/dashboard/accommodations/<aid>/moderation/` | Admin-only approval/rejection; rejection reason is optional and visible to the owner. |
| GET, POST, PATCH | `/dashboard/users/` | Admin account management; PATCH accepts account status changes or owner application actions (`owner_application_action=approve|reject`, with a required `rejection_reason` for rejection). |
| PUT, PATCH, DELETE | `/properties/<aid>/images/<image_id>/` | Update image metadata or delete an authorized image. |
| GET | `/properties/<aid>/reviews/` | Public, paginated reviews. Filters: `sort=relevant|newest|highest|lowest`, `rating=all|excellent|very_good|good|fair|poor`, `language`, `page`, `page_size`. |
| GET | `/properties/<aid>/reviews/summary/` | Public dynamic rating, distribution, verified count, category averages, and summary-feedback totals. |
| GET | `/properties/<aid>/reviews/eligible/` | Current seeker's completed eligible bookings. |
| POST | `/properties/<aid>/reviews/submit/` | Seeker creates one review for an eligible booking. |
| PUT, PATCH, DELETE | `/reviews/<rid>/` | Review owner edits/deletes their own review. |
| POST | `/properties/<aid>/reviews/helpful/` | Authenticated user creates/updates one summary vote per property. |
| GET, POST, PUT, PATCH, DELETE | `/properties/<aid>/pricing/` | Public active prices; authorized owner/detail staff create/update/deactivate rates. |
| GET | `/payments/` | Seeker move-in payments, balances, and payment history. |
| POST | `/payments/bookings/<id>/cash/` | Seeker creates a pending cash payment for the booking's full move-in payment. |
| POST | `/payments/bookings/<id>/xendit/` | Authenticated seeker creates or reuses a Xendit hosted Payment Session for the approved booking's server-calculated move-in amount; response includes `checkout_url`. |
| GET | `/payments/<id>/` | Tenant, assigned property team, or admin reads payment details. |
| POST | `/payments/<id>/cancel/` | Tenant cancels their pending Xendit checkout; historical pending Maya rows use the legacy cancel path. |
| POST | `/payments/<id>/cash-confirm/` | Owner/admin or explicitly permitted assigned staff confirms physical cash with `{"amount_received":"500.00","payment_date":"2026-12-04"}`; only the full outstanding amount is accepted. |
| GET | `/payments/<id>/receipt/` | Authorized user reads a receipt; only paid payments have one. |
| GET | `/dashboard/payments/` | Owner/admin payment aggregates; staff only see assigned property payments. |
| POST | `/webhooks/xendit/` | Public Xendit callback; constant-time callback-token comparison and canonical API verification are required. |
| POST | `/webhooks/maya/` | Legacy callback retained only for in-flight historical Maya payments. |

The existing booking endpoint remains `POST /api/properties/<aid>/bookings/`; new request values are `rental_period`, `rental_duration`, `move_in`, optional `room_id`, and `guest_count`. `note` remains supported. The response returns the server-calculated total and rental end date.

## Migrations and local setup

Migrations added:

- `0006_payment_paymentreceipt_paymentschedule_and_more.py`: image room association, rental snapshots, pricing/payment/review schema, backfills existing monthly prices and booking totals/end dates.
- `0007_remove_staffpermission_staff_permission_code_valid_and_more.py`: adds the cash-confirmation staff permission code.
- `0008_remove_review_summary_helpful_and_more.py`: normalizes summary votes into one row per user/property.
- `0009_payment_unique_pending_schedule_payment_and_more.py`: historical constraint that prevented duplicate pending/paid payment rows per installment.
- `0010_remove_rentalpricing_unique_property_rental_period_and_more.py`: limits rental-price uniqueness to active rows, allowing deactivated rates to be replaced while retaining history.
- `0012_remove_booking_booking_status_valid_and_more.py`: adds accommodation/room capacity and layout fields, database capacity checks, and completed/terminated booking statuses.
- `0015_collapse_move_in_payments.py`: data migration that collapses legacy installment rows into one full-rent move-in payment per booking, normalizes due dates to the day before move-in, preserves paid receipts, and expires superseded partial checkouts.
- `0016_move_in_payment_schema.py`: removes `installment_number`, `first_installment_due`, and their constraints; adds the renamed move-in payment amount/status checks. Split from `0015` so PostgreSQL commits the data changes before `ALTER TABLE`.
- `0017_replace_paymongo_with_maya.py`: unchanged historical migration preserving PayMongo identifiers and adding Maya compatibility.
- `0018_xendit_payment_session.py`: additive nullable unique Xendit session/payment IDs, Xendit method choice, and updated method constraint; does not rewrite existing rows.
- `0022_accommodation_approval_status_and_more.py`: adds accommodation approval/rejection fields and account statuses, preserving existing listings as approved and syncing existing inactive users to deactivated.

Install requirements and migrate:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe backend\manage.py migrate
.\.venv\Scripts\python.exe backend\manage.py runserver
```

The app must be configured with its existing PostgreSQL environment (`DATABASE_URL` or `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT`). Do not set a SQLite URL.

Xendit Test Mode environment (put actual secrets only in the local root `.env`, never in source control):

```dotenv
XENDIT_MODE=test
XENDIT_SECRET_KEY=<test-mode-secret-api-key>
XENDIT_WEBHOOK_TOKEN=<test-mode-webhook-verification-token>
WEBHOOK_BASE_URL=https://<public-https-host>
APP_BASE_URL=http://localhost:5173
XENDIT_RETURN_BASE_URL=https://<public-https-host>
```

The checkout endpoint is `https://api.xendit.co/sessions`; Xendit selects Test or Live using the API key, so set `XENDIT_MODE` to match the key you put in the environment. Xendit's success and cancel return URLs point to `/api/payments/xendit/return/` on the public HTTPS origin in `XENDIT_RETURN_BASE_URL`, falling back to `WEBHOOK_BASE_URL`. Django redirects the browser to `${APP_BASE_URL}/my-staybnb?tab=payments&payment=return`, which opens the seeker's Rental payments sidebar tab. The dashboard then refreshes payment state from Django; the return redirect never marks a payment as paid. For local development, use `APP_BASE_URL=http://localhost:5173` and set the public return base to the same current HTTPS ngrok origin that reaches Django. New return URLs apply to newly created sessions only. The webhook verification token is mode-specific; never put it in React or logs. Do not read, print, or replace the actual `.env` using repository automation.

For local Test Mode, apply migrations and start Django and React in separate terminals:

```powershell
.\.venv\Scripts\python.exe backend\manage.py migrate
.\.venv\Scripts\python.exe backend\manage.py runserver 8000
```

```powershell
npm --prefix frontend run dev
```

Expose the Django API with a public HTTPS tunnel in another terminal. Set both `WEBHOOK_BASE_URL` and `XENDIT_RETURN_BASE_URL` to that current origin, then configure the full callback URL `https://<your-host>/api/webhooks/xendit/` in Xendit Dashboard **Test Mode → Settings → Webhooks**. Copy the Test Mode webhook verification token into `XENDIT_WEBHOOK_TOKEN`. Enable the Payment Session status webhook events (completed and expired); ensure the API key has write access for Payment Session creation and read access for Session and Payment status retrieval. Dashboard screens may label these rows under the Payments API section. Xendit documents ngrok for local webhook testing. Restart Django after editing environment variables.

End-to-end test: sign in as a seeker, create a booking, approve it as an owner/admin, then use **Pay online**. Complete a Xendit Test Mode transaction. Confirm that Staybnb changes the payment/schedule to paid only after the verified webhook and canonical Payment status check, and that one receipt is created. Also test an expired/failed checkout, a duplicate webhook delivery, invalid callback token, and the unchanged cash-confirmation flow. Automated tests use mocked provider API responses and do not charge money. No live Xendit API transaction was performed as part of this code change.

The earlier `0017_replace_paymongo_with_maya.py` migration and Maya/PayMongo payment records remain historical. There is no automatic refund/reversal workflow or background payment reconciliation worker; add those separately before relying on unattended handling of reversals or missed expiry notifications.

## Verification

Added backend tests cover the existing rental/payment/review behavior plus Boarding House and Dormitory shared-slot approval and release, Apartment exclusivity, House capacity and availability release, owner room creation defaults, and Minglanilla city/pin validation.

Run:

```powershell
.\.venv\Scripts\python.exe backend\manage.py check
.\.venv\Scripts\python.exe backend\manage.py test core
npm --prefix frontend run build
```

The dashboard read currently refreshes overdue schedule statuses lazily. Production should add a scheduled worker for due dates and abandoned Xendit session reconciliation before relying on unattended expiration. Xendit Test Mode credentials and the matching webhook token/subscriptions are required for provider testing; automated tests use mocked provider responses and do not charge money.

## Verified account email changes

The account email remains the login identifier and is read-only in the seeker Personal Info form. A seeker can submit a proposed address through `POST /api/auth/email-change/request/`; Django sends a one-time confirmation link through its configured email backend. The current account email is not changed by the request. The link opens the React route `/email-change/confirm/`, carrying the token in the URL fragment so it is not sent as part of the page request. The page submits the token to `POST /api/auth/email-change/confirm/` and removes it from browser history after confirmation. The backend stores only a SHA-256 token hash, expires requests after 30 minutes, allows a token to be used once, rechecks email uniqueness, and updates the login email only after confirmation. `EmailChangeRequest` is added by migration `0019_emailchangerequest.py`.

Development defaults to Django's console email backend when `EMAIL_BACKEND` is unset and `DEBUG=true`; the verification message and link appear in the Django terminal. For real email delivery, configure the SMTP values in the local `.env` (`EMAIL_BACKEND`, `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USE_TLS` or `EMAIL_USE_SSL`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, and `DEFAULT_FROM_EMAIL`). The configured `APP_BASE_URL` must be the public frontend origin used in the confirmation link. Never commit real SMTP credentials. Production requests fail with HTTP 503 if the configured email backend lacks the required sender/SMTP host settings or cannot send the email.

Historical verification notes from prior provider work are not evidence that Xendit has been tested. See the current change report for the tests run against this Xendit implementation and for any PostgreSQL or credential limitations.

## Room comparison and monthly budget planning

Room-level comparison is a frontend feature built on the existing `GET /api/properties/<aid>/` detail response. No model, endpoint, or migration was added.

- `frontend/src/utils/comparison.js` stores selections in `localStorage` under `staybnb-comparison-units`. Unit keys are `room:<room_id>` or `property:<property_id>` so two rooms at the same property remain independent. Duplicate keys are ignored and the list is capped at four.
- `frontend/src/utils/budget.js` stores one monthly budget (`staybnb-comparison-budget`) and per-unit estimates (`staybnb-comparison-estimates`) separately from official listing data. It handles missing values, negative input (clamped to zero), zero/missing budgets, partial totals, remaining budget, and usage percentage.
- `CompareToggle` is integrated into `GalleryModal` Prices cards, `PropertyDetailsPage` room rows and whole-house block, and the Browse/Favorites "Compare rooms" shortcuts. Unavailable rooms and Houses cannot be newly selected. `ComparisonTray` shows the global selection counter, removable chips, clear action, and a Compare selected link at two or more selections.
- `ComparisonPage` at `/compare` is public. It re-fetches each selected property, matches room IDs, silently drops deleted/inaccessible units, keeps unavailable rooms with a warning and remove action, and displays property/room data, rent, minimum stay, capacity, amenities, rules, and "Not specified" for fields the backend does not store (deposit, advance, electricity, water, internet, other charges, room-specific facilities). It also provides the tenant-only monthly budget planner. Houses are compared as one "Entire house" unit; non-House properties without rooms are excluded.

## Cover photos, featured listings, and unpaid move-in rent

- Property create/edit accepts one cover photo at a time, capped at 2 MB. Replacing the cover deletes the old cover record and stored file; the separate accommodation photo manager remains available for gallery images.
- Featured status is changed through the admin-only accommodation control and only approved listings can use one of the six slots. The API serializes admin toggles and rejects a seventh featured listing with a clear error. The admin Accommodations view includes a Featured filter and badge.
- An approved booking's full move-in rent can be settled through the move-in date and a one-day grace period. Online checkout is blocked after move-in; the owner or staff with cash confirmation permission can confirm a full offline settlement through the grace deadline. After that deadline, seeker payment reads, authorized team dashboard reads, or settlement attempts lazily cancel unpaid bookings, store the cancellation reason, and release room capacity. This follows the existing lazy-refresh model; no background worker is configured.
- The Admin dashboard is limited to governance: Overview, Users & Accounts, Accommodations, Location Atlas, and System. Its dashboard response omits booking requests and inquiries; admins cannot access the team request/payment dashboards, approve bookings, or confirm cash. Owners and authorized staff continue to use their scoped request and settlement endpoints.
- Booking cancellation reason is stored by migration `0020_booking_cancellation_reason.py` so the seeker's Rental payments card can distinguish an unpaid auto-cancellation from other cancellations.

Verification performed for this feature:

```powershell
npm --prefix frontend run build
.\.venv\Scripts\python.exe backend\manage.py check
.\.venv\Scripts\python.exe backend\manage.py test core
# temporary Node utility script (not committed): node compare-utils-test.mjs
```

The Vite build, Django system check, and all 80 backend tests passed. A temporary Node script exercised comparison deduplication, the four-unit cap, removal, persistence, budget sanitization, partial totals, complete totals, usage percentages, negative/zero handling, and estimate storage/removal; it passed. No browser-based end-to-end test was run in this environment.
