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

`PaymentSchedule`, `Payment`, `PaymentReceipt`, and `PaymentWebhookEvent` are separate records. `PaymentSchedule` is retained internally as the single full-rent move-in payment record for each booking; the public API and UI no longer expose installment numbers. Database constraints enforce positive amounts, valid status/method values, unique references, at most one pending payment and one paid payment per payment record, and one receipt per successful payment. Financial references use `PROTECT` so deleting a user, booking, payment record, or payment cannot erase accounting history.

Cash requests stay pending until an owner, administrator, or staff member with the new `confirm_cash_payments` permission confirms the receipt. Staff payment views are restricted to assigned accommodations; confirmation checks the explicit permission for the payment's accommodation.

Maya Checkout is the hosted one-time-payment product. Django calls `POST /checkout/v1/checkouts` with the configured public key, server-calculated PHP amount, and a unique payment reference; it stores the returned `checkoutId` (Maya payment ID) and `redirectUrl`. The frontend only redirects to the hosted URL. A browser return never changes payment state. On a signed Maya webhook, Django validates the RSA-SHA256 signature against either configured Maya webhook public key and checks the five-minute timestamp window, retrieves the payment from Maya using the secret key, then checks status, payment ID, reference when present, PHP currency, and exact amount. The state change and receipt creation occur inside a database transaction with row locks; duplicate `payment ID + status` events are idempotent. Failed, expired, and cancelled statuses do not mark a schedule paid. Payments from the retired online provider are preserved as `legacy_online` records with their original provider identifiers retained in legacy fields. See Maya's [Checkout guide](https://developers.maya.ph/reference/accept-one-time-payment-using-maya-checkout), [Create Checkout API](https://developers.maya.ph/reference/createv1checkout), [Webhook security specification](https://developers.maya.ph/reference/webhook-security), and [payment statuses](https://developers.maya.ph/reference/understanding-payment-statuses-in-maya-checkout).

`GET /payments/` is the seeker's single source of truth for move-in payments. It backfills a missing move-in payment for any approved booking before responding and sends `Cache-Control: no-store`, so an approval or webhook update cannot be hidden by a cached list. Returning from Maya Checkout triggers `GET /payments/?refresh_maya=1`, which retrieves up to five of the seeker's pending Maya payments directly from Maya and applies only a matching, authenticated status response. The return URL itself never changes payment state. The first version marks move-in payments overdue when a tenant or team dashboard reads them. It does not yet include a scheduled worker to refresh overdue state in the background. Maya Checkout sessions are valid for one hour and can be explicitly canceled from a tenant payment history row; automatic reconciliation of abandoned checkouts still needs a scheduled worker.

## Accommodation-type booking and capacity

The existing `Accommodation`, `Room`, and `Booking` records are reused. Boarding House rooms, Dormitory rooms, and Apartment units are all represented by `Room`; House listings remain property-level bookings with `Booking.room` empty. `Room` now stores a description, maximum occupants, bedroom count, bathroom count, and its existing monthly price. `Accommodation` stores the corresponding house capacity and bedroom/bathroom facts. Existing room images continue to attach through `PropertyImage.room`.

`Booking.guest_count` is the requested occupant/slot count. Pending requests do not consume capacity. Approval is the reservation point: the API locks the selected room row, recalculates approved occupants, and then approves only if the request still fits. Boarding House and Dormitory rooms remain available until their approved occupant count reaches `Room.max_occupants`; the Boarding House default is one seeker per room, while owners may raise the capacity. Apartment units and whole Houses are exclusive. A House approval locks the Accommodation row and rejects a second active property-level booking. Rejected/cancelled/completed/terminated bookings do not consume capacity. When an approved booking is cancelled or terminated, the room's derived status is recomputed. A paid booking cannot be cancelled; it can be terminated while retaining payment records.

Owners manage House facts in the existing property editor and manage rooms/units in the accommodation dashboard. Room management opens in a modal so the owner stays on the property list. The seeker property details form uses the selected room/unit capacity for its occupant input, includes the whole-house option for Houses, and multiplies Dormitory monthly rates by occupant count on the server. The property details and Prices modal show room/unit availability; Boarding House and Dormitory listings also show occupied and remaining slots. All writes remain under existing owner/admin/staff permission checks, and Staff cannot decide booking lifecycle changes.

Booking lifecycle values now include `completed` and `terminated`. Only an owner or administrator can close an approved booking; completion is rejected before the rental end date. Pending requests remain approvable/rejectable/cancellable, and competing pending requests are declined when an approval fills the space. For a capacity-based Boarding House or Dormitory room that still has slots left, other pending requests remain open and are rechecked at approval time. Apartment units and Houses remain exclusive.

The map and payment integrations use the existing accommodation and booking foreign keys; no payment or map table was added. The move-in payment continues to be created on approval. Cancelled bookings with payment records are blocked so an existing payment trail is not erased; termination preserves it.

## Owner accommodation UI and service-area validation

Owner property cards use a fixed 16:10 media frame with `object-fit: cover`, equal row heights, and aligned information/actions. Cards expose View, Edit, Manage rooms/units/listing, and Delete; the separate Photos and Update location card buttons were removed. Property photos remain available in the management modal's Photos tab, and location remains in the Edit property form. Room management opens in a scrollable dialog with a fixed header and close button, so the owner stays on the accommodation list.

The Add Room form no longer asks for a manual availability status. New rooms start available; the owner sets the room name, optional description, maximum occupants, and monthly price. Boarding House rooms default to one occupant, Dormitory rooms default to four, and the owner can change the maximum within the backend limit of 1–30.

Property create/update validates the city string against `Minglanilla` and requires any map pin to fall inside the conservative `SERVICE_AREA_BOUNDS` envelope. The frontend repeats the same check before submission. This is not an exact municipal-boundary polygon: it rejects pins clearly outside the service area, while the city string remains authoritative. A production boundary check should use a maintained Minglanilla GeoJSON polygon with point-in-polygon validation in Django and the map picker.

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
| GET | `/payments/` | Seeker move-in payments, balances, and payment history. |
| POST | `/payments/bookings/<id>/cash/` | Seeker creates a pending cash payment for the booking's full move-in payment. |
| POST | `/payments/bookings/<id>/maya/` | Seeker creates or reuses a Maya hosted-checkout payment for the booking's full move-in payment. |
| GET | `/payments/<id>/` | Tenant, assigned property team, or admin reads payment details. |
| POST | `/payments/<id>/cancel/` | Tenant cancels their pending Maya payment through Maya's documented cancel API. |
| POST | `/payments/<id>/cash-confirm/` | Owner/admin or explicitly permitted assigned staff confirms physical cash. |
| GET | `/payments/<id>/receipt/` | Authorized user reads a receipt; only paid payments have one. |
| GET | `/dashboard/payments/` | Owner/admin payment aggregates; staff only see assigned property payments. |
| POST | `/webhooks/maya/` | Public Maya callback; timestamp and RSA-SHA256 signature verification are mandatory. |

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
- `0017_replace_paymongo_with_maya.py`: preserves historical online provider identifiers in renamed legacy columns, changes historical method values to `legacy_online`, and adds Maya's payment identifier plus the `cancelled` status. Earlier migrations remain unchanged.

Install requirements and migrate:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe backend\manage.py migrate
.\.venv\Scripts\python.exe backend\manage.py runserver
```

The app must be configured with its existing PostgreSQL environment (`DATABASE_URL` or `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT`). Do not set a SQLite URL.

Maya variables for hosted online checkout:

```dotenv
MAYA_MODE=sandbox
MAYA_PUBLIC_KEY=pk-...
MAYA_SECRET_KEY=sk-...
MAYA_WEBHOOK_PUBLIC_KEY_1=-----BEGIN PUBLIC KEY-----...
MAYA_WEBHOOK_PUBLIC_KEY_2=-----BEGIN PUBLIC KEY-----...
FRONTEND_BASE_URL=http://localhost:5173
```

Configure Maya Checkout webhooks for the payment success, failure, expiry, and cancellation events and point them to `https://<your-domain>/api/webhooks/maya/`. Copy both webhook-signing public keys for the matching Maya environment into the environment variables above. Maya recommends allowlisting its environment-specific webhook source IP addresses at the hosting/network layer. Do not infer sandbox or production from API key prefixes; set `MAYA_MODE` explicitly. The user's current Maya credentials and webhook-dashboard access have not yet been verified, so live checkout has not been established.

Maya documents `PAYMENT_SUCCESS` as semi-final because a later void/refund can still change the financial outcome. This application does not yet provide a refund/void workflow or scheduled reconciliation for post-success reversals; owners should reconcile those cases in Maya and the Staybnb ledger until that workflow is implemented. The payment webhook expects the `PAYMENT_SUCCESS`, `PAYMENT_FAILED`, `PAYMENT_EXPIRED`, and `PAYMENT_CANCELLED` events.

## Verification

Added backend tests cover the existing rental/payment/review behavior plus Boarding House and Dormitory shared-slot approval and release, Apartment exclusivity, House capacity and availability release, owner room creation defaults, and Minglanilla city/pin validation.

Run:

```powershell
.\.venv\Scripts\python.exe backend\manage.py check
.\.venv\Scripts\python.exe backend\manage.py test core
npm --prefix frontend run build
```

The dashboard read currently refreshes overdue schedule statuses lazily. Production should add a scheduled worker for due dates and abandoned Maya payment reconciliation before relying on unattended expiration. Maya credentials, matching environment public keys, and enabled webhook subscriptions must be configured to exercise a real hosted checkout; automated tests use generated local signing keys and mocked provider responses and do not charge money.

For the Maya replacement, `manage.py check` passed, migration state reported no model changes, all 45 backend tests passed against a temporary PostgreSQL test database, and `npm run build` passed. The production bundle still reports the existing unresolved-at-build-time `/static/images/...` runtime references and a JavaScript chunk over 500 kB. No real Maya credentials were configured for this verification, so no live/sandbox checkout or actual Maya webhook delivery was claimed or performed.
