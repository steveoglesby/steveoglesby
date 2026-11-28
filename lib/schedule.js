// Builds Steve's days from his calendar, his standing commitments and visit
// requests, and checks whether a two-hour visit somewhere fits, drive included.
//
// Inputs are plain rows (from D1 or a test); nothing here touches the network.
// The personal rules (weekly holds, regular trips, hotels) come from the
// config stored in D1, never from this repository.

import { leg, legLeaving, legArriving } from "./travel.js";
import { findPlace, placeFromLocation } from "./places.js";
import { MIN, addDays, dayOfWeek, localParts, localToUtc, parseHhmm, clock, duration } from "./time.js";

const pad2 = (n) => String(n).padStart(2, "0");
const TIGHT_LIMIT = 120; // minutes short of the drive that still count as "tight"

// "2026-12-08" for the 2nd Tuesday of December 2026 (dow 0 = Sunday).
export function nthWeekday(y, m, dow, nth) {
  const first = dayOfWeek(`${y}-${pad2(m)}-01`);
  const d = 1 + ((dow - first + 7) % 7) + (nth - 1) * 7;
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

// Every anchor date (e.g. each 2nd Tuesday) within a week of [from, to].
function anchorsBetween(from, to, anchor) {
  const out = [];
  let [y, m] = addDays(from, -31).split("-").map(Number);
  const stop = addDays(to, 31).slice(0, 7);
  while (`${y}-${pad2(m)}` <= stop) {
    const d = nthWeekday(y, m, anchor.dow, anchor.nth);
    if (d >= addDays(from, -7) && d <= addDays(to, 7)) out.push(d);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

// A calendar location to a town: an exact "City, ST", a known venue name, or a
// "City, ST" inside a street address.
export function resolvePlace(text, venues) {
  if (!text) return null;
  const direct = findPlace(text);
  if (direct) return direct;
  const low = text.toLowerCase();
  for (const [venue, city] of Object.entries(venues || {})) {
    if (low.includes(venue.toLowerCase())) {
      const p = findPlace(city);
      if (p) return p;
    }
  }
  return placeFromLocation(text);
}

const samePlace = (a, b) => !!(a && b && a.name === b.name);
const minutesOf = (ms) => localParts(ms).minutes;

// Per-month details of a regular meeting: {"venue": {"name","address"}, "speaker", "topic"}.
function parseDetails(value) {
  if (!value) return {};
  try {
    const v = JSON.parse(value) || {};
    const venue = v.venue && (v.venue.name || v.venue.address) ? { name: String(v.venue.name || ""), address: String(v.venue.address || "") } : null;
    return { venue, speaker: v.speaker ? String(v.speaker) : null, topic: v.topic ? String(v.topic) : null };
  } catch {
    return {};
  }
}

function parseInfo(value) {
  if (!value) return {};
  try {
    const v = JSON.parse(value) || {};
    const t = (x) => (x ? String(x) : null);
    return { speaker: t(v.speaker), topic: t(v.topic), note: t(v.note) };
  } catch {
    return {};
  }
}

function eventFromRow(row, setting, config, overrides) {
  const s = setting || {};
  const before = row.all_day ? 0 : Math.max(0, Math.min(240, Number(s.block_before) || 0));
  const after = row.all_day ? 0 : Math.max(0, Math.min(240, Number(s.block_after) || 0));
  const info = parseInfo(overrides[`info:${row.id}`]);
  // The time the public sees: an official time from the settings, else the
  // calendar's own time when extra time is blocked around it.
  const day = localParts(row.start_at).date;
  const official = (t) => (!row.all_day && t && /^\d{2}:\d{2}$/.test(t) ? localToUtc(day, parseHhmm(t)) : null);
  const pubStart = official(s.public_start) || (before || after || s.public_end ? row.start_at : null);
  const pubEnd = official(s.public_end) || (before || after || s.public_start ? row.end_at : null);
  const link = typeof s.public_link === "string" && /^https:\/\//.test(s.public_link) ? s.public_link : null;
  const place =
    (s.city && findPlace(s.city)) ||
    (row.city && findPlace(row.city)) ||
    resolvePlace(row.location, config.venues) ||
    (!row.location && config.calendarPlaces && findPlace(config.calendarPlaces[row.calendar])) ||
    null;
  const skipped = overrides[`skip:${row.id}`] === "1";
  const blocks = s.blocks != null ? !!s.blocks : !row.free && !row.all_day;
  return {
    kind: row.all_day ? "allday" : "event",
    key: row.id,
    series: row.series_id || row.id,
    calendar: row.calendar,
    start: row.start_at - before * MIN,
    end: row.end_at + after * MIN,
    publicStart: pubStart,
    publicEnd: pubEnd,
    publicLink: link,
    title: (row.title || "").trim(),
    location: row.location || null,
    description: row.description || null,
    place,
    startPlace: place,
    endPlace: place,
    visibility: s.visibility || config.visibility[row.calendar] || "hidden",
    publicTitle: s.public_title || null,
    publicNote: s.public_note || null,
    // A visit starting before this time can take its place: he'd skip it for one.
    yieldBefore: !row.all_day && /^\d{2}:\d{2}$/.test(s.yield_before || "") ? parseHhmm(s.yield_before) : null,
    label: s.label || null,
    tentative: !!s.tentative,
    showDesc: !!s.show_desc,
    publicLocation: s.public_location || null,
    speakers: !!s.speakers,
    speaker: info.speaker || null,
    topic: info.topic || null,
    privateNote: info.note || null,
    free: !!row.free,
    skipped,
    busy: blocks && !skipped,
  };
}

// Trip meetings, trip drives and whole-day entries come first. A calendar item
// that can't fit around one of them gets b.clash = that block: the private view
// flags it and plans the day's route without it, and the public calendar leaves
// off city-only items that clash.
function markClashes(blocks, lunch) {
  const anchors = blocks.filter((b) => b.busy && (b.trip || b.kind === "travel" || b.kind === "assumed" || b.kind === "allday"));
  for (const b of blocks) {
    if (!b.busy || anchors.includes(b) || b.kind === "request") continue;
    for (const p of anchors) {
      let hit = false;
      if (p.kind === "allday") {
        // A blocking whole-day entry with no town (a tour) takes the whole day;
        // one with a town clashes with anything more than an hour's drive away.
        hit = !p.place || !!(b.place && p.place.name !== b.place.name && leg(p.place, b.place).drive > 60);
      } else if (b.start < p.end && b.end > p.start) {
        hit = true;
      } else if (b.end <= p.start) {
        hit = b.end + legArriving(b.endPlace, p.startPlace, p.start, lunch).total * MIN > p.start;
      } else if (b.start >= p.end) {
        hit = p.end + legArriving(p.endPlace, b.startPlace, b.start, lunch).total * MIN > b.start;
      }
      if (hit) {
        b.clash = p;
        break;
      }
    }
  }
}

/**
 * build({ from, to, events, settings, overrides, requests, config })
 *   events:    rows of the events table (Google Calendar copies and site entries)
 *   settings:  { series_id: row of series_settings }
 *   overrides: { key: value } from the overrides table
 *   requests:  rows of the requests table (pending and confirmed ones hold time)
 * Returns { home, config, days: Map(date -> day), trips, from, to }.
 */
export function build({ from, to, events = [], settings = {}, overrides = {}, requests = [], config }) {
  const home = findPlace(config.home);
  const start = addDays(from, -3); // so the first day knows where he woke up
  const dates = [];
  for (let d = start; d <= addDays(to, 1); d = addDays(d, 1)) dates.push(d);
  const byDate = new Map(dates.map((d) => [d, []]));
  const allDayNights = new Set(); // nights spent at a multi-day event

  // Calendar events by local start date; all-day events on every day they cover.
  const visitIds = new Set();
  for (const row of events) {
    const m = /visit:([a-z0-9]{6,})/i.exec(row.description || "");
    if (m) visitIds.add(m[1]);
    const ev = eventFromRow(row, settings[row.series_id || row.id], config, overrides);
    if (ev.kind === "allday") {
      if (ev.free && !ev.busy) continue;
      const first = localParts(ev.start).date;
      const last = localParts(ev.end - MIN).date;
      for (let d = first; d <= last; d = addDays(d, 1)) {
        const list = byDate.get(d);
        if (!list) continue;
        list.push({
          ...ev,
          day: d,
          firstDay: first,
          lastDay: last,
          start: localToUtc(d, parseHhmm(config.dayStartAway)),
          end: localToUtc(d, 22 * 60),
        });
        if (ev.busy && d < last) allDayNights.add(d);
      }
      continue;
    }
    const list = byDate.get(localParts(ev.start).date);
    if (list) list.push(ev);
  }

  // Visit requests that hold a time.
  for (const r of requests) {
    if (r.status !== "pending" && r.status !== "confirmed") continue;
    if (visitIds.has(r.id)) continue; // already copied onto the calendar
    const list = byDate.get(localParts(r.start_at).date);
    if (!list) continue;
    const place =
      Number.isFinite(r.lat) && Number.isFinite(r.lon) ? { name: `${r.city}, ${r.state}`, lat: r.lat, lon: r.lon } : null;
    list.push({
      kind: "request",
      key: `request:${r.id}`,
      request: r,
      status: r.status,
      start: r.start_at,
      end: r.end_at,
      title: `Visit: ${r.organization || r.name}`,
      place,
      startPlace: place,
      endPlace: place,
      visibility: r.status === "confirmed" ? "city" : "hidden", // confirmed visits show as Busy
      busy: true,
    });
  }

  // Regular trips (a monthly meeting out of town, the drive there, the hotel).
  const nights = new Map(); // date -> { place, name, trip }
  const travel = new Map(); // date -> [{ trip, leave, to, label }]
  const spans = []; // { from, to, stay, night }
  const trips = [];
  for (const t of config.trips || []) {
    const stayPlace = findPlace(t.stay && t.stay.place);
    const evPlace = findPlace(t.event && t.event.place);
    for (const anchor of anchorsBetween(start, to, t.anchor)) {
      // Months with no meeting (December, say) are off unless he turns one on.
      const noMeeting = (t.skipMonths || []).includes(Number(anchor.slice(5, 7)));
      const raw = overrides[`trip:${t.id}:${anchor}`] || (noMeeting ? "off" : "on");
      const option = t.options && t.options[raw] ? raw : null;
      const arrive = option ? t.options[option] : t.arrive;
      const details = parseDetails(overrides[`details:${t.id}:${anchor}`]);
      const occ = {
        id: t.id,
        label: t.label,
        anchor,
        state: raw === "off" ? "off" : option || "on",
        options: t.options || {},
        stay: t.stay || null,
        venue: details.venue || (t.venueChanges ? null : t.venue || null),
        venueChanges: !!t.venueChanges,
        speaker: details.speaker || null,
        topic: details.topic || null,
        fromCalendar: false,
      };
      trips.push(occ);
      if (occ.state === "off") continue;

      // The meeting itself: the calendar's event if there is one, else assumed.
      const list = byDate.get(anchor);
      const s = localToUtc(anchor, parseHhmm(t.event.start));
      const e = localToUtc(anchor, parseHhmm(t.event.end));
      const meta = {
        trip: occ,
        publicStart: t.event.publicStart ? localToUtc(anchor, parseHhmm(t.event.publicStart)) : null,
        publicEnd: t.event.publicEnd ? localToUtc(anchor, parseHhmm(t.event.publicEnd)) : null,
      };
      if (list) {
        const needle = (t.match || t.event.title || "").toLowerCase();
        const match = list.find((b) => b.kind === "event" && needle && b.title.toLowerCase().includes(needle));
        if (match) {
          const p = match.place || evPlace;
          // A venue the calendar names for this month counts as announced.
          if (!occ.venue && t.venueChanges && match.location) occ.venue = { name: match.location, address: "" };
          Object.assign(match, meta, {
            start: Math.min(match.start, s),
            end: Math.max(match.end, e),
            visibility:
              settings[match.series] && settings[match.series].visibility
                ? match.visibility
                : t.event.visibility || match.visibility,
            place: p,
            startPlace: p,
            endPlace: p,
            busy: !match.skipped,
          });
          occ.fromCalendar = true;
        } else if (t.event.assume) {
          list.push({
            kind: "assumed",
            key: `trip:${t.id}:${anchor}`,
            series: `trip:${t.id}`,
            start: s,
            end: e,
            title: t.event.title,
            place: evPlace,
            startPlace: evPlace,
            endPlace: evPlace,
            visibility: t.event.visibility || "city",
            busy: true,
            ...meta,
          });
        }
      }

      if (!stayPlace || !arrive) continue;
      const arriveDay = addDays(anchor, -arrive.daysBefore);
      for (let d = arriveDay; d < anchor; d = addDays(d, 1)) nights.set(d, { place: stayPlace, name: t.stay.name, trip: t.id });
      if (!travel.has(arriveDay)) travel.set(arriveDay, []);
      travel.get(arriveDay).push({ trip: occ, leave: parseHhmm(arrive.leave), to: stayPlace, label: `Drive to ${t.stay.place}` });
      spans.push({ from: arriveDay, to: anchor, stay: stayPlace, night: { place: stayPlace, name: t.stay.name, trip: t.id } });
    }
  }
  // On a trip's last day, stay over if another trip leaves from there next morning.
  for (const sp of spans) {
    const next = travel.get(addDays(sp.to, 1));
    if (next && next.some((x) => x.leave < 12 * 60) && !nights.has(sp.to)) nights.set(sp.to, sp.night);
  }

  // Nights he picked himself (stay:<date> = {"place":"City, ST","name":"Hotel"}).
  const stays = new Map();
  for (const [k, v] of Object.entries(overrides)) {
    const m = /^stay:(\d{4}-\d{2}-\d{2})$/.exec(k);
    if (!m) continue;
    try {
      const o = JSON.parse(v) || {};
      const p = findPlace(o.place);
      if (p) stays.set(m[1], { place: p, name: o.name ? String(o.name) : null });
    } catch {
      // ignore a bad value
    }
  }

  const days = new Map();
  let sleep = { place: home, name: null };
  for (const date of dates) {
    const dow = dayOfWeek(date);
    const blocks = byDate.get(date);
    const atHome = samePlace(sleep.place, home);
    const wake = {
      place: sleep.place,
      name: sleep.name,
      away: !atHome,
      from: parseHhmm(atHome ? config.dayStartHome : config.dayStartAway),
    };

    // Weekly holds (a standing evening, for example). Each can be opened per date.
    for (const h of config.holds || []) {
      if (h.dow !== dow) continue;
      if (h.nth && Math.ceil(Number(date.slice(8, 10)) / 7) !== h.nth) continue; // e.g. only the 4th Tuesday
      if ((h.skipMonths || []).includes(Number(date.slice(5, 7)))) continue;
      const hp = findPlace(h.place);
      const onTrip = spans.find(
        (sp) => date >= sp.from && date <= sp.to && hp && leg(hp, sp.stay).drive > config.overnightIfDriveOver,
      );
      const key = `hold:${h.id}:${date}`;
      const open = overrides[key] === "open";
      const hs = localToUtc(date, parseHhmm(h.from));
      const he = localToUtc(date, parseHhmm(h.to));
      if (h.absorb) {
        for (const b of blocks) {
          if (
            b.kind === "event" &&
            b.calendar === h.absorb.calendar &&
            (!h.absorb.title || b.title.toLowerCase() === h.absorb.title.toLowerCase()) &&
            b.start < he &&
            b.end > hs
          ) {
            b.absorbed = true;
            b.busy = false;
          }
        }
      }
      if (onTrip) continue;
      blocks.push({
        kind: "hold",
        key,
        holdId: h.id,
        start: hs,
        end: he,
        title: h.label,
        place: hp,
        startPlace: hp,
        endPlace: hp,
        visibility: "hidden",
        soft: true,
        open,
        busy: !open,
        // A visit that starts before this time may take its place (he'd skip it).
        yieldBefore: h.yieldBefore ? parseHhmm(h.yieldBefore) : null,
      });
    }

    // Trip departures: at the set time, or once that day's commitments elsewhere end.
    for (const tv of travel.get(date) || []) {
      let t = localToUtc(date, tv.leave);
      const before = blocks
        .filter((b) => b.busy && b.kind !== "travel" && b.kind !== "allday" && !samePlace(b.endPlace, tv.to))
        .sort((a, b) => a.end - b.end);
      const lastBusy = before[before.length - 1];
      if (lastBusy && lastBusy.end > t) t = lastBusy.end;
      const prior = before.filter((b) => b.end <= t);
      const fromPlace = (prior.length && prior[prior.length - 1].endPlace) || wake.place;
      const l = legLeaving(fromPlace, tv.to, t, config.lunch);
      blocks.push({
        kind: "travel",
        key: `travel:${tv.trip.id}:${tv.trip.anchor}`,
        trip: tv.trip,
        start: t,
        end: t + l.total * MIN,
        title: tv.label,
        place: tv.to,
        startPlace: fromPlace,
        endPlace: tv.to,
        leg: l,
        visibility: "hidden",
        busy: true,
      });
    }

    blocks.sort((a, b) => a.start - b.start || a.end - b.end);
    markClashes(blocks, config.lunch);

    // A night he picked: drive there once the day's last commitment elsewhere ends.
    const stay = stays.get(date);
    if (stay) {
      const prior = blocks
        .filter((b) => b.busy && !b.clash && b.kind !== "allday" && b.endPlace)
        .sort((a, b) => a.end - b.end);
      const last = prior[prior.length - 1];
      if (last && !samePlace(last.endPlace, stay.place)) {
        const l = legLeaving(last.endPlace, stay.place, last.end, config.lunch);
        blocks.push({
          kind: "travel",
          key: `stay:${date}`,
          start: last.end,
          end: last.end + l.total * MIN,
          title: `Drive to ${stay.place.name}`,
          place: stay.place,
          startPlace: last.endPlace,
          endPlace: stay.place,
          leg: l,
          visibility: "hidden",
          busy: true,
        });
        blocks.sort((a, b) => a.start - b.start || a.end - b.end);
      }
    }
    const busy = blocks.filter((b) => b.busy);
    const fullDay = busy.find((b) => b.kind === "allday") || null;

    // Where he sleeps tonight.
    const night = stay || nights.get(date);
    if (night) {
      sleep = { place: night.place, name: night.name };
    } else if (fullDay && allDayNights.has(date) && fullDay.place) {
      sleep = { place: fullDay.place, name: null };
    } else {
      const last = busy.filter((b) => b.endPlace && b.kind !== "allday").sort((a, b) => a.end - b.end).pop();
      if (
        last &&
        minutesOf(last.end) >= parseHhmm(config.overnightAfter) &&
        leg(last.endPlace, home).drive > config.overnightIfDriveOver
      ) {
        sleep = { place: last.endPlace, name: null };
      } else {
        sleep = { place: home, name: null };
      }
    }

    // Saturdays take visits only as part of a trip or an event: when he wakes up
    // away from home, sleeps away that night, or has a public event out of town.
    const onTrip =
      wake.away ||
      !samePlace(sleep.place, home) ||
      busy.some((b) => b.visibility === "public" && b.kind !== "allday" && b.place && !samePlace(b.place, home));

    // Dates he's off (config.offDays: [{ from, to, note }]) take no visits.
    const off = (config.offDays || []).find((o) => date >= o.from && date <= o.to) || null;
    // Optional stops he'd make if a visit takes him that way (a weekly coffee, say).
    // They never block anything; they only make nearby visits that day look cheaper.
    const anchors = off
      ? []
      : (config.anchors || [])
          .filter((a) => a.dow === dow && findPlace(a.place))
          .map((a) => ({
            id: a.id,
            label: a.label || a.id,
            start: localToUtc(date, parseHhmm(a.from)),
            end: localToUtc(date, parseHhmm(a.to)),
            place: findPlace(a.place),
          }));

    days.set(date, {
      date,
      dow,
      // Sundays are closed.
      closed:
        !!off || (config.closedDays || []).includes(dow) || ((config.tripOnlyDays || []).includes(dow) && !onTrip),
      closedKind: off ? "off" : (config.closedDays || []).includes(dow) ? "closed" : "tripOnly",
      offNote: off ? off.note || null : null,
      anchors,
      fullDay,
      wake,
      sleep: { ...sleep, tripNight: !!night },
      blocks,
      busy,
    });
  }

  return { home, config, days, trips, from, to };
}

/**
 * Checks a visit of config.meetingMinutes starting at `startMin` (minutes after
 * midnight, Central) on `date` at `place` (a town, or null if unknown).
 * Returns { status: "open" | "tight" | "busy" | "closed" | "past", reason, legIn, legOut }.
 */
export function evaluate(sched, date, startMin, place, now = Date.now()) {
  const { config, home } = sched;
  const day = sched.days.get(date);
  if (!day || day.closed) return { status: "closed", reason: { kind: day ? day.closedKind : "closed" }, offNote: day ? day.offNote : null };
  const s = localToUtc(date, startMin);
  const e = s + config.meetingMinutes * MIN;
  if (s < now + config.minNoticeHours * 60 * MIN) return { status: "past" };
  if (s > now + config.bookAheadDays * 24 * 60 * MIN) return { status: "closed", reason: { kind: "ahead" } };
  if (day.fullDay) return { status: "busy", reason: { kind: "busy", block: day.fullDay } };

  // Holds that give way to a visit starting early enough (he'd skip that lunch).
  const busy = day.busy.filter((b) => !(b.yieldBefore != null && startMin < b.yieldBefore));
  const clash = busy.find((b) => b.start < e && b.end > s);
  if (clash) return { status: "busy", reason: { kind: "busy", block: clash } };

  const prev = busy.filter((b) => b.end <= s).pop();
  const fromPlace = prev ? prev.endPlace : day.wake.place;
  const fromTime = prev ? prev.end : localToUtc(date, day.wake.from);
  const legIn = legArriving(fromPlace, place, s, config.lunch);
  const earliest = fromTime + legIn.total * MIN;
  const next = busy.find((b) => b.start >= e);
  const legOut = next ? legArriving(place, next.startPlace, next.start, config.lunch) : null;
  const latestEnd = next ? next.start - legOut.total * MIN : null;

  // No room for even an hour between getting there and leaving: out of reach.
  if (latestEnd != null && latestEnd - Math.max(earliest, s) < 60 * MIN) {
    return { status: "busy", reason: { kind: "far", block: next } };
  }
  if (earliest > s) {
    // More than two hours short isn't "tight", it's out of reach that day.
    if (earliest - s > TIGHT_LIMIT * MIN) return { status: "busy", reason: { kind: "far", block: prev || null } };
    return { status: "tight", reason: { kind: "before", block: prev || null, earliest, leg: legIn }, legIn };
  }
  if (next) {
    if (e > latestEnd) {
      return { status: "tight", reason: { kind: "after", block: next, latestEnd, leg: legOut }, legIn, legOut };
    }
    return { status: "open", legIn, legOut, fromPlace, toPlace: next.startPlace };
  }

  // Last commitment of the day: can he still reach his hotel, or start tomorrow on time?
  if (day.sleep.tripNight) {
    const legOut = legLeaving(place, day.sleep.place, e, config.lunch);
    if (e + legOut.total * MIN > localToUtc(date, parseHhmm(config.dayEndAway))) {
      return { status: "tight", reason: { kind: "night", leg: legOut }, legIn, legOut };
    }
    return { status: "open", legIn, legOut, fromPlace, toPlace: day.sleep.place };
  }
  const staysOver =
    minutesOf(e) >= parseHhmm(config.overnightAfter) && leg(place, home).drive > config.overnightIfDriveOver;
  const nd = sched.days.get(addDays(date, 1));
  const first = nd && nd.busy[0];
  if (first && first.kind !== "allday") {
    const sleepAt = staysOver ? place : home;
    const leaveAt = localToUtc(nd.date, parseHhmm(staysOver ? config.dayStartAway : config.dayStartHome));
    const l = legArriving(sleepAt, first.startPlace, first.start, config.lunch);
    if (leaveAt + l.total * MIN > first.start) {
      return { status: "tight", reason: { kind: "morning", block: first, leg: l }, legIn };
    }
  }
  return { status: "open", legIn, fromPlace, toPlace: home };
}

// Every start time for a day, with its status.
export function slotsFor(sched, date, place, now = Date.now()) {
  const { config } = sched;
  const out = [];
  for (let m = parseHhmm(config.firstStart); m <= parseHhmm(config.lastStart); m += config.slotStep) {
    out.push({ minutes: m, ...evaluate(sched, date, m, place, now) });
  }
  return out;
}

export { clock, duration };
