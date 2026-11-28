# JBS calendar, visit form and private schedule

Pages on steveoglesby.com:

- `/calendar/` public calendar. Public events show full details; private meetings show only the town.
- `/visit/` the "schedule a visit" form. Visitors give the street address first (required), then pick a town, a day and a start time. Drive times go by the town, not the street. Above the calendar, "Best fits for Steve's schedule" offers up to four days that add the least driving to what he already has, within about 90 minutes of the best one (topped up with the soonest days within three hours when fewer fit), each with its open times; one tap picks the first. Each visit holds two hours, and the drive to and from it (padded by at least 15 minutes) has to fit around what's already on the schedule. A start that won't work can't be sent. Tapping it says why in plain words that give nothing away about where Steve is, and offers the nearest times that do work, the same day first and then nearby days. A day with nothing open offers the nearest days that have something. Sundays never take visits. Saturdays take them only when Steve is already on a trip (he wakes up or sleeps away from home) or has a public event out of town that day (`closedDays` and `tripOnlyDays` in the config). The server checks again when a request is sent and answers the same way if the time has gone since.
- `/private/` Steve's own view, behind Cloudflare Access: visit requests, the day-by-day route with leave-by times, what to bring to each meeting, B&P details per month, and entries that aren't on Google Calendar.

## How it fits together

- `functions/` Cloudflare Pages Functions. `functions/api/*` are public; `functions/private/*` require a Cloudflare Access login (`_middleware.js`, which fails closed).
- `lib/schedule.js` builds each day: calendar events, holds, trips, drives and visit requests, then checks whether a visit fits.
- `lib/travel.js` estimates drive time from town to town (straight-line distance, a road factor and an average speed) and adds the pad.
- `lib/public.js` is the only code that shapes public output. It never returns a private title, address, description or hotel.
- `migrations/` the D1 schema.

## Steve's rules live in the database, not here

The repository is public, so personal details stay out of it. The `config` table row `schedule` holds a JSON object merged over `lib/config.js` defaults:

```json
{
  "home": "City, ST",
  "venues": { "Venue name as it appears in calendar locations": "City, ST" },
  "calendarPlaces": { "church": "City, ST" },
  "holds": [{ "id": "wed-evening", "dow": 3, "from": "17:30", "to": "21:00", "place": "City, ST", "label": "Private label", "absorb": { "calendar": "church" } }],
  "anchors": [{ "id": "coffee", "dow": 3, "from": "08:00", "to": "09:00", "place": "City, ST", "label": "Private label" }],
  "offDays": [{ "from": "2026-12-21", "to": "2027-01-01", "note": "Steve isn't scheduling visits over the holidays." }],
  "trips": [{
    "id": "dallas", "label": "Dallas B&P", "anchor": { "dow": 2, "nth": 2 }, "match": "Dallas B&P",
    "event": { "title": "Dallas B&P", "start": "11:00", "end": "14:00", "publicStart": "11:30", "publicEnd": "13:00", "place": "City, ST", "visibility": "public", "assume": false },
    "venue": { "name": "", "address": "" },
    "venueChanges": false,
    "stay": { "place": "City, ST", "name": "Hotel" },
    "arrive": { "daysBefore": 2, "leave": "15:00" },
    "options": { "alt": { "daysBefore": 2, "leave": "14:00", "label": "Shown on the private page" } },
    "skipMonths": [12]
  }]
}
```

- A hold can take `nth` (only that week of the month, 1 to 5), `skipMonths` (month numbers it doesn't apply in) and `yieldBefore` ("HH:MM": a visit starting before then can take its place, for a lunch he'd skip for a morning visit).
- A trip's `skipMonths` turns it off in those months unless the private page turns a date back on.
- `anchors` are stops he'd like to make on a weekday (a weekly coffee). They block nothing and never show publicly. They only make visits nearby, after the stop, rank higher among the best fits that day.
- `lunch` (`{ "from": "11:30", "to": "13:30", "minutes": 30 }` by default) adds a half hour to any drive under way in that window, unless the drive ends there (he eats where he arrives). Drive times on the private page say when they include it, and it isn't counted as extra driving when ranking the best fits. `{ "minutes": 0 }` turns it off.
- `offDays` close whole days to visits. A request for one gets the `note` (keep it free of where he'll be), and the public calendar adds nothing for them.

Per-date switches are rows in `overrides`, set from the private page:

- `hold:<id>:<date>` = `open` frees a soft hold that evening.
- `trip:<id>:<date>` = `off`, `on` or an option name.
- `details:<trip>:<date>` = `{"venue":{"name","address"},"speaker","topic"}`.
- `skip:<event id>` = `1` treats one calendar event as not happening.
- `info:<event id>` = `{"speaker","topic","note"}` sets one date's speaker and topic (shown publicly when the event shows speakers) and a note only Steve sees.

`series_settings` sets how each recurring event shows publicly (public with full details; "city", which shows only as Busy; or hidden), its public title and tag, whether it blocks visits, and its town when the location doesn't say. It can also give a public venue and address and a public note, block extra minutes before or after the event (the public still sees the event's own time), show an official start and end in place of the calendar's time, link the public title to an https page, let a visit that starts before a set time take the event's place (`yield_before`, for a lunch he'd skip), and turn on speaker and topic, shown as "to be announced" until a date's `info:` is set.

A calendar item that can't fit around a trip, a trip drive or a blocking whole-day entry is flagged on the private page and left off the public calendar. A blocking whole-day entry with no town (a speaking tour) takes the whole day.

The public calendar shows public events in full. Everything else that blocks his time (appointments, confirmed visits, whole-day trips and the drives around them) shows only as "Busy" with a time, merged into one stretch where they run together. Drives of an hour or more show as Busy on their own; shorter ones show only alongside the appointment they lead to. Hidden entries don't show, and nothing says how far anything is from home.

## Keeping the calendar copy current

`events` holds a copy of Google Calendar. A scheduled job reads the calendars, turns them into rows with `scripts/gcal-to-rows.mjs` (`gcalToRows(calendar, data, syncedAt)`), replaces the rows for that window and sets `sync_state.last_sync`. Entries added on the private page have `calendar = 'site'` and are never touched by the sync. A confirmed visit copied to Google Calendar with `visit:<id>` in its description isn't counted twice.

## Deploying

1. `npx wrangler d1 create steveoglesby-jbs` and put its id in `wrangler.toml`.
2. `npx wrangler d1 migrations apply steveoglesby-jbs --remote`.
3. Load the `config` row and a first calendar copy.
4. Zero Trust > Access > Applications: add a self-hosted application for `steveoglesby.com/private` with a policy allowing Steve's sign-in, and put its AUD tag in `wrangler.toml` (`ACCESS_AUD`). Optional: `OWNER_EMAILS` as a comma-separated variable.
5. Set `RATE_SALT` as a secret (`npx wrangler pages secret put RATE_SALT`). It hashes visitor IPs for the five-requests-a-day limit.
6. Push. Pages builds from `public/` with the functions alongside.

## Local testing

```
npm test
npx wrangler d1 migrations apply steveoglesby-jbs --local
npx wrangler pages dev
```

Put `DEV_OWNER_EMAIL=you@example.com` in `.dev.vars` to open `/private/` on localhost. It is ignored anywhere else.

Town locations: GeoNames (CC BY 4.0) and US zip-code centroids, built by `scripts/build-places.cjs`.
