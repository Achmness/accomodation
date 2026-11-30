# Staybnb database implementation notes

## Database change

Staybnb uses the PostgreSQL database configured through `DATABASE_URL` or the
`DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, and `DB_PORT` variables. Apply
schema changes with:

```powershell
python backend\manage.py migrate
```

The schema and data conversion in migration
`core.0003_propertyimage_staffpermission_and_more` and its follow-up index
migrations were applied to the configured PostgreSQL database. The first
migration copies existing single-photo paths, staff access flags, and rent
values into the new schema.

## Database constraints

The models in `backend/core/models.py` now enforce these rules in PostgreSQL:

- User roles must be `admin`, `owner`, `staff`, or `seeker`.
- Property types must be `Boarding house`, `Apartment`, `House`, or `Dormitory`.
- Property statuses must be `active` or `inactive`.
- Room statuses must be `available`, `occupied`, or `maintenance`.
- Inquiry statuses must be `new` or `answered`.
- Booking statuses must be `pending`, `approved`, `declined`, `cancelled`, `completed`, or `terminated`.
- Accommodation and room capacity must be at least one occupant.
- Latitude and longitude must be in their geographic ranges when supplied.
- Photo categories must be from the declared category list.
- An assignment cannot contain the same staff permission twice.
- A property can have at most one cover photo at a time.
- Prices use positive integer fields, which Django maps to nonnegative database
  checks. Booking snapshots use a positive big integer field.

Foreign keys continue to enforce the existing ownership/relationship behavior:
property deletion cascades to its photos, rooms, requests, and staff assignments;
room deletion clears a booking's optional room; deleting a seeker clears their
optional inquiry link and deletes their bookings.

Cross-table rules cannot be represented as ordinary PostgreSQL row CHECK
constraints. The application validates that a selected room belongs to the
booking's property and that staff assignments reference active staff accounts.

## Indexes

The migration adds indexes for current query patterns:

- Properties by status, type, and price; and by status/featured/newest ordering.
- Users by role and active state for dashboard role counts and active-owner
  lookups.
- Rooms by property and status.
- Bookings by property and status, and by room and status.
- Inquiries by property and status.
- Photos by property, display order, and ID.
- Django creates indexes on other foreign keys. Where the composite indexes
  already cover a foreign-key lookup, the redundant single-column index is
  disabled. Unique constraints provide their own supporting indexes.

Public text search uses case-insensitive substring matching (`icontains`) on
property name, city, and address. A normal B-tree index does not accelerate that
substring search. PostgreSQL has `pg_trgm` available, but the configured
database role cannot create extensions. Trigram indexes are therefore not part
of this migration. A database administrator can install `pg_trgm` and create
GIN trigram indexes if query plans later show that text search needs them.

## Multiple property photos

The old `Accommodation.image` field is replaced by `PropertyImage`, with a
foreign key to its property. Each photo stores a media path, caption, category,
sort order, cover flag, and creation time. Categories include general, exterior,
room, bathroom, kitchen, facility, common area, and other. Uploads accept
multiple JPG/JPEG/PNG/WEBP files, each up to 4 MB. Files are stored under
`instance/media/uploads/`; their rows are stored in PostgreSQL.

The property editor uploads several photos in one save and allows category and
caption metadata for that upload batch. Existing photos can be recategorized,
recaptioned, selected as the cover, or removed from the dashboard. The seeker
property detail page renders the full ordered gallery. The list API retains an
`image` cover URL for cards and older UI code; property detail/dashboard payloads
also include an `images` array.

The `POST /api/dashboard/accommodations/<id>/photos/` endpoint also supports
multipart photo uploads. `PATCH` updates a photo's caption, category, order, or
cover selection; `DELETE` removes the database row and its stored file. These
operations require property detail-edit permission. Property deletion removes
all associated photo files as well as cascading photo rows.

## Staff permissions

The two permission booleans are now rows in `StaffPermission`, linked to a
`StaffAssignment`. Each row stores one constrained code: `edit_details` or
`edit_location`. This avoids adding another boolean column for every future
permission type. The staff API still returns and accepts the existing
`can_edit_details` and `can_edit_location` booleans so the React controls do not
need a new payload shape.

Migration `0003` converted the existing boolean values to permission rows before
dropping those columns. It reverses that conversion if rolled back.

## Booking rent snapshots and lifecycle

`Booking.monthly_rent_snapshot` records the monthly rent at request time. A
room-specific request snapshots that room's price; a request for any room
snapshots the property's base monthly price. Dashboard request data includes
the snapshot, so later price edits do not change the historical request amount.

For existing bookings, the migration backfills the snapshot from the room's
current price when a room is linked, or the property's current price when no
room is linked. The original historical price was not present in the old schema,
so that backfill is necessarily an estimate based on the current stored value.

Booking approval is the point where capacity is reserved. Pending requests do
not consume capacity. Boarding House and Dormitory rooms share
`Room.max_occupants` slots; Apartment units are exclusive. Approval locks the
room row before checking current approved guest counts, preventing concurrent
approvals from exceeding room capacity. House bookings have no room link and
lock their Accommodation row before checking for another approved whole-house
booking. Approvals that fill a space decline other pending requests for that
space; pending requests for a capacity-based room with slots left remain
independent and are checked against current capacity when each is approved.
Cancelled, declined, completed, and terminated bookings release capacity.
Owners/admins can complete an approved stay after its rental end date or
terminate it; cancellation is rejected when payment records exist to preserve
financial history.

## Capacity and accommodation types

Migration `0012_remove_booking_booking_status_valid_and_more` adds
`Accommodation.max_occupants`, `bedrooms`, and `bathrooms` for whole-house
facts. It adds `Room.description`, `max_occupants`, `bedrooms`, and `bathrooms`
for Boarding House/Dormitory rooms and Apartment units. Existing `Room.price`
and `RentalPricing` continue to hold room/unit rent; Dormitory totals are
calculated as monthly price per occupant multiplied by occupant count and
rental duration. `Booking.guest_count` remains the persisted requested
occupant count, so no duplicate occupancy table is needed. `PropertyImage.room`
continues to associate room/unit photographs with their parent accommodation.
`Room.max_occupants` defaults to 1, so a Boarding House room is one seeker per
room until the owner raises its capacity; Dormitory rooms use the same field
for their shared slot count. Apartment units remain exclusive regardless of
their stated maximum occupants.

The database enforces positive capacity on both Accommodation and Room, while
the API applies type-specific checks: Houses cannot have bookable rooms;
room-based listings require a selected space; guest count must not exceed that
space's configured capacity; and type changes are blocked once room or booking
records exist. Capacity reductions are rejected when they would fall below
approved occupant counts. These cross-table checks live in the transactional
API because PostgreSQL CHECK constraints cannot safely aggregate related rows.

The migration preserves existing booking statuses; automatic conflict handling
applies to approvals after migration.

## Online payment provider history and Xendit schema

Migration `0017_replace_paymongo_with_maya.py` is historical and remains unchanged. It preserves the original PayMongo provider identifiers in `legacy_online_checkout_id` and `legacy_online_payment_id`, converts older PayMongo method values to `legacy_online`, and adds Maya compatibility fields. Existing amounts, references, statuses, receipts, booking foreign keys, and schedule links remain as stored.

Migration `0018_xendit_payment_session.py` is additive. It adds nullable unique `xendit_session_id` and `xendit_payment_id` fields, permits the new `xendit` method in the method constraint, and retains `cash`, `maya`, and `legacy_online` for historical rows. It does not update or delete existing records. `Payment` continues to link to the same `Booking`, `PaymentSchedule`, and tenant rows; `PaymentReceipt` and `PaymentWebhookEvent` remain the shared ledger/idempotency tables.

New online checkouts use Xendit Payment Sessions (`PAYMENT_LINK`, country `PH`, currency `PHP`). The Xendit Session ID is saved in `Payment.xendit_session_id`, and the underlying verified Payment ID is saved in `Payment.xendit_payment_id`. The server verifies the Xendit callback token, fetches the canonical Session and underlying Payment, checks status/reference/currency/amount, locks affected payment rows, updates the schedule, and creates a receipt only after the Payment API reports `SUCCEEDED`. Duplicate session webhooks are keyed in the existing `PaymentWebhookEvent` table. Xendit Test/Live configuration uses `XENDIT_MODE`, `XENDIT_SECRET_KEY`, and a mode-specific `XENDIT_WEBHOOK_TOKEN`; the local example file contains placeholders only.

Legacy Maya code is retained only to allow already pending Maya records to be reconciled or canceled; no new Maya checkout can be created. The PayMongo/Maya migration history remains intentionally visible in the migration directory and must not be edited. See `FEATURE_IMPLEMENTATION.md` for Xendit Test Mode dashboard and webhook setup. Apply the additive schema migration using:

```powershell
.\.venv\Scripts\python.exe backend\manage.py migrate
```

## Files involved

- `backend/core/models.py` — models, constraints, indexes, photo categories,
  permission rows, and rent snapshot.
- `backend/core/migrations/0003_propertyimage_staffpermission_and_more.py` —
  schema and data conversion.
- `backend/core/migrations/0004_*.py` and `0005_*.py` — remove duplicate
  foreign-key indexes and add the final listing/account indexes.
- `backend/core/views.py`, `backend/core/urls.py`, and
  `backend/core/permissions.py` — API validation, serialization, storage, and
  authorization.
- `backend/core/migrations/0012_remove_booking_booking_status_valid_and_more.py` —
  capacity/layout fields, database checks, and lifecycle choices.
- `frontend/src/components/dashboard/Accommodations.jsx` and
  `frontend/src/components/property/PropertyEditor.jsx` — owner room/unit and
  House management controls.
- `frontend/src/pages/PropertyDetailsPage.jsx` and
  `frontend/src/components/property/GalleryModal.jsx` — type-aware seeker
  availability, occupant selection, and booking request display.
- `frontend/src/components/property/PropertyEditor.jsx` — multi-photo upload
  and management controls.
- `frontend/src/pages/PropertyDetailsPage.jsx` — seeker photo gallery.
- `frontend/src/components/dashboard/DashboardPage.jsx` and
  `frontend/src/components/dashboard/Requests.jsx` — photo management and
  rent-snapshot display.
- `backend/core/management/commands/seed_demo.py` and
  `backend/core/tests.py` — fixtures updated for the normalized permission
  model and booking snapshot.
