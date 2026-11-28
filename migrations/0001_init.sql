-- JBS calendar and visit booking for steveoglesby.com.

-- Copies of Google Calendar events (refreshed by the sync) and entries added on
-- the private page (calendar = 'site', which the sync never touches).
CREATE TABLE events (
  id TEXT PRIMARY KEY,
  series_id TEXT,
  calendar TEXT NOT NULL,          -- jbs | bcp | church | personal | site
  start_at INTEGER NOT NULL,       -- UTC ms; all-day: local midnight of the first day
  end_at INTEGER NOT NULL,         -- UTC ms; all-day: local midnight after the last day
  all_day INTEGER NOT NULL DEFAULT 0,
  free INTEGER NOT NULL DEFAULT 0, -- marked "free" on Google Calendar
  title TEXT,
  location TEXT,
  city TEXT,                       -- "City, ST" when known
  description TEXT,
  synced_at INTEGER
);
CREATE INDEX events_start ON events (start_at);

-- How a recurring event (or a one-off, keyed by its own id) shows and behaves.
CREATE TABLE series_settings (
  series_id TEXT PRIMARY KEY,
  visibility TEXT,                 -- public | city | hidden
  public_title TEXT,
  public_note TEXT,
  label TEXT,                      -- short public tag, e.g. "Attending, happy to connect"
  tentative INTEGER,               -- time still to be confirmed
  show_desc INTEGER,
  blocks INTEGER,                  -- 1 busy, 0 not busy, NULL = from the calendar
  city TEXT,                       -- "City, ST" when the location doesn't say
  public_location TEXT,            -- venue and address shown publicly, in place of the calendar's location
  block_before INTEGER,            -- minutes blocked before the event (the public time stays as is)
  block_after INTEGER,             -- minutes blocked after it
  speakers INTEGER,                -- 1: show speaker and topic (per date), "to be announced" until set
  public_start TEXT,               -- "HH:MM": the official start shown publicly, when it isn't the calendar's
  public_end TEXT,                 -- "HH:MM": the official end shown publicly
  public_link TEXT,                -- https link the public title points to
  yield_before TEXT,               -- "HH:MM": a visit starting before this can take its place (he'd skip it)
  updated_at INTEGER
);

-- Per-date switches: hold:<id>:<date> = open, trip:<id>:<date> = off|on|<option>,
-- details:<trip>:<date> = {"venue":{"name","address"},"speaker","topic"}, skip:<event id> = 1,
-- stay:<date> = {"place","name"}, info:<event id> = {"speaker","topic","note"} (note is private).
CREATE TABLE overrides (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at INTEGER
);

-- What to bring: scope 'series' (every time) or 'event' (one date).
CREATE TABLE bring_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scope TEXT NOT NULL,
  ref TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at INTEGER
);
CREATE INDEX bring_ref ON bring_items (scope, ref);

CREATE TABLE bring_done (
  event_key TEXT NOT NULL,
  item_id INTEGER NOT NULL,
  PRIMARY KEY (event_key, item_id)
);

-- Reusable lists, e.g. "Presentation kit".
CREATE TABLE kits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  items TEXT NOT NULL              -- one item per line
);

-- Visit requests from the public form.
CREATE TABLE requests (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | confirmed | declined | cancelled
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  organization TEXT,
  meeting_type TEXT,
  attendance TEXT,
  venue TEXT,
  address TEXT,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  lat REAL,
  lon REAL,
  topic TEXT,
  notes TEXT,
  needs TEXT,
  travel_ok INTEGER NOT NULL DEFAULT 1,
  travel_note TEXT,
  ip_hash TEXT,
  notified_at INTEGER,
  updated_at INTEGER
);
CREATE INDEX requests_start ON requests (start_at);
CREATE INDEX requests_status ON requests (status);

-- Steve's scheduling rules (JSON), merged over lib/config.js DEFAULTS.
CREATE TABLE config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER
);

CREATE TABLE sync_state (
  key TEXT PRIMARY KEY,
  value TEXT
);

-- Visit form submissions per visitor per day.
CREATE TABLE rate (
  ip_hash TEXT NOT NULL,
  day TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (ip_hash, day)
);
