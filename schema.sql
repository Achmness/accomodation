-- Staybnb database (SQLite). Safe to run more than once.
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin','owner','staff','seeker')),
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS accommodations (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  type        TEXT NOT NULL DEFAULT 'Boarding house',
  description TEXT DEFAULT '',
  facilities  TEXT NOT NULL DEFAULT '',
  rules       TEXT NOT NULL DEFAULT '',
  address     TEXT DEFAULT '',
  city        TEXT DEFAULT '',
  price       INTEGER NOT NULL DEFAULT 0,
  lat         REAL,
  lng         REAL,
  image       TEXT,
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  featured    INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS rooms (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  accommodation_id INTEGER NOT NULL REFERENCES accommodations(id) ON DELETE CASCADE,
  label            TEXT NOT NULL,
  price            INTEGER NOT NULL DEFAULT 0,
  status           TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','occupied','maintenance'))
);

-- Which property manager (staff) works on which accommodation, and what they may edit.
CREATE TABLE IF NOT EXISTS staff_assignments (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  staff_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  accommodation_id  INTEGER NOT NULL REFERENCES accommodations(id) ON DELETE CASCADE,
  can_edit_details  INTEGER NOT NULL DEFAULT 0,
  can_edit_location INTEGER NOT NULL DEFAULT 0,
  UNIQUE (staff_id, accommodation_id)
);

CREATE TABLE IF NOT EXISTS inquiries (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  accommodation_id INTEGER NOT NULL REFERENCES accommodations(id) ON DELETE CASCADE,
  seeker_id        INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name             TEXT NOT NULL,
  email            TEXT NOT NULL,
  message          TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','answered')),
  created_at       TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS bookings (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  accommodation_id INTEGER NOT NULL REFERENCES accommodations(id) ON DELETE CASCADE,
  room_id          INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
  seeker_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  move_in          TEXT NOT NULL,
  note             TEXT DEFAULT '',
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined')),
  created_at       TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_rooms_acc     ON rooms(accommodation_id);
CREATE INDEX IF NOT EXISTS idx_bookings_acc  ON bookings(accommodation_id);
CREATE INDEX IF NOT EXISTS idx_inquiries_acc ON inquiries(accommodation_id);
