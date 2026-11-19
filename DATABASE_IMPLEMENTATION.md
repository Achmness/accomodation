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
- Booking statuses must be `pending`, `approved`, or `declined`.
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

When an owner or admin approves a pending booking for a specific room, the API
transaction changes the room from available to occupied and changes every
other pending booking for that room to declined. If the room is no longer
available, approval returns a conflict and leaves the booking pending. A booking
without a selected room does not occupy a room or auto-decline other requests.
Declining a booking does not change room availability. Manually reopening a room
by changing its status remains an explicit property-team action.

The migration preserves existing booking statuses; automatic conflict handling
applies to approvals after migration.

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
- `frontend/src/components/property/PropertyEditor.jsx` — multi-photo upload
  and management controls.
- `frontend/src/pages/PropertyDetailsPage.jsx` — seeker photo gallery.
- `frontend/src/components/dashboard/DashboardPage.jsx` and
  `frontend/src/components/dashboard/Requests.jsx` — photo management and
  rent-snapshot display.
- `backend/core/management/commands/seed_demo.py` and
  `backend/core/tests.py` — fixtures updated for the normalized permission
  model and booking snapshot.
