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

`RentalPricing` stores daily, weekly, or monthly prices for a property or one of its rooms, the minimum period count, whether the first installment is due before move-in or on move-in, and whether the rate is active. Partial unique constraints allow one active row per property/period and room/period. A request amount is calculated only by Django. `Booking` snapshots the chosen period, duration, unit rate, total, currency, guest count, due-date policy, and end date. The old `monthly_rent_snapshot` stays for compatibility with existing screens and historical records.

`add_months()` clamps to the last valid day of the target month. Approved bookings receive one installment per rental period. The installment amounts are integer-cent balanced so their sum always equals the booking total. Approval and schedule creation run inside a transaction. A room approval still rejects other pending requests for that room, as in the existing booking workflow.

### Payments

`PaymentSchedule`, `Payment`, `PaymentReceipt`, and `PaymentWebhookEvent` are separate records. Database constraints enforce positive amounts, valid status/method values, unique references, at most one pending payment and one paid payment per installment, and one receipt per successful payment. Financial references use `PROTECT` so deleting a user, booking, schedule, or payment cannot erase accounting history.

Cash requests stay pending until an owner, administrator, or staff member with the new `confirm_cash_payments` permission confirms the receipt. Staff payment views are restricted to assigned accommodations; confirmation checks the explicit permission for the payment's accommodation.

PayMongo uses the hosted `/v2/checkout_sessions` API from Django. Amounts are converted to cents on the server. The session reference and checkout ID are stored before return. The return URL never changes payment state. A webhook verifies the `Paymongo-Signature` HMAC over timestamp plus raw request bytes, enforces a five-minute replay window and configured test/live mode, checks checkout reference, currency, paid attempt, and net amount, locks the payment row, then updates the schedule and creates a receipt atomically. Verified event IDs are recorded for idempotency. PayMongo's webhook remains the source of truth. Their v2 hosted-checkout request and event shape are documented at [Hosted Checkout](https://docs.paymongo.com/docs/payment-channels-hosted-checkout) and [Quick start](https://docs.paymongo.com/docs/payment-channels-hosted-checkout-quick-start); signature details are in [Webhook setup](https://docs.paymongo.com/docs/developer-tools-webhook-setup-management).

The first version marks schedules overdue when a tenant or team dashboard reads them. It does not yet include a scheduled worker to refresh overdue state in the background. PayMongo sessions can be explicitly canceled from a tenant payment history row; automatic abandonment expiration still needs a scheduled worker. PayMongo sessions do not expire on their own.

## Added or extended API routes

All routes are under `/api/` and use the existing Django session authentication. New filtered/paginated APIs use Django REST Framework with session authentication; POST/PATCH/PUT/DELETE requests require the existing CSRF token.

| Method | Route | Purpose / access |
| --- | --- | --- |
| GET, POST | `/properties/ <aid>/images/` | List/filter accommodation and room photos; authorized owner/detail staff may upload multipart `images`, `category`, `caption`, optional `room_id`. |
| PUT, PATCH, DELETE | `/properties/<aid>/images/<image_id>/` | Update image metadata or delete an authorized image. |
| GET | `/properties/<aid>/reviews/` | Public, paginated reviews. Filters: `sort=relevant|newest|highest|lowest`, `rating=all|excellent|very_good|good|fair|poor`, `language`, `page`, `page_size`. |
| GET | `/properties/<aid>/reviews/summary/` | Public dynamic rating, distribution, verified count, category averages, and summary-feedback totals. |
| GET | `/properties/<aid>/reviews/eligible/` | Current seeker's completed eligible bookings. |
| POST | `/properties/<aid>/reviews/submit/` | Seeker creates one review for an eligible booking. |
| PUT, PATCH, DELETE | `/reviews/<rid>/` | Review owner edits/deletes their own review. |
| POST | `/properties/<aid>/reviews/helpful/` | Authenticated user creates/updates one summary vote per property. |
| GET, POST, PUT, PATCH, DELETE | `/properties/<aid>/pricing/` | Public active prices; authorized owner/detail staff create/update/deactivate rates. |
| GET | `/payments/` | Seeker schedules, balances, and payment history. |
| POST | `/payments/schedules/<id>/cash/` | Seeker creates pending cash payment for the next due installment. |
| POST | `/payments/schedules/<id>/paymongo/` | Seeker creates or reuses hosted-checkout payment for the next due installment. |
| GET | `/payments/<id>/` | Tenant, assigned property team, or admin reads payment details. |
| POST | `/payments/<id>/expire/` | Tenant explicitly expires their pending PayMongo checkout session through PayMongo. |
| POST | `/payments/<id>/cash-confirm/` | Owner/admin or explicitly permitted assigned staff confirms physical cash. |
| GET | `/payments/<id>/receipt/` | Authorized user reads a receipt; only paid payments have one. |
| GET | `/dashboard/payments/` | Owner/admin payment aggregates; staff only see assigned property payments. |
| POST | `/webhooks/paymongo/` | Public PayMongo callback; signature verification is mandatory. |

The existing booking endpoint remains `POST /api/properties/<aid>/bookings/`; new request values are `rental_period`, `rental_duration`, `move_in`, optional `room_id`, and `guest_count`. `note` remains supported. The response returns the server-calculated total and rental end date.

## Migrations and local setup

Migrations added:

- `0006_payment_paymentreceipt_paymentschedule_and_more.py`: image room association, rental snapshots, pricing/payment/review schema, backfills existing monthly prices and booking totals/end dates.
- `0007_remove_staffpermission_staff_permission_code_valid_and_more.py`: adds the cash-confirmation staff permission code.
- `0008_remove_review_summary_helpful_and_more.py`: normalizes summary votes into one row per user/property.
- `0009_payment_unique_pending_schedule_payment_and_more.py`: prevents duplicate pending/paid payment rows per installment.
- `0010_remove_rentalpricing_unique_property_rental_period_and_more.py`: limits rental-price uniqueness to active rows, allowing deactivated rates to be replaced while retaining history.

Install requirements and migrate:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe backend\manage.py migrate
.\.venv\Scripts\python.exe backend\manage.py runserver
```

The app must be configured with its existing PostgreSQL environment (`DATABASE_URL` or `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT`). Do not set a SQLite URL.

PayMongo variables for online checkout:

```dotenv
PAYMONGO_MODE=test
PAYMONGO_SECRET_KEY=sk_test_...
PAYMONGO_WEBHOOK_SECRET=whsk_...
PAYMONGO_PAYMENT_METHOD_TYPES=gcash,qrph,card
FRONTEND_BASE_URL=http://localhost:5173
```

Use a publicly reachable HTTPS webhook URL in PayMongo's test dashboard: `https://<your-domain>/api/webhooks/paymongo/`. Subscribe to `checkout_session.payment.paid`. The webhook signing secret is distinct from the API secret. For local webhook testing, expose the local backend using a trusted HTTPS tunnel and configure its URL in the PayMongo test dashboard.

## Verification

Added backend tests cover rental price snapshots, daily installment generation, calendar month-end clamping/leap years, eligible booking review and duplicate review rejection, cash-confirm permission, staff property scope, PayMongo signature/amount verification, duplicate webhook delivery, and one-time receipt generation.

Run:

```powershell
.\.venv\Scripts\python.exe backend\manage.py check
.\.venv\Scripts\python.exe backend\manage.py test core
npm --prefix frontend run build
```

The dashboard read currently refreshes overdue schedule statuses lazily. Production should add a scheduled worker for due dates and a coordinated PayMongo checkout-session expiry policy before relying on unattended expiration. PayMongo test/live credentials and an enabled webhook must be configured to exercise real hosted checkout; tests stub the provider-facing callback and do not charge money.
