# Staybnb frontend

The frontend is a React single-page application built with Vite. It uses
React Router for navigation, Leaflet for maps, and Django's JSON API for
application data and session authentication.

## Requirements

- Node.js 20 or newer
- The Django backend running at `http://127.0.0.1:8000`

## Run locally

Start Django from the repository root in one terminal:

```powershell
python backend\manage.py runserver 8000
```

In another terminal, install dependencies and start Vite:

```powershell
cd frontend
npm install
npm run dev
```

Open the URL printed by Vite, normally `http://localhost:5173`. During local
development, `vite.config.js` proxies `/api`, `/media`, and `/static` requests
to Django.

## Build and preview

From the `frontend` directory:

```powershell
npm run build
npm run preview
```

The production build is written to `frontend/dist`. It can be regenerated and
should not be edited by hand.

## Routes

| Route | Page |
|---|---|
| `/` | Public home page |
| `/properties` | Property search, filters, results, and map |
| `/properties/:id` | Property details, rooms, booking request, and inquiry form |
| `/login` | Sign-in form |
| `/register` | Account registration form |
| `/dashboard` | Role-based admin, owner, or staff dashboard |
| Any other path | Not-found page |

The dashboard has internal tabs for overview, accommodations, requests, and
role-specific account or system management.

## Source structure

```text
src/
├── App.jsx                       Routes, session bootstrap, and logout
├── main.jsx                      React root, router, and global style imports
├── app.css                       Global tokens, reset, and shared primitives
├── components/                   Each .jsx file imports its co-located .css
│   ├── auth/                     Shared login and registration form
│   ├── common/                   Shared UI such as notices
│   ├── dashboard/                Dashboard panels and actions
│   ├── layout/                   Header, footer, and logo
│   ├── maps/                     Map display and location picker
│   └── property/                 Property cards and editor
├── hooks/
│   └── useLoad.js                Shared asynchronous page loading state
├── pages/                        Each page .jsx imports its co-located .css
│   ├── dashboard/                Dashboard page
│   ├── HomePage.jsx
│   ├── PropertiesPage.jsx
│   ├── PropertyDetailsPage.jsx
│   ├── LoginPage.jsx
│   └── RegisterPage.jsx
├── services/
│   └── api.js                    Django API and CSRF-aware fetch helper
└── utils/
    └── app.js                    Shared property types, formatting, and role helper
```

Each component and page stylesheet lives next to its JSX file and is imported by
that file (for example `components/layout/Header.jsx` imports
`components/layout/Header.css`). `src/app.css` contains only global design
tokens, reset/base typography, buttons, forms, and shared primitives.
`src/main.jsx` imports Leaflet's stylesheet and `src/app.css` last so global
rules keep their cascade.

## API and authentication

Components use `services/api.js` for requests to Django. The helper:

- Sends same-origin credentials so Django session cookies are included.
- JSON-encodes object request bodies and supports `FormData` uploads.
- Fetches and sends Django's CSRF token for non-read-only requests.
- Throws an error for unsuccessful responses so pages can display a message.

`App.jsx` loads the current user when the application starts and provides the
login state and logout action to routes and layout components. The API client
uses the existing Django endpoints; frontend pages should not connect directly
to the database.

## Maps and media

Property maps use React Leaflet and OpenStreetMap tiles. Map tiles require an
internet connection. Uploaded property images are served by Django from its
media configuration; local Vite requests to `/media` are proxied to Django.
Property editors can upload multiple categorized photos with captions, select
a cover photo, and remove old photos. Property detail pages show the gallery.
Booking request panels display the monthly rent snapshot stored when the
request was submitted.

See `../DATABASE_IMPLEMENTATION.md` for the database migration, constraints,
indexes, photo API, and room-booking lifecycle.

## Available npm scripts

Defined in `package.json`:

- `npm run dev` — start the Vite development server.
- `npm run build` — create the production build.
- `npm run preview` — preview the production build locally.
