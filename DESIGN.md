Staybnb Real Estate --- Design System and UI Guidelines
This document is the design reference for the React application. It
preserves the existing layout, component architecture, typography,
responsive behavior, and functionality while updating the visual palette
to Warm Earthy + Terracotta.

The palette is intended to make the interface feel welcoming,
comfortable, modern, and student-friendly without losing Staybnb's
established dark-brown real-estate identity.
Gradient status: Use solid-color backgrounds and solid palette
tints over existing image assets. Gradients remain prohibited.

1. Design overview
Project: Staybnb Real Estate

Purpose: Help people find accommodation, compare property and room
details, see locations on a map, request a booking, and let property
teams manage listings, rooms, requests, and payment records.

Target users: Seekers, owners, administrators, and assigned staff.
The public browsing and property detail experience is also available
before sign-in.

Design direction: A clean, editorial real-estate style using warm
cream page backgrounds, sand-beige section surfaces, warm-ivory cards,
terracotta actions, and dark-brown typography. Large serif headings
contrast with sans-serif body text. Image-led landing-page sections
retain their dark-brown treatment, while search, property details,
forms, and dashboards use layered warm neutral surfaces.

Visual principle: Avoid an entirely white interface. Use warm cream
as the main canvas, sand beige to distinguish larger sections, warm
ivory for content cards, and terracotta selectively for actions and
emphasis. Do not color every component; maintain clear hierarchy and
readable contrast.
2. Color palette
The canonical color values should be declared in frontend/src/app.css
under :root. Components should use these variables and their existing
aliases rather than introduce unrelated hard-coded brand shades.
2.1 Brand and surface colors
  Role                    CSS variable / value              Intended use
  Primary / dark brown    --color-primary: #3B2415        Main text, navigation
text, dark buttons,
footer, dashboard
sidebar, dark
landing-page panels.

  Deep brown              --color-primary-dark: #2B1A0F   Hover state for dark
buttons and deep
overlay shade.

  Secondary / medium      --color-secondary: #8B6238      Supporting brand color,
brown                                                     secondary actions, and
image fallback
backgrounds.

  Accent / terracotta     --color-accent: #B96F45         Primary calls to
action, selected
states, key links,
price emphasis, and
interactive accents.

  Accent hover / deep     --color-accent-dark: #A65F3B    Hover and pressed state
terracotta                                                for terracotta actions.

  Accent soft             --color-accent-soft: #D9A17E    Soft terracotta tint
for subtle highlights
and decorative accents.

  Beige / sand            --color-beige: #EDE2D3          Filter panels,
secondary sections,
chips, markers, and
secondary surfaces.

  Beige strong            --color-beige-strong: #E2D1BD   Hover state for beige
buttons and selected
warm-neutral controls.

  Main background / warm  --color-bg: #F4EEE5             Main page background
cream                                                     and large page canvas.

  Secondary background    --color-bg-soft: #EFE5D9        Alternate section
backgrounds and
dashboard canvas.

  Card background / warm  --color-card: #FFF9F1           Property cards, forms,
ivory                                                     modal surfaces, and
content panels.

  Soft surface            --color-soft: #EDE2D3           Disabled/read-only
controls and secondary
surfaces.

  Main text               --color-text: #3B2415           Body copy and headings.

  Muted text              --color-text-muted: #786B60     Supporting information,
labels, metadata.

  Soft text               --color-text-soft: #5A4A3D      Secondary text in
authentication choices
and supporting UI.
Border                  --color-border: #DDCDBB         Card, input, divider,
table, and control
outlines.
2.2 Semantic status colors
Status colors are functional indicators, not additional brand colors.
Keep them distinct from the terracotta brand accent.
  Role                    Value                   Intended use
  Success                 #4F7A52               Paid/positive
indicators and success
notices.

  Success background /    #EDF3EC / #CFDCCB   Success notice surfaces
border                                          and outlines.

  Warning                 #8A5F22               Pending payment state
and warning accents.

  Warning background /    #FBF3E4 / #ECDCC0   Pending/warning
border                                          surfaces and outlines.

  Danger                  #A6493D               Errors, destructive
actions, and failed
payment state.
Danger background /     #F9EDEA / #E8CFC9   Error surfaces and
border                                          outlines.
2.3 Existing aliases
Keep legacy aliases aligned with the canonical palette:
- --brand → --color-primary
- --brand-dark → --color-primary-dark
- --night → --color-primary
- --ink → --color-text
- --muted → --color-text-muted
- --cream → --color-bg
- --paper and --white → --color-card (warm ivory, not pure
  white)
- --sand → --color-beige
- --tan → --color-accent
- --line → --color-border
- --soft → --color-soft
If the palette is revised, update aliases and all dependent styles
together. Do not leave aliases pointing to the old white-based palette.
2.4 Color application rules
Use the palette in layers:
1. Main page canvas: warm cream #F4EEE5.
2. Large secondary sections and filter areas: sand beige #EDE2D3.
3. Cards, forms, and content panels: warm ivory #FFF9F1.
4. Primary actions and selected emphasis: terracotta #B96F45.
5. Main typography and dark surfaces: dark brown #3B2415.
6. Supporting text: muted brown-gray #786B60.
7. Borders and dividers: warm beige #DDCDBB.
Do not use terracotta as a large page background or for every button,
label, and icon. Reserve it for elements that need attention. Keep the
existing dark-brown brand identity visible.

Pure white (#FFFFFF) should not be the default page or card
background. It may be used sparingly where a component requires a
neutral high-contrast detail, such as text over a dark image or a small
icon.
2.5 Opacity colors and map colors
Transparent colors should be derived from the canonical palette.
Existing opacity treatments may be retained when they serve overlays,
focus rings, and shadows, but update any white-based surface overlays
that make the interface look stark.

Map markers should continue to use brand-compatible brown and beige
tones. Do not recolor Leaflet/OpenStreetMap map tiles, roads, labels, or
geographic layers as part of the website palette update. Keep map
controls legible and visually compatible with the warm interface.

Hover and active states: - Dark buttons move from primary to
--color-primary-dark. - Terracotta buttons move from --color-accent
to --color-accent-dark. - Beige buttons move from --color-beige to
--color-beige-strong. - Outlined/ghost controls receive a pale
terracotta or beige tint. - Property cards gain a warm accent border and
a slightly stronger brown-tinted shadow. - Navigation and tabs use beige
or terracotta active fills/underlines, depending on contrast and
hierarchy. - Focus uses a visible accent outline or accent-tinted ring.
3. Typography
The font stacks remain set in frontend/src/app.css:
- Headings / display:
  "Instrument Serif", Georgia, "Times New Roman", serif via
  --serif.
- Body / UI: "DM Sans", "Helvetica Neue", Arial, sans-serif via
  --sans.
- The repository CSS does not declare @font-face or load a web-font
  stylesheet. Instrument Serif and DM Sans are preferred names with
  system fallbacks; the actual rendered face depends on font
  availability in the user's environment.
Type scale and hierarchy
  Element                             Current default
  h1                                clamp(2.8rem, 7vw, 5.4rem),
serif, weight 400, line-height
1.05.

  h2                                clamp(2rem, 4vw, 3.2rem), serif,
weight 400, line-height 1.05.

  h3                                1.3rem, serif, weight 400,
line-height 1.05.

  Body                                1rem / 1.6, sans-serif, weight
400.

  Eyebrow                             0.78rem, weight 500, slight
letter spacing.
Buttons                             0.92rem, weight 500; small
buttons 0.82rem.
Page styles may override defaults where needed. The landing hero uses
oversized h1; property titles use a responsive scale; dashboards use
.h-lg, .h-md, and .h-sm; listing titles and dense form labels use
sans-serif weights for scanning. Default text is dark brown and
supporting text is muted brown. On dark sections, text switches to warm
beige or a translucent beige.
4. Layout and spacing
- Default content width: --max: 1240px; .container is
  min(1240px, 100% - 3rem) and centered.
- Page-specific widths: property results use up to 1600px;
  property detail up to 1320px; seeker payments up to 1100px; gallery
  modal up to 1500px / 96vw; auth card up to 420px.
- Section spacing: global section padding is 6rem 0; page and
  section CSS narrows this for compact/detail areas.
- Common gaps: 0.5--1.5rem for controls/cards; larger landing-page
  grids use 2--4rem.
- Default panel padding: commonly 1.2--1.5rem. Main dashboard
  content has 2.5rem desktop padding and 1.5rem at the tablet layout.
- Grid patterns: flexible card grids use auto-fill/`auto-fit`
  and minimum card widths; property search has a results/map split;
  detail pages have a main column and booking sidebar; dashboard uses
  a fixed side column and flexible content; home sections use two- or
  three-column grids.
- Radius: shared --radius: 18px; controls often use 8--14px;
  pills use 999px; some image tiles remain nearly square-cornered at
  4px.
- Shadows: --shadow-soft: 0 6px 20px rgba(59, 36, 21, 0.07) and
  --shadow: 0 8px 28px rgba(59, 36, 21, 0.12). Prefer subtle
  brown-tinted shadows rather than gray or black-heavy shadows.
5. Component design
Navbar and navigation
Header.jsx and Header.css implement a sticky header with the inline
brand mark, public navigation, account actions, and contextual links. On
/properties, the header changes to a search field; search submits q,
while type, max-price, and sort controls update the URL query
parameters. At mobile widths the public nav becomes a menu toggle; the
browse search moves onto a second row.

Visual rules: Use warm cream for the header surface, dark-brown text
and logo, warm beige borders, and terracotta for the most important
action. Avoid a stark white header when the surrounding page uses cream.

When a user is signed in, the standalone Dashboard/Payments and Log out
buttons are replaced by a circular avatar trigger: the profile photo when
one exists, otherwise the user's initials on a dark-brown disc. The
trigger pairs the avatar with a small chevron and gains a warm beige
surface plus a terracotta focus ring on hover or while open. Signed-out
visitors continue to see Log in and Sign up.

The avatar opens a right-aligned rounded card (.profile-dropdown) with a
warm-ivory surface, warm border, brown-tinted shadow, and z-index above
page content. It closes on outside pointer-down, Escape, or a route
change. The card begins with a compact avatar/name/email summary, then
shows navigation for the authenticated role. Seekers see their existing
Overview, Personal info, Account security, Favorites, Recently viewed,
Bookings, Rental payments, and Notifications tabs, plus Help and support.
Admins see only the Admin dashboard tabs: Overview, Users & accounts,
Accommodations, Location atlas, and System. Booking requests and payments are
handled through the owner/staff dashboards. Owners and Staff see only their
existing dashboard tabs: Overview, Accommodations, Requests, and Payments.
Personal info and Account security are seeker-only;
the property-listing link is omitted because owner listing management is
already available through Accommodations and Staff cannot create listings.
Sign out is a separate red-tinted row for every role. Dashboard links open
the corresponding existing tab; at narrow widths the card shrinks to the
viewport but stays right-aligned.
Footer
SiteFooter.jsx and SiteFooter.css render a dark-brown footer with
beige copy, a three-column link area, large Staybnb brand mark, and
bottom legal text. Retain the solid deep-brown surface and ensure
warm-beige text has sufficient contrast.
Buttons
app.css provides shared .btn, .btn-dark, .btn-sand, .btn-line,
.btn-ghost, .btn-danger, and .btn-sm.
- .btn-dark: dark-brown background with warm-ivory text.
- .btn-sand: sand-beige background with dark-brown text.
- Primary CTA: terracotta background with warm-ivory text.
- .btn-line and .btn-ghost: transparent or warm-ivory surface with
  warm border/text.
- .btn-danger: reserved for destructive actions.
Buttons remain pill-shaped by default, use medium-weight sans text, and
lift slightly on hover. Disabled controls reduce opacity. All button
backgrounds must remain solid; do not introduce gradients.
Inputs, search, and dropdowns
Inputs/selects/textareas inherit the body font. .field controls fill
their available width, use warm-ivory surfaces, 12px rounding, and a
thin warm border; focus adds a terracotta accent border/ring. Search
filters may use pill-shaped controls and native <select> elements. The
only custom menu system is the header account dropdown described above;
do not introduce additional custom menus without following the same warm
surface, border, shadow, and dismiss-on-outside-click/Escape behavior.
Property cards and dashboard cards
PropertyCard is an image-forward link with a featured chip, title,
price, and location. Browse results use a bordered horizontal card with
three sections: image, information, and pricing.
- Place listing cards on warm-ivory surfaces.
- Use warm beige borders and subtle brown-tinted shadows.
- Keep property photographs visually dominant.
- Use dark brown for titles, muted brown for metadata, and terracotta
  selectively for price or important actions.
- Browse result information follows a fixed order: property type, name,
  rating and review count, location, room type, then amenities or
  advantages. Rating sits directly under the name; do not move it to
  the bottom or mix the sequence.
- Browse result pricing is separated from the information by a warm
  divider, with the monthly rent emphasized in terracotta and room
  availability beneath it.
- Dashboard .panel, .manage-card, and .tile styles use
  warm-ivory panels against a warm-cream or sand-beige canvas.
- Occupancy states continue to use semantic status colors.
- Owner accommodation cards (.acc-card) are vertical warm-ivory cards in
  an auto-fill grid with a 300px minimum. Every card uses a fixed 16:10
  .acc-card-media frame; the cover image fills it with
  object-fit: cover and object-position: center, and a missing cover
  renders the same-size placeholder instead of collapsing the card.
  Title and location text are clamped to two lines with reserved
  min-heights, and the body flexes so statistics and actions align
  across a row and cards keep equal height. Status badges sit over the
  media at the top-left.
- Owner card actions are limited to View, Edit, Manage
  rooms/units/listing, and Delete. Property photos live in the
  management modal's Photos tab and location lives in the Edit form, so
  the former Photos and Update location card buttons are intentionally
  absent. Keep the four actions wrapped, left-aligned, and small
  (.btn-sm sizing) rather than stretching them across the card.
Seeker dashboard
The seeker's personal area lives at /my-staybnb and uses a two-column
shell: a dark-brown sticky sidebar and a spacious warm-cream main column.
The sidebar carries the Staybnb logo and a muted "← Back to site" link,
then a vertical nav of Overview/My Staybnb, Personal info, Account
security, Favorites, Recently viewed, Bookings, Rental payments, and
Notifications. Each nav row pairs a thin line icon with its label and uses
a warm-beige pill
with dark-brown text for the active item. Favorites and Notifications may
show small terracotta count badges. The sidebar footer shows a compact
identity block (avatar, name, email) and a Log out button.
- The active tab is driven by the ?tab= query string (overview, profile,
  security, favorites, recent, bookings, payments, notifications); an
  unknown value falls back to overview. Nav links are real links so the
  view is shareable and survives reload.
- Overview greets the seeker with "Hi there, {first name}!" and the
  subtitle "Let's help you find a stay you'll love," beside a large
  avatar and an Edit my info link. Below it, recently viewed properties
  appear in a horizontal rail of warm-ivory mini cards, then a favorites
  preview grid with See all favorites.
- Personal info and Account security use warm-ivory form panels on the
  cream canvas: profile photo preview/upload, full name, email, phone,
  and Save changes; current/new/confirm password plus a beige security
  status aside listing account protections.
- Favorites, Recently viewed, and Bookings use the same warm-ivory card
  surfaces. Favorites show a full auto-fill grid with a heart Remove
  action and View property. Recently viewed shows a card grid with Clear
  history. Bookings is a horizontally scrollable table (property and
  location, space, monthly rate, move-in, status badge, actions).
- Bookings reviews are available only after a stay has fully ended: an
  approved or completed booking whose rental_end is before today.
  Pending, declined, cancelled, terminated, and ongoing stays never show a
  review action. An eligible unrated stay shows a terracotta "★ Rate
  stay" pill beside View property; a rated stay replaces it with a beige
  badge of terracotta stars, the numeric score, and a subtle Edit link.
- Rate stay and Edit open a centered review modal over the table rather
  than navigating away. The warm-ivory card uses a serif title, the
  property/space/stay dates in the header, a large five-star Overall
  Experience control, five category rows (Cleanliness & Maintenance,
  Accuracy of Listing, Landlord / Caretaker Communication, Location &
  Safety, Value for Money), optional quick-tag pills, and an optional
  comment textarea. Stars are terracotta when filled and warm beige when
  empty. Submitting saves through the review API and updates the row in
  place; Cancel, the × button, Escape, and a backdrop click close it.
  Below 560px the modal narrows, category rows stack, and actions become
  full-width.
- Notifications are warm-ivory rows with a terracotta unread dot and a
  tinted unread background; each row offers View property and Mark read,
  with Mark all as read in the header.
- Empty states use a dashed warm border, a beige icon disc, a short
  explanation, and an Explore properties link.
- Below 1000px the sidebar becomes a stacked header and the nav turns
  into a horizontally scrollable row of pills; below 720px the preview
  grid and security layout collapse to one column and the bookings table
  scrolls inside its own wrapper. Keep min-width: 0 on the shell, sidebar,
  nav, and main column so long content never forces page-wide horizontal
  scrolling.
Modals and gallery
The property page includes a property-details modal style
(.property-modal selectors remain in PropertyDetailsPage.css), but
the current JSX no longer renders those selectors. The active modal is
GalleryModal: a near full-screen warm-ivory card with rounded corners,
close/share/favorite actions, horizontally arranged tabs/categories,
image grid, reviews, and an image viewer. Its backdrop is translucent
brown. Image captions use a solid translucent brown backing. It has two
modes: the full tabbed property-details view (Prices, Photos, Reviews,
Info, Map) and a photos-only view. View property on listing cards and
rental-rate rows open the full view; listing-card information elements
open the full view on their matching tab (Photos, Prices, Reviews, or
Info). Photo previews and View all photos
open the photos-only view, which keeps the header, categories, grid,
and image viewer but omits the property-details tabs.

The modal header and tab bar use compact vertical padding. On the full
view the header can show a beige monthly-rate pill and a terracotta
Request booking action beside Share, Favorite, and Close; the rate pill
is hidden at mobile widths, where the actions wrap below the title. The
Map tab removes the body's padding and scrolling and makes the modal
body a flex column: the map section and Leaflet container fill the
remaining width and height edge-to-edge to the modal's left, right, and
bottom borders with no max-width, margin, or rounded inner frame. The
map centers on the property, calls invalidateSize when it mounts or its
container resizes, and places the zoom control at the bottom-right.

The Map tab marks the property with a custom Leaflet div icon: a
dark-brown price pill above a terracotta pin. A floating warm-ivory
summary card is anchored above the marker (or below it when there is not
enough room), clamped inside the map width. It uses a 96px cover
thumbnail with object-fit: cover and a solid placeholder when no image
exists, then shows the property type and city, name, semantic
availability pill, monthly rate, and a terracotta Request booking
button. A subtle × hides the card; clicking the marker restores it. The
card stays in the warm palette, uses brown-tinted shadows, and never
recolors Leaflet tiles or controls.

Owner room management reuses the shared dashboard dialog (.dash-modal)
instead of expanding a section inside the page. The dialog card
(.acc-manager-card) caps at calc(100vh - 4rem) and the manager column
uses flex with min-height: 0, so the header and tab strip stay fixed
while .acc-manager-scroll scrolls its own body (overflow-y: auto,
overscroll-behavior: contain). Opening it must not scroll or jump the
underlying page: lock body scrolling, close on Escape, backdrop click,
and the header close button, and restore focus/scroll on close. The
header shows the property name, address, type, room count, and monthly
rent; tabs remain Rooms, Photos, Rental pricing, Amenities & rules, and
Staff access, with tabs scrolling horizontally rather than overflowing
at narrow widths. On small screens the card shrinks to
calc(100vh - 2rem) and keeps the same fixed-header/scroll-body
behavior.
Tables
The admin overview uses a real HTML table (.table) for recent
accounts. It has collapsed borders, muted small headers, and row
dividers. The system panel uses the .table-card class, though its
current contents are a summary rather than a data table. Use warm-ivory
table surfaces, warm borders, muted-brown headers, and dark-brown text.
On narrow layouts, use the existing horizontal scroll wrapper when a
table needs to retain its columns.
6. Page design guidelines
The routes are defined in frontend/src/App.jsx. "About", "Map", and
"Contact" are sections/anchors on the home page, not separate routes.
Home / landing page
HomePage.jsx builds a large hero, About/metrics section, featured
properties, category tiles, showcase, map/insights, values, CTA, and
footer.
- The hero and CTA remain image-led with a solid dark-brown tint over
  existing images.
- About/metrics and value cards use warm cream, sand beige, and warm
  ivory surfaces rather than default white.
- Featured listings use warm-ivory property cards.
- Category tiles may use alternating warm-neutral surfaces and
  photography.
- The About section and category cards use 2-column or auto-fit grids.
- At 900px grids collapse; values become one column at 560px; CTA
  adjusts below 700px.
- Image fallbacks and decorative panels use solid palette colors.
Properties
PropertiesPage.jsx shows the query-driven search results beside a
sticky property map on desktop. Each result is a three-section card:
image on the left, information in the middle, and pricing/availability
on the right. The information order is type, name, rating and review
count, location, room type, and amenities/advantages. The pricing
section shows the monthly rent, available room count, and a View
property button. Missing ratings, rooms, or amenities use plain text
empty states rather than invented values.

Every card control opens the shared GalleryModal on the matching tab:
the image and View property open Photos; type, name, location, room
type, and amenities open Info; rating opens Reviews; rent opens Prices.
The modal is fetched from the full detail payload and still allows
switching among all five tabs. At 1200px the map moves above the
results; at 760px result cards stack into one column, keeping the image
visible and pricing in a price/availability row above a full-width View
property button. The filter/search controls live in the header. No
separate page-level filter sidebar is rendered.

Visual rules for this page: - Use warm cream for the page canvas. -
Use a sand-beige surface for the filter/search area where applicable. -
Keep result cards warm ivory, with warm borders and subtle shadows. -
Keep the map itself in its original map-tile colors; style only its
surrounding frame, border, radius, and controls. - Use terracotta for
primary search actions and selected controls. - Ensure the property
image, title, monthly price, location, and availability remain easy to
scan.
Property details / seeker experience
PropertyDetailsPage.jsx organizes location, photos, rates, facilities,
rules, rooms, owner contact, booking request, and inquiry form into
bordered panels. A two-column layout keeps the booking/inquiry panel
beside the content on wide screens; it collapses for smaller viewports.
The full GalleryModal opens from View property on listing cards and
from rental-rate rows on the detail page. Photo previews and View all
photos open the same modal in photos-only mode. A seeker sees the
booking form; signed-out users see login/register links.

Use warm-ivory panels on a warm-cream canvas, with sand-beige section
distinctions. Rates and payment status use the warm palette with
distinct success/warning/danger states. Use terracotta for primary
booking or inquiry actions, not for status messages.
About, Map, Contact
These are not standalone pages. About and metrics use the home page's
image/text split and stat grid. The Map section is a Leaflet map with
accompanying insights copy. Contact is the home CTA and email link; a
property-specific inquiry form exists on each property detail page.

Keep map tiles unchanged. Use warm-neutral surfaces for surrounding
content and terracotta for relevant links or calls to action.
Login and registration
AuthPage is shared by /login and /register. Desktop layout places
an image panel with a solid brown tint beside a centered form. The form
panel uses warm-ivory space, compact labels, warm-beige borders, and a
full-width dark-brown or terracotta button. The role choices are seeker
or owner at signup. At 860px and below, the side panel is hidden and the
form becomes the single-column view.
Seeker pages
There is no separate seeker dashboard route. Seekers use public browsing,
property detail pages, and the Rental payments tab at /my-staybnb?tab=payments
(also available at /payments). Move-in payment cards use
warm-ivory surfaces with rounded borders and colored left rails: green
for paid, ochre for pending/unpaid, red for overdue. Payment history is
presented as compact rows. Payment cards stack their actions below
760px.
Owner dashboard
Owners use a dedicated /dashboard page within the shared dashboard shell.
Overview tiles summarize
accommodations, available rooms, booking requests, and inquiries. The
accommodation area contains property editors, room management, pricing
controls, image controls, staff assignment where permitted,
booking/inquiry requests, and payment management.

Use a warm-cream or soft-beige dashboard canvas, warm-ivory content
panels, and a persistent dark-brown sidebar on desktop. The sidebar
matches the seeker dashboard's warm-beige active navigation pill and
dark-brown active text. Terracotta highlights the main action; semantic
status colors remain reserved for statuses.

Owner accommodation cards follow the fixed 16:10 media and equal-height
rules above, with only View, Edit, Manage rooms/units/listing, and
Delete actions. Manage opens the room manager in a scrollable dialog
rather than inline. The Add Room form omits a manual Availability
selector: new rooms start available, and the form asks for name/number,
room type/setup, optional description, maximum occupants, monthly price
(optional, with the property rent as fallback), plus Apartment
bedrooms/bathrooms. The price label and helper text state whether the rate
is per room, per bed/occupant (dormitories), or per unit (apartments).
Boarding House rooms default to one occupant and Dormitory rooms to
four; the owner may raise capacity up to 30. The form uses a two-column
grid that collapses to one column and must not introduce horizontal
overflow inside the dialog. Rental pricing defaults to Monthly, one
minimum period, and First due before move-in, and its copy states
whether a rate applies to the whole property or one room, that
whole-property rates cover entire-house bookings and the public
listing, that room bookings use the room rate or room monthly price,
that Dormitory totals multiply by occupants, and that Boarding
House/Apartment totals apply once per booking.

Property location editing keeps City read-only at Minglanilla and shows
an inline role="alert" error when the city or a map pin fails the
service-area check; the save request is blocked until it passes. The
frontend envelope mirrors the backend's conservative
SERVICE_AREA_BOUNDS, which is not an exact municipal-boundary polygon.
Staff dashboard
Staff use a dedicated page in the shared dashboard layout and see assigned properties and the
controls enabled for their property permissions. The JSX may hide
actions when permission flags are false; there is no separate staff
color theme. At tablet widths, sidebar navigation becomes a horizontally
scrollable row.
Admin dashboard
Admins use a dedicated page in the shared dashboard layout and palette.
Admin-only views include
user/account management and system information. Overview includes role
counts, recent accounts, accommodation counts, and recent requests.
Tables and form cards use warm-ivory surfaces, muted headers, warm
borders, and the same brown/terracotta palette.
The Location atlas marker summary uses a horizontal warm-ivory card up to
400px wide, with a 132px cover, property type and city, owner, active or
inactive status, starting monthly rate, circular close control, and a
full-width terracotta Preview action. Its Leaflet popup chrome is removed
to keep the card edges and spacing consistent with the map surface.
7. User role design
The role-admin, role-owner, and role-staff CSS hooks share the
same primary/brown highlight tokens. There are no separate role-specific
palettes. Dedicated role page components and styles define the available
dashboard views while the shared sidebar keeps navigation consistent.
  Role                                Current visual/navigation
differences
  Seeker                              Public browsing/detail UI; Payments
link in header; no dashboard route
or seeker-specific dashboard.
Booking/review controls appear when
signed in as seeker and eligible.

  Owner                               Dashboard link; owner portfolio,
rooms, prices, requests, staff
controls, and payment management
within permitted properties.

  Staff                               Dashboard link; assigned-property
label and scoped controls based on
granted property permissions. No
unique theme color.
Admin                               Dashboard link; admin overview,
user/accounts, system data, and
broader property controls. No
unique theme color.
These are presentation differences only. Backend permissions remain the
authority for data access and mutations.
8. Responsive design
The frontend is fluid and CSS-driven. body has a 320px minimum width.
Current media query widths across the files include 960, 900, 860,
800, 760, 700, 600, 560, and 480px; they are component-specific rather
than one centralized breakpoint scale.
- Desktop: full nav, multi-column home/detail/search/dashboard
  layouts; browse map can remain sticky; dashboard has a 264px sticky
  side rail.
- Tablet: page grids collapse around 900--960px; dashboard sidebar
  moves above content and its nav becomes a horizontal scrolling row;
  auth hides the image panel at 860px.
- Mobile: result cards stack; header search moves below the logo;
  detail tabs and gallery filters scroll horizontally; gallery modal
  fills the viewport with reduced outer padding; move-in payment and
  payment-history rows stack; dashboard forms and actions wrap; home value and CTA
  sections become single-column.
- Owner accommodations: the card grid drops to one column as space
  narrows, but each card keeps the 16:10 media frame and equal-height
  body. The room manager dialog uses the viewport minus outer padding,
  keeps its header/close control visible, scrolls only its body, and
  its tabs scroll horizontally. The Add Room grid collapses to one
  column, and no control may force horizontal page overflow at 320--390px.
- Property modal Map: the map stays full-bleed at every width, the
  header rate pill is hidden, header actions wrap below the title, tabs
  scroll horizontally, and the floating summary card clamps to
  min(340px, available width) so it never forces page overflow.
- Motion/accessibility: global :focus-visible outline is
  enabled. prefers-reduced-motion: reduce disables transitions and
  smooth scrolling in app.css.
The updated palette must remain legible at every breakpoint. Do not rely
on color alone to communicate availability, payment state, or errors.
9. CSS architecture
Shared and feature styles
frontend/src/main.jsx imports Leaflet's stylesheet and
frontend/src/app.css. Each relevant page or component imports its
companion CSS at the top of its JSX module.

app.css owns design tokens, resets, body and heading typography,
generic section/container rules, common buttons and controls, status
notices, generic image placeholders, map/panel primitives, and shared
chips. Most component/page styling remains in co-located stylesheets.
  CSS file                                            Scope
  src/app.css                                       Tokens, reset, typography, shared
layout primitives, buttons, forms,
alerts, generic panels/maps.

  src/pages/HomePage.css                            Hero, About, stats,
featured/category grids, showcase,
map/insights, values, CTA.

  src/pages/PropertiesPage.css                      Results list/map split, result
cards, responsive listing layout.

  src/pages/PropertyDetailsPage.css                 Detail panels/sidebar/gallery and
legacy property-modal styles.

  src/pages/PaymentDashboardPage.css                Move-in payment cards, payment
history, responsive payment layout.

 src/pages/dashboard/DashboardPage.css             Shared dashboard content styles,
page grids, forms,
accommodation/room cards.

 src/pages/dashboard/*DashboardPage.jsx/.css       Admin, owner, and staff dashboards.
 src/pages/dashboard/DashboardLayout.jsx/.css       Shared dashboard shell and sidebar.
 src/pages/dashboard/DashboardContent.jsx           Shared overview, accommodation,
requests, and payment tabs.

  src/components/dashboard/Accommodations.css      Owner property cards, fixed
media/placeholder, manager dialog and
scroll body, Add Room form, room rows.

  src/components/layout/Header.css                  Sticky header, navigation, search,
filter controls, mobile menu.

  src/components/layout/SiteFooter.css              Footer layout and brand area.

  src/components/auth/AuthPage.css                  Login and registration split layout
and form panel.

  src/components/common/Notice.css                  Success/error notice appearance.

  src/components/maps/LocationMap.css               Map presentation and Leaflet popup
text.

  src/components/maps/LocationPicker.css            Location picker frame/help text.

  src/components/property/PropertyCard.css          Featured property card text and
hover.

  src/components/property/PropertyEditor.css        Property form and photo manager.

  src/components/property/RentalPricingEditor.css   Rental rate list/form.

  src/components/property/GalleryModal.css          Gallery overlay/modal, tabs, image
grid/viewer, review summary/cards.

  src/components/dashboard/Overview.css             Dashboard summary tiles,
charts/occupancy, overview table.

  src/components/dashboard/Requests.css             Booking and inquiry row actions.

  src/components/dashboard/StaffAccess.css          Staff permission controls and
responsive rows.

  src/components/dashboard/Users.css                Admin account editor and user rows.
src/components/dashboard/System.css               System summary panels.
LogoMark.jsx is inline SVG and uses shared .mark styling;
PaymentManagement.jsx currently relies on shared dashboard/payment
selectors and has no companion stylesheet. Naming is mostly
component/page-oriented (.gallery-*, .detail-*, .dashboard-*,
.payment-*) with shared utility classes (.btn, .panel,
.container, .muted). Styles are imported from JSX; they are not CSS
modules and class names are global.
10. Gradient audit
The current frontend source was previously inspected and contained no
linear-gradient(), radial-gradient(), conic-gradient(),
repeating-gradient, or gradient-text declarations. The palette update
must preserve this gradient-free direction.

Keep the source gradient-free. Search the frontend source for
linear-gradient, radial-gradient, conic-gradient,
repeating-*-gradient, background-clip: text, and gradient text
effects when reviewing future visual changes.
11. Future design consistency rules
1. Use the canonical --color-* variables (or existing aliases) from
   src/app.css; avoid new hard-coded brand colors.
2. Keep backgrounds solid. Do not use linear-gradient(),
   radial-gradient(), repeating-linear-gradient(), gradient
   overlays, or gradient text on any existing or new screen. This rule
   applies to fallback imagery, decorative shapes, status fills,
   captions, and buttons as well as page backgrounds.
3. Use warm cream for page canvases, sand beige for section/filter
   surfaces, warm ivory for cards, terracotta for primary actions, and
   dark brown for typography and brand elements.
4. Do not make every component terracotta. Reserve the accent for
   important actions, selected states, and limited emphasis.
5. Avoid pure white as the default page or card background. Use warm
   ivory instead, while allowing small white details where needed for
   contrast.
6. Keep success, warning, and danger colors reserved for their semantic
   states; do not replace them with terracotta.
7. Build depth with warm borders and brown-tinted shadow tokens. Avoid
   heavy black or gray shadows.
8. Reuse shared .btn, .field, .container, .panel, .muted, and
   notice classes before introducing another primitive.
9. Keep typography on --serif for editorial headings and --sans for
   body, labels, and controls. Preserve readable contrast on dark-brown
   surfaces.
10. Follow the existing spacing rhythm (0.5--1.5rem control/card gaps,
    1.2--1.5rem panel padding, generous section spacing) and prefer
    --radius for larger surfaces.
11. Keep responsive behavior in the CSS file co-located with the
    component/page; reuse the existing approximate breakpoints rather
    than adding near-duplicate breakpoints without need.
12. Keep component/page styles in their co-located CSS files. Put only
    genuinely shared tokens/primitives in src/app.css.
13. Preserve visible focus states, reduced-motion behavior, labels,
    semantic HTML, and keyboard accessibility when styling controls.
14. Keep Leaflet/OpenStreetMap map tiles and geographic layers
    unchanged. Style only the map container, controls, markers, and
    surrounding interface when appropriate.
15. Before declaring a palette change complete, search every frontend
    CSS file for old white-based surface values and unrelated literal
    colors, then inspect all affected pages at desktop and narrow
    widths.
16. Verify contrast for text and controls after the palette update,
    especially terracotta buttons, muted text, and text on dark-brown
    sections.
12. Implementation checklist
Use this checklist when applying the revised design system:
- [ ] Update canonical color variables in frontend/src/app.css.
- [ ] Update legacy aliases so they resolve to the revised warm
  palette.
- [ ] Replace large pure-white page backgrounds with warm cream.
- [ ] Replace default white card surfaces with warm ivory.
- [ ] Use sand beige to distinguish filter panels and secondary
  sections.
- [ ] Apply terracotta consistently to primary actions and selected
  states.
- [ ] Preserve dark-brown branding, typography, and dark landing-page
  sections.
- [ ] Keep semantic success, warning, and danger colors separate.
- [ ] Keep map tiles unchanged and check map controls for contrast.
- [ ] Inspect home, properties, property details, login/register,
  payments, and all dashboards.
- [ ] Test desktop, tablet, and mobile layouts.
- [ ] Check keyboard focus, reduced motion, and text contrast.
- [ ] Confirm no gradients were introduced.
13. Source reference
The original design reference was based on inspection of:
- frontend/src/app.css --- canonical palette, aliases, typography,
  global dimensions, controls, panels, and generic image placeholders.
- frontend/src/main.jsx and frontend/src/App.jsx --- stylesheet
  entry points and routed pages.
- frontend/src/pages/*.jsx with their companion CSS --- home,
  property browse/detail, and payment pages.
- frontend/src/pages/dashboard/*DashboardPage.jsx and companion CSS ---
  dedicated admin, owner, and staff views.
- frontend/src/pages/dashboard/DashboardLayout.jsx and DashboardContent.jsx ---
  shared dashboard shell, sidebar, and common tabs.
- frontend/src/components/** and companion CSS --- header/footer,
  auth, maps, gallery, property management, and dashboard widgets.
Implementation note: This document describes the revised target
design system. Updating this file does not automatically change the
application's CSS. Apply the token and component changes in the listed
source files, then verify the rendered pages.
