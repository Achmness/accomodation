# Staybnb Real Estate — Design System and UI Guidelines

This is the design reference for the React application as it exists in the repository at the time of inspection. The palette, spacing, typography, layouts, and component notes below come from the current CSS and JSX. Items described under **Future UI rules** are standards for future work; they do not claim that every existing screen already follows them.

> **Gradient status:** The frontend source now uses solid-color backgrounds and solid palette tints over the existing image assets. The no-gradient rule below remains mandatory for future changes.

## 1. Design overview

**Project:** Staybnb Real Estate

**Purpose:** Help people find accommodation, compare property and room details, see locations on a map, request a booking, and let property teams manage listings, rooms, requests, and payment records.

**Target users:** Seekers, owners, administrators, and assigned staff. The public browsing and property detail experience is also available before sign-in.

**Current direction:** A clean, editorial real-estate style. Warm white and off-white surfaces are paired with dark brown typography and navigation, medium brown and muted gold accents, fine beige borders, rounded panels, and restrained shadows. Large serif headings contrast with sans-serif body text. The landing page has image-led, dark-brown sections; search, property details, forms, and dashboards use lighter surfaces.

## 2. Color palette

The canonical color values are declared in `frontend/src/app.css` under `:root`. Components should use these variables and their existing aliases rather than introduce new shades.

| Role | CSS variable / value | Current use |
|---|---|---|
| Primary / dark brown | `--color-primary: #3b2415` | Main text, dark buttons, footer, dashboard sidebar, dark landing-page panels. |
| Deep brown | `--color-primary-dark: #2b1a0f` | Hover and deep overlay shade. |
| Secondary / medium brown | `--color-secondary: #8b6238` | Supporting brand color and current image fallback backgrounds. |
| Accent / muted gold | `--color-accent: #c49a63` | Focus rings, borders on hover, selected states, decorative accents. |
| Accent soft | `--color-accent-soft: #dcc3a0` | Secondary warm accent. |
| Beige | `--color-beige: #ead9bc` | Active/secondary buttons, chips, markers, contrast text over brown. |
| Beige strong | `--color-beige-strong: #e0cbaa` | Beige button hover. |
| Main background | `--color-bg: #ffffff` | Page background and white surfaces. |
| Secondary background | `--color-bg-soft: #f8f4ed` | Soft page/dashboard canvas. |
| Card background | `--color-card: #ffffff` | Cards, forms, modal surfaces. |
| Soft surface | `--color-soft: #f2ece1` | Disabled/read-only controls and secondary surfaces. |
| Main text | `--color-text: #3b2415` | Body copy and headings. |
| Muted text | `--color-text-muted: #786b60` | Supporting information, labels, metadata. |
| Soft text | `--color-text-soft: #5a4a3d` | Secondary text in authentication choices. |
| Border | `--color-border: #e9dfd2` | Card, input, divider, table, and control outlines. |
| Success | `--color-success: #4f7a52` | Paid/positive indicators and success notices. |
| Success background / border | `#edf3ec` / `#cfe0d1` | Success notice surfaces and outlines. |
| Warning | `--color-warning: #8a5f22` | Pending payment state and warning accents. |
| Warning background / border | `#fbf3e4` / `#ecdcc0` | Pending/warning surfaces. |
| Danger | `--color-danger: #a6493d` | Errors, destructive actions, failed payment state. |
| Danger background / border | `#f9edea` / `#e8cfc9` | Error surfaces. |

### Existing aliases

These legacy names resolve to the canonical palette and remain in use in CSS: `--brand` → primary, `--brand-dark` → primary dark, `--night` → primary, `--ink` → main text, `--muted` → muted text, `--cream` → soft background, `--paper` and `--white` → card white, `--sand` → beige, `--tan` → accent, `--line` → border, and `--soft` → soft surface. Keep these aliases aligned with their targets if the palette is ever revised.

### Opacity colors and inline map colors

Current styles use transparent versions of the same palette. Exact alpha variants found in CSS include beige `rgba(234, 217, 188, 0.06)`, `.08`, `.14`, `.4`, `.72`, `.75`, `.95`; gold `rgba(196, 154, 99, 0.07)`, `.08`, `.12`, `.15`, `.16`, `.24`; deep brown `rgba(43, 26, 15, 0.28)`, `.3`, `.62`, `.68`, `.72`, `.8`, `.9`, `.96`; primary brown `rgba(59, 36, 21, 0.05)`, `.06`, `.07`, `.12`, `.55`; white `rgba(255, 255, 255, .12)` and `.25`; and black `rgba(0, 0, 0, 0.1)`. These are overlays, focus rings, and shadows rather than additional brand hues. White is also written as `#fff` in danger buttons and image-viewer text. Map markers use inline `#3B2415` (brown) and `#EAD9BC` (beige), matching the tokens above.

**Hover and active states:** Dark buttons move from primary to `--color-primary-dark`; beige buttons move to `--color-beige-strong`; outlined/ghost controls get a pale accent tint; property cards gain a gold border and stronger shadow; navigation and tabs use beige/brown active fills or underline. Focus uses a 3px accent outline or accent-tinted ring.

## 3. Typography

The stacks are set in `frontend/src/app.css`:

- **Headings / display:** `"Instrument Serif", Georgia, "Times New Roman", serif` via `--serif`.
- **Body / UI:** `"DM Sans", "Helvetica Neue", Arial, sans-serif` via `--sans`.
- The repository CSS does not declare `@font-face` or load a web-font stylesheet. Instrument Serif and DM Sans are preferred names with system fallbacks; the actual rendered face depends on font availability in the user's environment.

### Type scale and hierarchy

| Element | Current default |
|---|---|
| `h1` | `clamp(2.8rem, 7vw, 5.4rem)`, serif, weight 400, line-height 1.05. |
| `h2` | `clamp(2rem, 4vw, 3.2rem)`, serif, weight 400, line-height 1.05. |
| `h3` | `1.3rem`, serif, weight 400, line-height 1.05. |
| Body | `1rem / 1.6`, sans-serif, weight 400. |
| Eyebrow | `0.78rem`, weight 500, slight letter spacing. |
| Buttons | `0.92rem`, weight 500; small buttons `0.82rem`. |

Page styles override the defaults where needed. The landing hero uses oversized `h1`; property titles use a responsive scale; dashboards use `.h-lg`, `.h-md`, and `.h-sm`; listing titles and dense form labels use sans-serif weights for scanning. Default text is dark brown and supporting text is muted brown-gray. On dark sections, text switches to beige or a translucent beige.

## 4. Layout and spacing

- **Default content width:** `--max: 1240px`; `.container` is `min(1240px, 100% - 3rem)` and centered.
- **Page-specific widths:** property results use up to 1600px; property detail up to 1320px; seeker payments up to 1100px; gallery modal up to 1500px / 96vw; auth card up to 420px.
- **Section spacing:** global `section` padding is `6rem 0`; page and section CSS narrows this for compact/detail areas.
- **Common gaps:** 0.5–1.5rem for controls/cards; larger landing-page grids use 2–4rem.
- **Default panel padding:** commonly 1.2–1.5rem. Main dashboard content has 2.5rem desktop padding and 1.5rem at the tablet layout.
- **Grid patterns:** flexible card grids use `auto-fill`/`auto-fit` and minimum card widths; property search has a results/map split; detail pages have a main column and booking sidebar; dashboard uses a fixed side column and flexible content; home sections use two- or three-column grids.
- **Radius:** shared `--radius: 18px`; controls often use 8–14px; pills use 999px; some image tiles remain nearly square-cornered at 4px.
- **Shadows:** `--shadow-soft: 0 6px 20px rgba(59, 36, 21, 0.07)` and `--shadow: 0 8px 28px rgba(59, 36, 21, 0.12)`. Several cards/modals add closely related brown-tinted shadows.

## 5. Component design

### Navbar and navigation

`Header.jsx` and `Header.css` implement a sticky white header with the inline brand mark, public navigation, account actions, and contextual links. On `/properties`, the header changes to a search field; search submits `q`, while type, max-price, and sort controls update the URL query parameters. At mobile widths the public nav becomes a menu toggle; the browse search moves onto a second row. Dashboard routes use a separate in-page side navigation rather than this header.

### Footer

`SiteFooter.jsx` and `SiteFooter.css` render a dark-brown footer with beige copy, a three-column link area, large Staybnb brand mark, and bottom legal text. The brand area uses a solid deep-brown surface.

### Buttons

`app.css` provides shared `.btn`, `.btn-dark`, `.btn-sand`, `.btn-line`, `.btn-ghost`, `.btn-danger`, and `.btn-sm`. Buttons are pill-shaped by default, use medium-weight sans text, and lift slightly on hover. Disabled controls reduce opacity. Current button backgrounds are solid; future styles must keep them solid as well.

### Inputs, search, and dropdowns

Inputs/selects/textareas inherit the body font. `.field` controls fill their available width, use white surfaces, 12px rounding, and a thin warm border; focus adds an accent border/ring. Search filters use pill-shaped controls. Dropdowns are native `<select>` elements; there is no custom dropdown component/menu system in the frontend.

### Property cards and dashboard cards

`PropertyCard` is an image-forward link with a featured chip, title, price, and location. Browse results use a bordered horizontal card that becomes stacked on small screens. Dashboard `.panel`, `.manage-card`, and `.tile` styles create white/off-white panels, summary tiles, property/room rows, and thin dividers. Occupancy states use solid warm or status colors.

### Modals and gallery

The property page includes a property-details modal style (`.property-modal` selectors remain in `PropertyDetailsPage.css`), but the current JSX no longer renders those selectors. The active modal is `GalleryModal`: a near full-screen white card with rounded corners, close/share/favorite actions, horizontally arranged tabs/categories, image grid, reviews, and an image viewer. Its backdrop is translucent brown. Image captions use a solid translucent brown backing.

### Tables

The admin overview uses a real HTML table (`.table`) for recent accounts. It has collapsed borders, muted small headers, and row dividers. The system panel uses the `.table-card` class, though its current contents are a summary rather than a data table. On narrow layouts, use the existing horizontal scroll wrapper when a table needs to retain its columns.

## 6. Page design guidelines (current implementation)

The routes are defined in `frontend/src/App.jsx`. “About”, “Map”, and “Contact” are sections/anchors on the home page, not separate routes.

### Home / landing page

`HomePage.jsx` builds a large hero, About/metrics section, featured properties, category tiles, showcase, map/insights, values, CTA, and footer. The hero and CTA are dark/image-led with a solid brown tint over their existing images; about/metrics and value cards use warm white/beige; featured listings use property cards. The About section and category cards use 2-column or auto-fit grids. At 900px grids collapse; values become one column at 560px; CTA adjusts below 700px. Image fallbacks and decorative panels use solid palette colors.

### Properties

`PropertiesPage.jsx` shows the query-driven search results beside a sticky property map on desktop. Each result includes image, type, name, rent, location, description, availability, and a detail link. At 900px the map moves above the results; at 600px result cards stack and images become wide. The filter/search controls live in the header. No separate page-level filter sidebar is rendered.

### Property details / seeker experience

`PropertyDetailsPage.jsx` organizes location, photos, rates, facilities, rules, rooms, owner contact, booking request, and inquiry form into bordered white panels. A two-column layout keeps the booking/inquiry panel beside the content on wide screens; it collapses for smaller viewports. The photo gallery modal is reached from the image preview. A seeker sees the booking form; signed-out users see login/register links. Rates and payment status use the warm palette with distinct success/warning/danger states.

### About, Map, Contact

These are not standalone pages. About and metrics use the home page's image/text split and stat grid. The Map section is a Leaflet map with accompanying insights copy. Contact is the home CTA and email link; a property-specific inquiry form exists on each property detail page.

### Login and registration

`AuthPage` is shared by `/login` and `/register`. Desktop layout places an image panel with a solid brown tint beside a centered form; the form panel uses white space, compact labels, outlined controls, and a full-width dark button. The role choices are seeker or owner at signup. At 860px and below, the side panel is hidden and the form becomes the single-column view.

### Seeker pages

There is no separate seeker dashboard route. Seekers use public browsing and property detail pages plus `/payments`. Payment schedule cards are white with rounded borders and colored left rails: green for paid, ochre for pending, red for overdue. Payment history is presented as compact rows. Installment cards stack their actions below 760px.

### Owner dashboard

Owners use the shared `/dashboard` shell. Overview tiles summarize accommodations, available rooms, booking requests, and inquiries. The accommodation area contains property editors, room management, pricing controls, image controls, staff assignment where permitted, booking/inquiry requests, and payment management. Dashboard surfaces are warm off-white with white panels and a persistent brown sidebar on desktop.

### Staff dashboard

Staff use the same dashboard layout but see assigned properties and the controls enabled for their property permissions. The JSX may hide actions when permission flags are false; there is no separate staff color theme. At tablet widths, sidebar navigation becomes a horizontally scrollable row.

### Admin dashboard

Admins share the dashboard layout and palette. Admin-only views include user/account management and system information. Overview includes role counts, recent accounts, accommodation counts, and recent requests. Tables and form cards use muted headers, warm borders, and the same white/off-white surfaces.

## 7. User role design

The `role-admin`, `role-owner`, and `role-staff` CSS hooks share the same primary/brown highlight tokens. There are no separate role-specific palettes. Role differences are conveyed by the role badge, dashboard navigation contents, data shown, and available controls:

| Role | Current visual/navigation differences |
|---|---|
| Seeker | Public browsing/detail UI; Payments link in header; no dashboard route or seeker-specific dashboard. Booking/review controls appear when signed in as seeker and eligible. |
| Owner | Dashboard link; owner portfolio, rooms, prices, requests, staff controls, and payment management within permitted properties. |
| Staff | Dashboard link; assigned-property label and scoped controls based on granted property permissions. No unique theme color. |
| Admin | Dashboard link; admin overview, user/accounts, system data, and broader property controls. No unique theme color. |

These are presentation differences only. Backend permissions remain the authority for data access and mutations.

## 8. Responsive design

The frontend is fluid and CSS-driven. `body` has a 320px minimum width. Current media query widths across the files include **960, 900, 860, 800, 760, 700, 600, 560, and 480px**; they are component-specific rather than one centralized breakpoint scale.

- **Desktop:** full nav, multi-column home/detail/search/dashboard layouts; browse map can remain sticky; dashboard has a 264px sticky side rail.
- **Tablet:** page grids collapse around 900–960px; dashboard sidebar moves above content and its nav becomes a horizontal scrolling row; auth hides the image panel at 860px.
- **Mobile:** result cards stack; header search moves below the logo; detail tabs and gallery filters scroll horizontally; gallery modal fills the viewport with reduced outer padding; installment/payment rows stack; dashboard forms and actions wrap; home value and CTA sections become single-column.
- **Motion/accessibility:** global `:focus-visible` outline is enabled. `prefers-reduced-motion: reduce` disables transitions and smooth scrolling in `app.css`.

## 9. CSS architecture

### Shared and feature styles

`frontend/src/main.jsx` imports Leaflet's stylesheet and `frontend/src/app.css`. **The current `main.jsx` does not import a `static/css/` bundle.** Each relevant page or component imports its companion CSS at the top of its JSX module. This differs from older project notes that describe root-level shared CSS imports; use the actual imports as the source of truth.

`app.css` owns design tokens, resets, body and heading typography, generic section/container rules, common buttons and controls, status notices, generic image placeholders, map/panel primitives, and shared chips. Most component/page styling remains in co-located stylesheets.

| CSS file | Scope |
|---|---|
| `src/app.css` | Tokens, reset, typography, shared layout primitives, buttons, forms, alerts, generic panels/maps. |
| `src/pages/HomePage.css` | Hero, About, stats, featured/category grids, showcase, map/insights, values, CTA. |
| `src/pages/PropertiesPage.css` | Results list/map split, result cards, responsive listing layout. |
| `src/pages/PropertyDetailsPage.css` | Detail panels/sidebar/gallery and legacy property-modal styles. |
| `src/pages/PaymentDashboardPage.css` | Installment cards, payment history, responsive payment layout. |
| `src/pages/dashboard/DashboardPage.css` | Dashboard shell/sidebar, role hooks, page grids, forms, accommodation/room cards. |
| `src/components/layout/Header.css` | Sticky header, navigation, search, filter controls, mobile menu. |
| `src/components/layout/SiteFooter.css` | Footer layout and brand area. |
| `src/components/auth/AuthPage.css` | Login and registration split layout and form panel. |
| `src/components/common/Notice.css` | Success/error notice appearance. |
| `src/components/maps/LocationMap.css` | Map presentation and Leaflet popup text. |
| `src/components/maps/LocationPicker.css` | Location picker frame/help text. |
| `src/components/property/PropertyCard.css` | Featured property card text and hover. |
| `src/components/property/PropertyEditor.css` | Property form and photo manager. |
| `src/components/property/RentalPricingEditor.css` | Rental rate list/form. |
| `src/components/property/GalleryModal.css` | Gallery overlay/modal, tabs, image grid/viewer, review summary/cards. |
| `src/components/dashboard/Overview.css` | Dashboard summary tiles, charts/occupancy, overview table. |
| `src/components/dashboard/Requests.css` | Booking and inquiry row actions. |
| `src/components/dashboard/StaffAccess.css` | Staff permission controls and responsive rows. |
| `src/components/dashboard/Users.css` | Admin account editor and user rows. |
| `src/components/dashboard/System.css` | System summary panels. |

`LogoMark.jsx` is inline SVG and uses shared `.mark` styling; `PaymentManagement.jsx` currently relies on shared dashboard/payment selectors and has no companion stylesheet. Naming is mostly component/page-oriented (`.gallery-*`, `.detail-*`, `.dashboard-*`, `.payment-*`) with shared utility classes (`.btn`, `.panel`, `.container`, `.muted`). Styles are imported from JSX; they are not CSS modules and class names are global.

## 10. Gradient audit

The current frontend source contains no `linear-gradient()`, `radial-gradient()`, `conic-gradient()`, repeating-gradient, or gradient-text declarations. A source scan covered CSS, JSX, JavaScript, HTML, and SVG files in the application while excluding generated build output and dependencies. The former gradient treatments are now solid palette fills, solid brown tints over retained images, or solid borders/shadows.

Keep the source gradient-free. Search the frontend source for `linear-gradient`, `radial-gradient`, `conic-gradient`, `repeating-*-gradient`, `background-clip: text`, and gradient text effects when reviewing future visual changes.

## 11. Future design consistency rules

1. Use the canonical `--color-*` variables (or existing aliases) from `src/app.css`; avoid new hard-coded brand colors.
2. Keep backgrounds solid. Do not use `linear-gradient()`, `radial-gradient()`, `repeating-linear-gradient()`, gradient overlays, or gradient text on any existing or new screen. This rule applies to fallback imagery, decorative shapes, status fills, captions, and buttons as well as page backgrounds.
3. Build depth with the existing warm border and brown shadow tokens. Keep success, warning, and danger colors reserved for their semantic states.
4. Reuse shared `.btn`, `.field`, `.container`, `.panel`, `.muted`, and notice classes before introducing another primitive.
5. Keep typography on `--serif` for editorial headings and `--sans` for body, labels, and controls. Preserve readable contrast on dark-brown surfaces.
6. Follow the existing spacing rhythm (0.5–1.5rem control/card gaps, 1.2–1.5rem panel padding, generous section spacing) and prefer `--radius` for larger surfaces.
7. Keep responsive behavior in the CSS file co-located with the component/page; reuse the existing approximate breakpoints rather than adding near-duplicate breakpoints without need.
8. Keep component/page styles in their co-located CSS files. Put only genuinely shared tokens/primitives in `src/app.css`; do not recreate a removed or absent global stylesheet bundle.
9. Preserve visible focus states, reduced-motion behavior, labels, and semantic HTML when styling controls.
10. Before declaring a palette change complete, search every frontend CSS file for gradient functions and unrelated literal colors, and inspect all affected pages at desktop and narrow widths.

## 12. Source reference

Primary design sources inspected for this document:

- `frontend/src/app.css` — canonical palette, aliases, typography, global dimensions, controls, panels, and generic image placeholders.
- `frontend/src/main.jsx` and `frontend/src/App.jsx` — stylesheet entry points and routed pages.
- `frontend/src/pages/*.jsx` with their companion CSS — home, property browse/detail, payment pages.
- `frontend/src/pages/dashboard/DashboardPage.jsx` and `DashboardPage.css` — shared dashboard and role layout.
- `frontend/src/components/**` and companion CSS — header/footer, auth, maps, gallery, property management, dashboard widgets.

The CSS files listed in the architecture table are the current source styles. No JSX or CSS files were modified to create this document.
