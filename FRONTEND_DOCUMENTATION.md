# Staybnb Frontend Technical Documentation

This document describes the React application currently in this repository. It is based on the checked-in frontend source and the Django API paths called by that source. It distinguishes existing behavior from items that the UI suggests but which are not implemented in the frontend.

## 1. Project overview

Staybnb's frontend is a single page application for browsing rental properties, viewing property and room information, submitting booking requests or inquiries, and managing property listings and administrative work. It also contains a payment dashboard, multi-image gallery, and guest-review interface.

The frontend uses React 19, React DOM 19, React Router 7, Vite 6, Leaflet 1.9, and React Leaflet 5. JavaScript modules and JSX are used; there is no frontend TypeScript configuration or separate state-management package. React component state and URL search parameters carry the UI state.

The frontend is served by Vite during development. Vite forwards `/api`, `/media`, and `/static` requests to Django at `http://127.0.0.1:8000`. Requests use same-origin credentials. Django owns authentication, authorization, business validation, pricing, booking/payment records, and persistence; React displays responses and sends user input.

```mermaid
flowchart LR
  Browser[React pages and components] -->|fetch /api with session cookie and CSRF token| Vite[Vite dev server]
  Vite -->|proxy| Django[Django REST API]
  Django --> DB[(Configured database)]
  Django --> Media[Configured media/static URLs]
  Media --> Browser
```

The frontend code does not configure or directly connect to SQLite/PostgreSQL. It calls Django endpoints; the backend settings determine the database. The browser uses relative API paths, so a deployment must route those paths to Django (or configure an equivalent reverse proxy).

## 2. Frontend directory and file guide

### Project and tooling files

| File | Responsibility |
|---|---|
| `frontend/index.html` | Vite HTML shell. The React root is mounted into its `#root` element. |
| `frontend/package.json` | Package name, scripts, runtime dependencies, and development dependencies. Scripts are `dev`, `build`, and `preview`; there is no test or lint script. |
| `frontend/package-lock.json` | npm's resolved dependency tree and versions. |
| `frontend/vite.config.js` | Enables the React plugin and proxies API, media, and static paths to Django on port 8000. |
| `frontend/README.md` | Frontend setup notes. It is not a complete feature/API reference and does not fully describe the current gallery, review, or payment implementation. |

### `frontend/src`

| Path | Responsibility and connections |
|---|---|
| `src/main.jsx` | Entry point: imports React, `createRoot`, `BrowserRouter`, `App`, global/site CSS, Leaflet CSS, and `app.css`; renders `App` under `React.StrictMode` and `BrowserRouter`. |
| `src/App.jsx` | Authentication bootstrap, logout, shared header, and route table. Composes pages and injects the authenticated `user` or callbacks as props. |
| `src/app.css` | Application-specific styling, including the property details, gallery/review, and payment presentation. Imported after shared CSS. |
| `src/services/api.js` | Shared `refreshCsrf()` and `api()` fetch helpers. Handles session credentials, JSON/FormData, CSRF header, and response errors. |
| `src/hooks/useLoad.js` | Reusable async GET/loading/error state hook used by the home, listing, and detail pages. |
| `src/hooks/useComparison.js` | Subscribes React components to the shared comparison selection (`utils/comparison.js`) and exposes add/remove/clear/count helpers. |
| `src/utils/comparison.js` | Browser-local comparison selection store (`staybnb-comparison-units`): normalizes `room:<id>`/`property:<id>` keys, prevents duplicates, caps selections at four, persists to `localStorage`, and emits a same-tab change event. |
| `src/utils/budget.js` | Browser-local tenant budget and estimate store (`staybnb-comparison-budget`, `staybnb-comparison-estimates`), plus PHP-safe totals, missing-value handling, remaining-budget, and usage calculations. Never writes official listing data. |
| `src/utils/app.js` | Shared property type choices, PHP formatting helper, `staffRole()` check, and `firstName()`/`initials()` display helpers. |
| `src/utils/stays.js` | Browser-local helpers for favorites (`staybnb-favorite-{id}`), recently viewed (`staybnb-recently-viewed`), and notification read state (`staybnb-notifications-read`). |
| `src/pages/HomePage.jsx` | Landing page, server-provided metrics/featured properties/categories/map points, and `PropertyCard` list. |
| `src/pages/PropertiesPage.jsx` | Search result page; reads filters from URL search parameters and renders three-section property cards (image, information, pricing) and map. Each card control fetches the full property payload and opens `GalleryModal` on a specific tab without navigating. |
| `src/pages/PropertyDetailsPage.jsx` | Loads one property, displays location/photos/prices/facilities/rules/rooms/owner, booking and inquiry forms, compare toggles on room offers/whole-house listings, and opens `GalleryModal` in full or photos-only mode. |
| `src/pages/ComparisonPage.jsx` | Public `/compare` page: fetches selected properties, revalidates selected rooms/houses, renders a responsive side-by-side table, and provides the tenant-only monthly budget planner. Loads `ComparisonPage.css`. |
| `src/components/comparison/CompareToggle.jsx` | Reusable room/whole-house compare button showing selected state and disabling unavailable units or new selections beyond the four-unit cap. |
| `src/components/comparison/ComparisonTray.jsx` | Global fixed selection tray with counter, removal chips, clear action, and a Compare selected link shown at two or more selections; hidden on `/compare` and auth routes. |
| `src/pages/LoginPage.jsx` | Thin wrapper rendering shared `AuthPage` in login mode. |
| `src/pages/RegisterPage.jsx` | Thin wrapper rendering shared `AuthPage` in registration mode. |
| `src/pages/PaymentDashboardPage.jsx` | Seeker move-in payment/history, cash and Xendit Payment Session actions (legacy Maya rows remain identifiable), receipt links, and checkout cancellation request. |
| `src/pages/dashboard/SeekerDashboardPage.jsx` | Seeker personal area at `/my-staybnb`: URL-driven tabs for overview, personal info, account security, favorites, recently viewed, bookings, rental payments, and notifications; profile/avatar update, password change, and post-checkout review actions. |
| `src/components/seeker/BookingReviewModal.jsx` | Centered post-checkout review dialog for the Bookings tab: overall and five category star ratings, quick tags, optional comment, and create/update submission. |
| `src/pages/dashboard/DashboardPage.jsx` | Staff/owner/admin dashboard shell, tab navigation, dashboard loading, property/room/photo operations, request status changes, and subcomponent composition. |
| `src/components/auth/AuthPage.jsx` | Shared login/registration form, API submission, client-side password fields, authenticated-user callback, and role-based redirects (staff to `/dashboard`, seekers to `/` after login). |
| `src/components/common/Notice.jsx` | Small accessible status/error message wrapper. |
| `src/components/layout/Header.jsx` | Main navigation, browse search/filter controls, signed-in avatar account dropdown, signed-out Log in/Sign up actions, and mobile menu toggle. |
| `src/components/layout/SiteFooter.jsx` | Public-site footer links and branding. |
| `src/components/layout/LogoMark.jsx` | Inline SVG brand mark reused by header, footer, authentication page, and seeker sidebar. |
| `src/components/maps/LocationMap.jsx` | Read-only Leaflet map with markers/popups linking to property detail pages. |
| `src/components/maps/LocationPicker.jsx` | Editable map picker; `MapClickPicker` reports selected coordinates to its parent callback. |
| `src/components/property/PropertyCard.jsx` | Compact property link card with image, featured marker, location, and monthly price. |
| `src/components/property/PropertyEditor.jsx` | Controlled property add/edit form, location picker, permissions-based field display, and selected multiple image upload metadata. |
| `src/components/property/RentalPricingEditor.jsx` | Rental rate list and add/deactivate controls for daily, weekly, and monthly property/room pricing. |
| `src/components/property/GalleryModal.jsx` | Shared property-details and photo-gallery modal with optional photos-only mode, category and tab navigation, image viewer, review summary/list/submit/edit/delete interactions, sharing, and browser-local favorite (using `utils/stays.js`). Records the property as recently viewed. Contains `ReviewsPanel`. |
| `src/components/dashboard/Overview.jsx` | Role-specific summary tiles, property map/list, recent requests, and admin user summary. |
| `src/components/dashboard/Requests.jsx` | Booking request approve/decline and inquiry mark-answered controls. Calls parent `onChange`. |
| `src/components/dashboard/StaffAccess.jsx` | Per-property staff assignment and toggles for detail, location, and cash-payment permissions. |
| `src/components/dashboard/Users.jsx` | Admin account creation/listing, role changes, activation, and deactivation. **Current source uses `useState` but does not import it, so rendering this component raises a runtime `ReferenceError`.** |
| `src/components/dashboard/System.jsx` | Admin system counts/database display; invokes the supplied loader on mount. |
| `src/components/dashboard/PaymentManagement.jsx` | Owner/staff payment list, aggregates, pending cash confirmation, upcoming move-in payments, and receipt links. |

### Stylesheet organization

Component and page styles are co-located with their JSX files and imported by them (for example `src/components/layout/Header.jsx` imports `Header.css`, and `src/pages/HomePage.jsx` imports `HomePage.css`). `src/app.css` contains only global design tokens, reset/base typography, buttons, forms, and shared primitives such as `.panel`, `.tag`, `.card-img`, and `.map-frame`. `src/main.jsx` imports `node_modules/leaflet/dist/leaflet.css` and then `src/app.css` after `App.jsx`, keeping global rules last in the cascade. The old root `static/css/` directory no longer exists. The build still warns about `/static/images/hero.jpg` and similar optional photos; a check of `static/images/` found only `search.png` and `README.txt`, so those JPG assets are absent and the CSS gradient fallbacks are used.

The repository also has assets and Django files outside `frontend/`; those are not React modules. The frontend relies on Django for API behavior, and Vite only proxies requests.

## 3. Application startup, routing, and authentication

`main.jsx` renders the app inside `BrowserRouter`, enabling history-based routes (for example `/properties/6`) and React Router's `Link`, `Navigate`, and hooks. `App.jsx` defines:

| Route | Page | Access behavior in React |
|---|---|---|
| `/` | `HomePage` | Public. |
| `/properties` | `PropertiesPage` | Public; filters are URL query parameters. |
| `/properties/:id` | `PropertyDetailsPage` | Public detail view; booking form is shown only to a seeker. |
| `/compare` | `ComparisonPage` | Public; renders units stored in this browser's comparison selection and revalidates them against the property detail endpoint. |
| `/payments` | `PaymentDashboardPage` | Waits for auth bootstrap, then renders this page. The component loads payment data only for a seeker. |
| `/login` | `LoginPage` | Waits for auth bootstrap. |
| `/register` | `RegisterPage` | Waits for auth bootstrap. |
| `/dashboard` | `DashboardPage` | `staffRole(user)` must pass (admin, owner, or staff); otherwise redirects to `/login`. Backend authorization remains essential. |
| `/my-staybnb` | `SeekerDashboardPage` | Waits for auth bootstrap. A seeker renders the personal area; staff roles redirect to `/dashboard` and signed-out visitors to `/login`. Tabs use the `?tab=` query parameter. |
| `*` | Not-found view | Link back to `/`. |

At startup `App` fetches `/api/csrf/`, then `/api/auth/me/`; it stores `data.user` in `user` state and marks `authLoaded` true whether the lookup succeeds or fails. Login/registration uses `/api/auth/{mode}/`, refreshes the CSRF token, calls `onAuthenticated`, then sends staff roles to `/dashboard`, a safe non-auth `next` path when present, otherwise seeker login to `/` and seeker registration to `/my-staybnb`. Logout posts `/api/auth/logout/`, refreshes CSRF, clears local user state, and navigates home. This is session-cookie authentication: the frontend does not store a bearer token.

The header is omitted on `/login`, `/register`, `/my-staybnb`, and all `/dashboard...` routes. Payments and property details retain the public header. React role checks control presentation/navigation only; Django must enforce every sensitive operation.

## 4. Shared API and data-loading behavior

### `services/api.js`

`refreshCsrf()` GETs `/api/csrf/` with `credentials: "same-origin"` and holds the returned `csrfToken` in module memory. `api(path, options)`:

1. Defaults to GET and uppercases an explicit method.
2. JSON-stringifies non-string, non-`FormData` bodies and sets `Content-Type: application/json`.
3. For non-safe methods, refreshes CSRF if necessary and sends `X-CSRFToken`.
4. Calls `fetch` with same-origin credentials and supplied options.
5. Parses JSON (empty object for HTTP 204 or invalid JSON).
6. Throws an `Error` with response `error`, `detail`, flattened validation strings, or an HTTP fallback, attaching `status`.

Uploads use `FormData`, allowing the browser to create the multipart boundary. Components generally catch errors locally and display them via `Notice`, inline text, or role-status elements. There is not a global request interceptor, cancellation controller, retry logic, or common loading component.

### `hooks/useLoad.js`

`useLoad(load, deps)` stores `{data,error,loading}`. Its memoized `reload()` sets loading, calls the supplied loader, and stores either its result or its error message. An effect runs `reload()` when its callback identity/dependencies change. Pages use it for initial GET data; dashboards mostly implement local equivalents.

## 5. Page and feature behavior

### Landing page and property discovery

`HomePage` GETs `/api/home/` and expects `stats`, `featured`, `categories`, and `markers`. It renders the marketing sections, four property categories from `TYPES`, featured `PropertyCard`s, a `LocationMap`, and footer. Calls-to-action are `Link`s to properties, registration, and email.

`PropertiesPage` serializes `useSearchParams()` to make its GET `/api/properties/?...` depend on current query parameters. It renders three-section result cards beside the map: image, information, and pricing. Information is ordered type, name, rating/review count, location, room type, and amenities/advantages; pricing shows monthly rent, available rooms, and a View property button. Every control opens the shared `GalleryModal` on its matching tab (image and View property → Photos; type/name/location/room/amenities → Info; rating → Reviews; price → Prices) after fetching the full detail payload. The pricing column also has a Compare rooms shortcut that opens the modal on Prices and shows how many rooms at that property are already selected. Missing ratings, rooms, or facilities render empty-state text from the summary fields `rating`, `review_count`, and `room_types`. A hovered result ID highlights the matching map marker. The `Header` supplies search (`q`) and live filters (`type`, `max_price`, `sort`); changing a filter updates the URL, causing the list hook to reload. The exact accepted filters and backend sorting are controlled by Django, not the React component.

`PropertyCard` links its entire card to `/properties/{id}`. Listing imagery uses the property `image` field as a CSS background when present, otherwise a CSS class fallback.

### Property detail, gallery, booking, and inquiry

`PropertyDetailsPage` takes `id` from `useParams()` and GETs `/api/properties/{id}/`. It derives room-specific pricing and a client-side estimate from the response's `rental_pricing`, `room_list`, `images`, and room `images`; the backend remains the authoritative source for booking price. Facilities and rules are newline-delimited strings split for display.

Sections on the page include location/map, photo previews, pricing, facilities and description, house rules, available room offers, owner details, and a sidebar. The sidebar's booking form appears only when `user?.role === "seeker"`; otherwise it gives login/register links when signed out, or a role explanation. The separate inquiry form is rendered regardless of role and pre-fills name/email when a user exists. Each room offer and the whole-house fact block include a `CompareToggle`; unavailable rooms/houses cannot be added as available comparisons.

The shared `submit(event, endpoint)` prevents native form submission, extracts `FormData` into an object, and POSTs to `/api/properties/{id}/{endpoint}/`. `endpoint` is `bookings` or `inquiries`. For booking, the UI sends fields such as `rental_period`, `rental_duration`, `guest_count`, `move_in`, `room_id`, and `note`; it reports the returned ID and `rental_total_amount`. It does not submit an authoritative amount. On success it resets the form; on failure it displays an error and maps 401 to a seeker-login message.

### Image gallery and reviews

`GalleryModal` receives `property`, `user`, `onClose`, optional `startTab`, optional `photosOnly`, and optional `onChangeImage` (the current callers do not pass `onChangeImage`). It combines accommodation images with room images and adds each room label for display. Category mapping groups room, bathroom, building/exterior/facility/common-area, and dining/kitchen values. Only categories with images are displayed, plus `All Photos`.

The full modal opens from listing-card controls (image and View property → Photos; type, name, location, room type, amenities → Info; rating → Reviews; rent → Prices), each of which fetches `/api/properties/{id}/` first because the list payload is summary-only. It also opens from rental-rate rows on the detail page. `photosOnly` hides the Prices/Reviews/Info/Map tabs and their content while keeping the header, photo categories, image grid, and image viewer; photo previews and View all photos use this mode.

Tabs are Prices, Photos, Reviews, Info, and Map. Photos show category counts and a responsive image grid; selecting a tile opens a viewer with previous/next buttons. Escape closes the viewer/modal and arrow keys navigate images. The modal locks body scrolling while mounted. Share uses `navigator.share()` or clipboard fallback. Favorite state is saved in `localStorage` under a property-specific key; it is browser-local and not a server favorite. The Prices tab also renders a `CompareToggle` on each room card and on the whole-house card.

The header and tab bar use reduced vertical padding. On the full view the header can show a monthly-rate pill and a terracotta Request booking button beside Share, Favorite, and Close; the button uses the first available room (or no room for a House) and the rate pill is hidden at mobile widths. The Map tab switches the body to a full-bleed flex layout: the body padding and scrolling are removed, the map section has no max-width or margin, and the Leaflet container fills the remaining width and height to the modal's left, right, and bottom edges. `LocationMap` mounts a `MapResizer` that calls `map.invalidateSize()` after mount and on container resize, and the zoom control is moved to `bottomright`.

For the Map tab, `LocationMap` filters points to the Minglanilla service-area envelope and renders a custom price marker (`divIcon`) with a dark-brown price pill above a terracotta pin. It also renders an optional floating preview card anchored by projecting the marker's lat/lng to container pixels on `move`, `zoom`, and `resize`; the card flips below the marker when the top of the map is too close and is clamped horizontally. The card shows the cover thumbnail (or a solid placeholder), type and city, name, availability, monthly rate, and a Request booking button. Its × hides the card, and clicking the marker reopens it. `LocationMap` keeps its existing CircleMarker/Popup behavior for browse and detail maps when `priceBadges` is not set.

`ReviewsPanel` requests reviews and aggregate summary together, with `sort`, `rating`, `language`, `page`, and `page_size=8`. It shows aggregate rating/description/counts/distribution and summary categories returned by Django. It does not generate an AI summary; it displays the backend-provided summary and its availability state. The `Show more` button appends the next page. Language choices are taken from the response. Eligible booking choices are fetched only for a seeker. Submission includes booking ID, rating, language, review text, and optional category ratings. Existing review controls issue PATCH or DELETE to `/api/reviews/{id}/`; summary helpful feedback POSTs a boolean. Backend eligibility, ownership, and duplicate-submission rules must be enforced by Django.

### Rental pricing editor

`RentalPricingEditor({property})` loads `/api/properties/{property.id}/pricing/`, submits a new pricing row via POST, and deactivates by DELETE with the row ID. Its form accepts a whole-property or room scope, daily/weekly/monthly period, PHP price, and minimum duration. The form defaults to Monthly and one minimum period. Rows display the scope, period, per-period price, and minimum duration. The copy explains that whole-property rates are used for entire-house bookings and the public listing, room bookings use the room rate or room monthly price, Dormitory totals multiply by occupants, and Boarding House/Apartment totals apply once per booking. `DashboardPage` renders it in the property management modal when the property permissions allow details or management. Server validation is authoritative.

### Accommodation cards and room manager

`Accommodations` renders a responsive portfolio grid. Each property card has a fixed 16:10 media frame with `object-fit: cover`, a same-size placeholder when no cover exists, clamped title/location text, and aligned statistics/actions so rows stay the same height. Card actions are View, Edit, Manage rooms/units/listing, and Delete. The former Photos and Update location card buttons were removed; property photos stay in the management modal's Photos tab, and location stays in Edit property.

Clicking Manage rooms/units/listing opens `PropertyManager` inside the shared `.dash-modal` dialog instead of inserting a section above the list. The dialog shows the property name, address, type, room count, and monthly rent, with a fixed header and close button. Its body scrolls independently, locks page scrolling while open, closes on Escape or backdrop click, and keeps the existing Rooms, Photos, Rental pricing, Amenities & rules, and Staff access tabs. Room add/edit/delete, room-photo upload, and all existing API calls are unchanged.

The Add Room form no longer includes a manual Availability selector. New rooms start available; the form collects room name/number, room type/setup, optional description, maximum occupants, monthly price, and Apartment bedrooms/bathrooms. Boarding House rooms default to one occupant, Dormitory rooms to four, and the price field is optional with the property monthly rent shown as the fallback. The price label and helper text state whether the rate is per room, per bed/occupant (dormitories), or per unit (apartments). Labels, helper text, required/min/max validation, and a two-column grid that collapses to one column keep the form within the modal at mobile widths.

`PropertyEditor` keeps the City field read-only at Minglanilla and mirrors the backend service-area envelope before submission. An out-of-area city or pin shows a role="alert" message and prevents the save request; Django repeats the check. The envelope is conservative, not an exact municipal polygon.

### Payment pages

`PaymentDashboardPage({user})` loads `/api/payments/` when the user is a seeker. Xendit success/cancel returns first reach Django at `/api/payments/xendit/return/`, then redirect to `/my-staybnb?tab=payments&payment=return`; the seeker dashboard selects its Rental payments sidebar tab and the embedded payment component requests `/api/payments/?refresh_online=1`. Django retrieves the canonical Xendit Session and Payment before updating records. The return itself never changes payment status. Cash selection POSTs `/api/payments/bookings/{bookingId}/cash/` and remains pending until authorized physical confirmation. Online selection POSTs `/api/payments/bookings/{bookingId}/xendit/` and redirects to the returned `checkout_url`. Pending Xendit checkouts and historical pending Maya rows can be canceled through `/api/payments/{id}/cancel/`. Paid payments link to `/api/payments/{id}/receipt/?download=1`.

`PaymentManagement` GETs `/api/dashboard/payments/` and lists totals, payments, upcoming move-in payments, and conditionally rendered cash confirmation controls (`can_confirm`). Confirmation POSTs `/api/payments/{id}/cash-confirm/`. `PaymentManagement` refreshes after confirmation. Whether an owner/staff is authorized for a specific property must be decided by backend permission checks; hiding a button is not sufficient security.

### Owner, staff, and admin dashboard

`DashboardPage` fetches `/api/dashboard/`, and for admins also fetches `/api/dashboard/users/`. Its tabs show Overview, Accommodations, Requests, Payments, and for admins Users & accounts and System. The sidebar/header contains tab buttons and logout. `run(action, message)` wraps mutations in a busy state, refreshes dashboard data, reports success/error, and clears editing state.

Property creation/update posts multipart data to `/api/dashboard/accommodations/` or `/api/dashboard/accommodations/{id}/`. Property photo update/delete uses `/api/dashboard/accommodations/{id}/photos/`. Room create/update/delete uses `/api/dashboard/accommodations/{id}/rooms/`. Booking/inquiry status updates POST `/api/dashboard/requests/`. Room-specific multi-image upload POSTs `/api/properties/{id}/images/` with `room_id`, `images`, `category`, and `caption` fields. Staff management is delegated to `StaffAccess`, which GETs/POSTs/PATCHes/DELETEs `/api/dashboard/accommodations/{id}/staff/`.

`PropertyEditor` receives `property`, `types`, `owners`, `isAdmin`, `onSave`, `onPhotoUpdate`, `onCancel`, and `saving`. It initializes controlled values from the selected property or `emptyProperty`, builds a multipart `FormData` submission, appends selected photos and image category/caption, and uses permission fields (`details`, `location`, `manage`) to decide which controls to render. The `LocationPicker` emits clicked map coordinates through `onPick`. Existing photos are managed through parent callbacks. `RentalPricingEditor` is integrated into this management form.

`Overview` summarizes role-dependent counts and property map/recent booking rows. `Requests` shows booking details and inquiry content, and calls its `onChange` prop for approve/decline/answered operations. `Users` handles account create/role/active UI but currently has the missing `useState` import noted above. `System` calls `onLoad()` on mount and displays count and database information.

### Seeker dashboard

`SeekerDashboardPage` (rendered at `/my-staybnb` for seekers) GETs `/api/seeker/` for the profile, bookings, and derived notifications, plus `/api/properties/` to resolve favorite and recently viewed IDs into property cards. The active view is selected by `?tab=overview|profile|security|favorites|recent|bookings|payments|notifications`; unknown values fall back to overview. The sidebar keeps the Staybnb logo, a Back to site link, the tab nav, and the identity/logout footer. The Rental payments tab embeds `PaymentDashboardPage` instead of navigating away.

Favorites and recently viewed are browser-local. `utils/stays.js` reads/writes the existing `staybnb-favorite-{id}` keys, `staybnb-recently-viewed`, and `staybnb-notifications-read`; `PropertiesPage`, `PropertyDetailsPage`, and `GalleryModal` record opened properties, and the dashboard listens for focus/storage events to refresh counts. Notifications are derived by Django from the seeker's bookings and answered inquiries; read state stays in localStorage. Favorite cards also have a Compare rooms action that fetches the property detail and opens `GalleryModal` on Prices, where individual rooms can be selected.

Personal info PATCH/POSTs `/api/auth/profile/` (JSON, or multipart when an avatar file is selected) and Account security POSTs `/api/auth/password/`; both refresh the shared `user` through `onUserUpdate`.

#### Bookings and stay reviews

The Bookings table lists property/location, space, monthly rate, move-in, status, and actions. Each `/api/seeker/` booking includes `can_review` and a `review` object. `can_review` is true only for approved/completed bookings whose `rental_end` is before today; the frontend does not offer a review action for pending, declined, cancelled, terminated, or ongoing stays. Eligible unrated rows show a ★ Rate stay button; rated rows show a star/score badge and Edit link.

`BookingReviewModal` posts a new review to `/api/reviews/` with `booking_id`, `overall_rating`, the five category scores, `tags`, and `comment`, or PUTs an existing review to `/api/reviews/{id}/`. The backend verifies the booking belongs to the seeker, is approved/completed, has ended, and has no other review (one review per booking via the `Review` OneToOne). The response updates the row in place, so no reload is needed. The modal closes on Cancel, ×, Escape, or backdrop click, and locks page scrolling while open.

### Room comparison and monthly budget planning

`ComparisonPage` reads the browser-local selection from `utils/comparison.js`, groups selected units by property, and fetches each property's existing `/api/properties/{id}/` detail payload in parallel. Rooms are matched by `room_list` ID; a House is compared as one "Entire house" property-level unit. Selections whose property or room no longer exists, and non-House property-level units, are silently removed. Unavailable selected rooms remain visible with an "Unavailable" warning and can be removed, but cannot be newly selected. The page renders property/room identity, availability, monthly rent, minimum stay, capacity, bedrooms/bathrooms, property amenities, room details, and rental rules. Fields with no structured backend value (deposit, advance, electricity, water, internet, other charges, room-specific facilities) display "Not specified".

The comparison page also renders a tenant-only budget planner. A single monthly budget and per-room estimate fields (rent, electricity, water, internet, transport, other) persist in `localStorage`; rent is prefilled from the official monthly rate but remains editable. The planner shows partial totals when estimates are incomplete, shows remaining budget when a budget is entered, and only computes the usage percentage when the budget and all six estimate fields are provided. Negative input is clamped to zero; a missing or zero budget never causes division by zero. Estimates are planning data and never modify the property, room, or pricing records.

`CompareToggle` and `ComparisonTray` are rendered across Browse, Property Details, Favorites, and the global app shell. Selections are capped at four, duplicate keys are ignored, and the tray exposes removal, clear, a counter, and "Compare selected" once two or more units exist. The `/compare` route is public and a direct visit with fewer than two selections shows a prompt instead of blocking access.

### Authentication pages

`LoginPage` and `RegisterPage` delegate to `AuthPage` with `mode`. Registration exposes seeker/owner roles, full name, email, password and confirmation fields. Login uses email and password. `AuthPage` extracts the form into a JSON object, POSTs to `/api/auth/login/` or `/api/auth/register/`, refreshes CSRF after the session changes, then passes the returned user to `App`. It chooses `/dashboard` for staff roles, a validated same-origin `next` path when present, and otherwise sends seeker login to `/` and seeker registration to `/my-staybnb`. Client-side required/min-length controls improve usability but do not replace server validation.

## 6. API call index

The following table documents API paths called by the frontend. URL routing and actual HTTP verbs are verified from the call sites; response schemas and authorization are defined by Django. “Variable” paths substitute IDs from loaded records.

| Method | Endpoint | Frontend caller | Purpose |
|---|---|---|---|
| GET | `/api/csrf/` | `services/api.js`, `App`, `AuthPage` | Obtain/refresh CSRF token. |
| GET | `/api/auth/me/` | `App` | Restore current session user. |
| POST | `/api/auth/logout/` | `App` | End current session. |
| POST | `/api/auth/login/`, `/api/auth/register/` | `AuthPage` | Authenticate or create account. |
| PATCH, POST | `/api/auth/profile/` | `SeekerDashboardPage` | Update name, email, phone, and optional avatar (JSON or multipart). |
| POST | `/api/auth/password/` | `SeekerDashboardPage` | Change password after verifying the current one. |
| GET | `/api/seeker/` | `SeekerDashboardPage` | Seeker profile, bookings, and derived notifications. |
| GET | `/api/home/` | `HomePage` | Landing metrics, featured properties, categories, map markers. |
| GET | `/api/properties/` with query string | `PropertiesPage` | Search/filter/sort listings. Summary payload includes `rating`, `review_count`, and `room_types` alongside image, price, location, and room counts. |
| GET | `/api/properties/{id}/` | `PropertyDetailsPage` | Property, rooms, images and pricing detail data. |
| POST | `/api/properties/{id}/bookings/` | `PropertyDetailsPage` | Create booking request. |
| POST | `/api/properties/{id}/inquiries/` | `PropertyDetailsPage` | Create inquiry. |
| GET | `/api/properties/{id}/pricing/` | `RentalPricingEditor` | List pricing. |
| POST | `/api/properties/{id}/pricing/` | `RentalPricingEditor` | Create pricing. |
| DELETE | `/api/properties/{id}/pricing/` | `RentalPricingEditor` | Deactivate pricing row (sends ID body). |
| GET | `/api/properties/{id}/reviews/` | `GalleryModal` | Paginated/filterable reviews. |
| GET | `/api/properties/{id}/reviews/summary/` | `GalleryModal` | Overall and category summary/distribution. |
| GET | `/api/properties/{id}/reviews/eligible/` | `GalleryModal` | Seeker's eligible completed bookings. |
| POST | `/api/properties/{id}/reviews/submit/` | `GalleryModal` | Submit verified review. |
| POST | `/api/properties/{id}/reviews/helpful/` | `GalleryModal` | Record helpful/not-helpful choice. |
| POST | `/api/reviews/` | `BookingReviewModal` | Create a post-checkout stay review from a booking ID (1–5 overall and category scores, tags, comment). |
| PUT, PATCH, DELETE | `/api/reviews/{id}/` | `BookingReviewModal`, `GalleryModal` | Update or delete the current user's review. A 1–5 payload updates the stay-review fields and re-checks checkout eligibility. |
| GET | `/api/payments/` | `PaymentDashboardPage` | Seeker move-in payments and history; `?refresh_online=1` verifies pending Xendit sessions/payments server-side after return. |
| POST | `/api/payments/bookings/{id}/cash/` | `PaymentDashboardPage` | Create pending cash payment for the booking's full move-in payment. |
| POST | `/api/payments/bookings/{id}/xendit/` | `PaymentDashboardPage` | Create a Xendit Payment Session hosted checkout; browser redirects to returned URL. |
| GET | `/api/payments/xendit/return/` | `xendit_return` (Django) | Redirect browser to the seeker's Rental payments tab; does not mutate payment state. |
| POST | `/api/payments/{id}/cancel/` | `PaymentDashboardPage` | Cancel a pending Xendit session (or resolve a historical Maya session). |
| POST | `/api/payments/{id}/cash-confirm/` | `PaymentManagement` | Confirm received cash. |
| GET | `/api/payments/{id}/receipt/?download=1` | Payment pages | Download/view receipt. |
| GET | `/api/dashboard/` | `DashboardPage` | Role-scoped dashboard aggregates. |
| GET, POST, PATCH | `/api/dashboard/users/` | `DashboardPage`, `Users` | Admin list/create/update accounts. |
| GET | `/api/dashboard/system/` | `DashboardPage`, `System` | Admin system/database summary. |
| POST | `/api/dashboard/accommodations/` | `DashboardPage` | Create accommodation. |
| POST | `/api/dashboard/accommodations/{id}/` | `DashboardPage` | Update accommodation. |
| POST/PUT/PATCH/DELETE | `/api/dashboard/accommodations/{id}/photos/` | `DashboardPage` | Manage property photo metadata/removal, based on action. |
| POST/PATCH/DELETE | `/api/dashboard/accommodations/{id}/rooms/` | `DashboardPage` | Add/update/remove room. |
| POST | `/api/dashboard/requests/` | `DashboardPage` | Change booking or inquiry status. |
| GET, POST, PATCH, DELETE | `/api/dashboard/accommodations/{id}/staff/` | `StaffAccess` | List/assign/update/remove assigned staff. |
| POST | `/api/properties/{id}/images/` | `DashboardPage` | Upload multiple room images. |
| GET | `/api/dashboard/payments/` | `PaymentManagement` | Owner/staff payment metrics and rows. |

This is an inventory of frontend calls, not a guarantee that every endpoint is reachable or secure in the current Django configuration. Confirm corresponding Django URL patterns, accepted verbs, serializer validation, and permissions before extending a feature.

## 7. Data movement and interaction flows

### Session bootstrap and protected dashboard route

```mermaid
sequenceDiagram
  participant Browser as App.jsx
  participant Django as Django API
  Browser->>Django: GET /api/csrf/
  Django-->>Browser: CSRF token + session cookie
  Browser->>Django: GET /api/auth/me/ (same-origin credentials)
  Django-->>Browser: user or unauthenticated error
  Browser->>Browser: store user, render routes
  Browser->>Browser: staffRole(user) gates /dashboard UI
```

### Property detail and booking request

```mermaid
sequenceDiagram
  participant Page as PropertyDetailsPage
  participant Hook as useLoad
  participant API as services/api.js
  participant Django
  Page->>Hook: load callback + property ID dependency
  Hook->>API: GET /api/properties/{id}/
  API->>Django: same-origin fetch
  Django-->>Hook: property, room, image, price data
  Hook-->>Page: data/error/loading state
  Page->>Page: render details; estimate from selected configured rate
  Page->>API: POST /api/properties/{id}/bookings/ (form values)
  API->>Django: JSON + session cookie + CSRF header
  Django-->>Page: booking ID and server-calculated rental amount or error
```

### Gallery/reviews

```mermaid
flowchart LR
  Browse[PropertiesPage card control] -->|GET detail payload| Modal[GalleryModal full tabs]
  Browse -->|image / View property| PhotosTab[Photos tab]
  Browse -->|type / name / location / room / amenities| InfoTab[Info tab]
  Browse -->|rating| ReviewsTab[Reviews tab]
  Browse -->|rent| PricesTab[Prices tab]
  PhotosTab --> Modal
  InfoTab --> Modal
  ReviewsTab --> Modal
  PricesTab --> Modal
  Detail[PropertyDetailsPage photo preview / View all photos] --> PhotoMode[GalleryModal photosOnly]
  Modal -->|property response| Photos[Image/category grid]
  PhotoMode --> Photos
  Modal -->|Reviews tab| ReviewPanel[ReviewsPanel]
  ReviewPanel -->|GET filtered page + summary| Django[Django API]
  ReviewPanel -->|POST eligible booking review / PATCH / DELETE| Django
  Django -->|aggregate and review JSON| ReviewPanel
```

### Payments

```mermaid
sequenceDiagram
  participant Tenant as PaymentDashboardPage
  participant Django
  participant Xendit
  Tenant->>Django: POST booking/{id}/cash or /xendit
  alt Cash
    Django-->>Tenant: pending payment response
    Tenant->>Tenant: show in-person payment instruction
    Django-->>Django: authorized owner/staff later confirms cash
  else Xendit
    Django->>Xendit: POST /sessions (PAYMENT_LINK)
    Xendit-->>Django: payment_session_id and payment_link_url
    Django-->>Tenant: checkout URL
    Tenant->>Xendit: browser navigates to hosted checkout
    Xendit->>Django: payment_session.completed webhook
    Django->>Xendit: GET Session and GET Payment
    Django-->>Django: verify callback token, amount, reference and SUCCEEDED status
  end
```

The frontend never verifies provider callbacks or marks a payment paid. Django owns callback-token verification, canonical Payment API reads, and payment/schedule/receipt transitions. Historical Maya payment records are shown as historical provider data; new online sessions use Xendit.

## 8. UI behavior, layout, and accessibility

The app uses semantic sections, headings, links, buttons, forms, labels, and some ARIA roles/labels. Navigation is a mix of React Router links and same-page anchor links. Header filters use React Router query state; many dashboard forms use native `FormData` extraction. The gallery sets `role="dialog"` and `aria-modal`, provides accessible labels on viewer controls, and supports Escape/arrow keys. The header's mobile menu is toggled by adding/removing an `open` class on `.main-nav`; this state is manipulated directly in the DOM rather than held in React.

Styling is class-based CSS rather than a component library or CSS-in-JS. The UI uses shared `container`, `btn`, `panel`, `field`, `notice`, `card`, and dashboard classes plus feature-specific selectors. Responsive rules are implemented in the imported CSS files and `app.css`. Leaflet OpenStreetMap tiles are loaded from the public tile URL. No map geocoding/routing SDK is present; the detail page's directions link opens OpenStreetMap with the saved coordinates.

## 9. Dependencies

| Dependency | Use |
|---|---|
| `react`, `react-dom` | React component model, hooks, and mounting. |
| `react-router-dom` | Browser history routing, links, route parameters, navigation, and query parameters. |
| `leaflet`, `react-leaflet` | Interactive map rendering, markers, popups, tile layer, and map click events. |
| `vite`, `@vitejs/plugin-react` | Development server, JSX transformation, API proxy, and production bundling. |

There is no direct frontend Xendit SDK dependency; the frontend asks Django to create a Xendit Payment Session and then redirects to the server-returned hosted URL. There is no client-side database package.

## 10. Verified issues, limitations, and risks

### Confirmed from current source

1. **Property detail hook-order crash (fixed in this work).** Previously `PropertyDetailsPage` returned loading/error UI before calling its later `useMemo` and `useEffect`. The first loading render skipped those hooks; after data loaded React encountered a different hook count and could blank the route, matching the supplied screenshot. Those hooks and their derived values now run unconditionally before early returns, and `property` is optional while loading. A Vite production build succeeds after this change.
2. **Admin Users crashes at render.** `src/components/dashboard/Users.jsx` calls `useState` twice but imports only `Notice`; `useState` is therefore undefined when the admin Users tab is mounted. Import `useState` from React to correct it. This was not changed as part of the property-page correction.
3. **Property images fallback URLs are build-time unresolved.** `npm run build` completed, but Vite warned that several `../images/*.jpg` references in CSS could not be resolved and will remain runtime URLs. Confirm the files exist at the paths served by the app; otherwise hero/category/auth backgrounds will be missing. These warnings do not cause the property detail React render crash.
4. **Reviews helpful request has no local error handling.** Button promise chains only handle success, so request failure can become an unhandled rejection and user sees no error message. Add a catch that updates `notice`.

### Frontend limitations or backend-dependent behavior (not proof of backend defects)

- UI role checks are not authorization. Sensitive reads and mutations must be validated by Django permission classes/views, including the property-scoped staff payment permissions.
- The UI renders verified review labels based on returned review items. It must rely on backend eligibility and data integrity; a label in React is not verification.
- Gallery favorite state exists only in local storage and is not an account-synchronized favorite feature.
- Comparison selections, monthly budget, and tenant estimates exist only in this browser's `localStorage`. There is no account-synchronized comparison list, backend comparison endpoint, or server-side budget record.
- The backend has no structured deposit, advance, electricity, water, internet, or other-charge fields and no room-specific facilities field. `ComparisonPage` therefore shows "Not specified" for those rows; adding real values requires model, form, serializer/endpoint, and migration work.
- `ComparisonPage` makes one `/api/properties/{id}/` request per selected property (rooms from the same property reuse it). A non-404 network failure leaves the selection stored but omits the row until the page is refreshed.
- The “AI-style” review summary is a server response; no AI client, model, or generation logic is in the frontend.
- The review helpful buttons offer yes/no feedback, but there is no visible per-user feedback state or frontend duplicate-vote handling.
- The listing search header uses a native GET form submission; type/price/sort filters update query parameters dynamically. `PropertiesPage` reloads from those parameters.
- The `RentalPricingEditor` UI allows a rate of `0.01` minimum but doesn't locally check duplicated room/period combinations; verify backend constraints.
- The source includes an `onChangeImage` prop on `GalleryModal`, but current caller does not supply it and the modal does not use it. Image management instead appears in dashboard components.
- `frontend/package.json` does not define automated test, lint, or type-check scripts. A successful bundle is not proof that runtime data shapes, role paths, or API contracts work.

## 11. Build verification and developer workflow

From `frontend/`:

```powershell
npm install
npm run dev
npm run build
npm run preview
```

`npm run dev` expects Django at `127.0.0.1:8000` for proxied endpoints. The current build succeeds with the unresolved image URL warnings listed above. The seeker dashboard, avatar menu, and post-checkout review flow were also checked in a headless Chrome session against the running Django API. Backend tests run against PostgreSQL and require the configured role to have `CREATEDB` (Django creates `test_<DB_NAME>`); with that privilege the full `manage.py test core` suite passes.

## 12. Change-impact guide

| Change requested | Frontend files likely involved | Backend contract to check |
|---|---|---|
| Property detail fields/booking form | `PropertyDetailsPage.jsx`, `PropertyCard.jsx`, `GalleryModal.jsx`, `app.css` | Property serializer, booking serializer/view, validation and permission rules. |
| Gallery categories/upload/delete | `GalleryModal.jsx`, `PropertyEditor.jsx`, `DashboardPage.jsx`, `app.css` | Image model/serializer, media URL behavior, image endpoint verbs and ownership/staff access. |
| Review eligibility/filter/summary | `GalleryModal.jsx`, `app.css` | Review and booking models, review endpoints, pagination/filter vocabulary, privacy and permissions. |
| Seeker dashboard tabs/profile/avatar | `pages/dashboard/SeekerDashboardPage.jsx`, `Header.jsx`, `utils/stays.js`, `utils/app.js`, `app.css` | `/api/seeker/`, `/api/auth/profile/`, `/api/auth/password/`, `User.phone`/`User.avatar`, role gating. |
| Post-checkout stay reviews | `BookingReviewModal.jsx`, `pages/dashboard/SeekerDashboardPage.jsx` | `/api/reviews/` create and `/api/reviews/{id}/` update, booking ownership/status/checkout validation, one review per booking, 1–5 category fields. |
| Rental rates and estimates | `RentalPricingEditor.jsx`, `PropertyDetailsPage.jsx`, `PropertyEditor.jsx` | Pricing uniqueness/constraints and booking price calculation. |
| Room comparison and tenant budget | `utils/comparison.js`, `utils/budget.js`, `hooks/useComparison.js`, `components/comparison/*`, `pages/ComparisonPage.*`, `GalleryModal.jsx`, `PropertyDetailsPage.jsx`, `PropertiesPage.jsx`, `pages/dashboard/SeekerDashboardPage.jsx`, `App.jsx` | `/api/properties/{id}/` detail payload (`room_list`, `rental_pricing`, computed statuses); no new endpoint, model, or migration. |
| Payments/receipts | `PaymentDashboardPage.jsx`, `PaymentManagement.jsx`, dashboard tab in `DashboardPage.jsx`, `Header.jsx`, `app.css` | Payment state transitions, Xendit webhook validation, scoped owner/staff permission, receipt download. |
| Authentication/navigation | `App.jsx`, `AuthPage.jsx`, `Header.jsx`, `services/api.js` | Session/cookie/CSRF behavior, auth response schema, role names, route permissions. |
| Map/pin | `LocationMap.jsx`, `LocationPicker.jsx`, `PropertyEditor.jsx`, `PropertyDetailsPage.jsx` | Latitude/longitude fields and validation. |
| Global styling/layout | `main.jsx`, `src/app.css`, co-located component/page CSS | No database contract; inspect asset serving and Vite/Django static configuration. |

## 13. Current property detail render correction

The key invariant is that a component must call the same hooks, in the same order, on every render. The detail page now obtains an optional property before the loading/error guards, and executes `useMemo` and `useEffect` regardless of whether the API result has arrived. The gallery calculation safely uses empty arrays until the response exists. Only after all hooks have run does the page return loading, error, or empty-data UI. This removes the hook-count mismatch behind the screenshot while keeping the existing request and detail rendering behavior.

The corresponding implementation pattern is:

```jsx
const property = data?.property;
const galleryImages = useMemo(() => [
  ...(property?.images || []).filter((image) => !image.room_id),
  ...(property?.room_list || []).flatMap((room) =>
    (room.images || []).map((image) => ({ ...image, room_label: room.label })),
  ),
], [property]);

useEffect(() => {
  if (availablePrices.length &&
      !availablePrices.some((price) => price.period === rentalPeriod)) {
    setRentalPeriod(availablePrices[0].period);
  }
}, [activeRoom, property?.rental_pricing, rentalPeriod]);

if (loading) return <main className="page-loading">Loading property…</main>;
```

The detail request itself is `useLoad(() => api(`/api/properties/${propertyId}/`), [propertyId])`. The booking/inquiry submission uses this pattern:

```jsx
const form = Object.fromEntries(new FormData(formElement).entries());
const result = await api(`/api/properties/${property.id}/${endpoint}/`, {
  method: "POST",
  body: form,
});
```

The payment dashboard likewise sends no client-calculated amount:

```js
const result = await api(`/api/payments/bookings/${booking.id}/${method}/`, {
  method: "POST",
  body: {},
});
if (method === "xendit") location.assign(result.checkout_url);
```

These excerpts are shortened from the current source and show the data boundary, not replacement implementation code.
