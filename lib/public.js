// What the public may see: the calendar, open times, and why a time won't work.
// Nothing here returns a private title, town, location, description, hotel or
// drive. Public events show in full; everything else he's doing, travel
// included, shows only as "Busy".

import { leg, legLeaving } from "./travel.js";
import { evaluate, slotsFor } from "./schedule.js";
import { clock, clockFromMinutes, hhmm, addDays, MIN, localToUtc } from "./time.js";
import { privateAgenda } from "./agenda.js";
import { findPlace } from "./places.js";

const BUSY_GAP = 15 * MIN; // busy stretches this close together read as one
const DRIVE_ALONE = 60; // minutes: a drive shows on its own once it's this long
const BUSY_SHORTEST = 30 * MIN; // shorter leftovers don't show

function timeRange(start, end) {
  return `${clock(start)} to ${clock(end)}`;
}

function publicLocation(b) {
  if (b.trip) {
    if (b.trip.venue) return [b.trip.venue.name, b.trip.venue.address].filter(Boolean).join(", ");
    if (b.trip.venueChanges) return "Venue to be announced";
  }
  return b.publicLocation || b.location || (b.place ? b.place.name : null);
}

// "city" is the stored name for "Busy, no details".
const showsBusy = (visibility) => visibility === "city";

function mergeRanges(ranges, gap) {
  const out = [];
  for (const [a, b] of ranges.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + gap) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

function subtract(ranges, cuts) {
  let out = ranges;
  for (const [c, d] of cuts) {
    const next = [];
    for (const [a, b] of out) {
      if (d <= a || c >= b) next.push([a, b]);
      else {
        if (c > a) next.push([a, c]);
        if (d < b) next.push([d, b]);
      }
    }
    out = next;
  }
  return out;
}

function busyRow(date, start, end, endDate = null) {
  return {
    date,
    endDate,
    allDay: start == null,
    time: start == null ? null : timeRange(start, end),
    sort: start == null ? 0 : start,
    public: false,
    busy: true,
    title: "Busy",
    area: null,
    location: null,
    speaker: null,
    topic: null,
    speakers: false,
    recurring: false,
    note: null,
    link: null,
    label: null,
    tentative: false,
  };
}

// Appointments and the drives around them, merged into plain "Busy" stretches.
function busyItems(sched, from, to) {
  const out = [];
  const wholeDays = new Set();
  const seen = new Set();
  for (const [date, day] of sched.days) {
    if (date < from || date > to) continue;
    for (const b of day.blocks) {
      if (b.kind !== "allday" || !b.busy || b.skipped || b.absorbed || b.clash || !showsBusy(b.visibility)) continue;
      wholeDays.add(date);
      if (seen.has(b.key)) continue;
      seen.add(b.key);
      out.push(busyRow(b.firstDay, null, null, b.lastDay !== b.firstDay ? b.lastDay : null));
    }
  }
  for (const day of privateAgenda(sched, from, to)) {
    if (wholeDays.has(day.date)) continue;
    const appts = [];
    const drives = [];
    const publicTimes = [];
    let at = day.wake.place; // null once a place isn't known: then no guessing
    let lastEnd = null;
    for (const it of day.items) {
      if (it.clash || it.skipped || it.absorbed) continue;
      const l = it.leg;
      if (l && l.late) continue;
      if (l && l.total) {
        if (!l.estimated) at = null;
        else {
          if (it.kind === "travel") drives.push([it.start, it.end]);
          else if (!l.flexible) drives.push([it.start - l.total * MIN, it.start]);
          if (l.to) at = l.to;
        }
      }
      if (!it.busy || it.kind === "allday" || it.kind === "travel") continue;
      lastEnd = Math.max(lastEnd || 0, it.end);
      if (it.visibility === "public") publicTimes.push([it.start, it.end]);
      else if (showsBusy(it.visibility)) appts.push([it.start, it.end]);
    }
    // The drive home (or on to the night's stop) after the day's last item.
    if (at && lastEnd && day.sleep.place && at !== day.sleep.place) {
      const a = findPlace(at);
      const b = findPlace(day.sleep.place);
      const l = a && b ? legLeaving(a, b, lastEnd, sched.config.lunch) : null;
      if (l && l.estimated && l.total) drives.push([lastEnd, lastEnd + l.total * MIN]);
    }
    const near = ([a, b]) => appts.some(([c, d]) => a <= d + BUSY_GAP && b >= c - BUSY_GAP);
    const kept = drives.filter((r) => r[1] - r[0] >= DRIVE_ALONE * MIN || near(r));
    const ranges = subtract(mergeRanges([...appts, ...kept], BUSY_GAP), publicTimes);
    for (const [a, b] of ranges) if (b - a >= BUSY_SHORTEST) out.push(busyRow(day.date, a, b));
  }
  return out;
}

// Calendar items for [from, to]. Multi-day entries appear once.
export function publicCalendar(sched, from, to) {
  const items = [];
  const seen = new Set();
  for (const [date, day] of sched.days) {
    if (date < from || date > to) continue;
    for (const b of day.blocks) {
      if (!["event", "assumed", "allday"].includes(b.kind)) continue;
      if (b.skipped || b.absorbed) continue;
      if (b.visibility !== "public") continue;
      // Something he can't make (a trip, a drive, a whole-day entry is in the way) stays off.
      if (b.clash) continue;
      if (b.kind === "allday") {
        if (seen.has(b.key)) continue;
        seen.add(b.key);
      }
      const start = b.publicStart || b.start;
      const end = b.publicEnd || b.end;
      items.push({
        date: b.kind === "allday" ? b.firstDay : date,
        endDate: b.kind === "allday" && b.lastDay !== b.firstDay ? b.lastDay : null,
        allDay: b.kind === "allday",
        time: b.kind === "allday" ? null : timeRange(start, end),
        sort: b.kind === "allday" ? 0 : start,
        public: true,
        busy: false,
        title: b.publicTitle || b.title,
        area: b.place ? b.place.name : null,
        location: publicLocation(b),
        speaker: (b.trip ? b.trip.speaker : b.speaker) || null,
        topic: (b.trip ? b.trip.topic : b.topic) || null,
        speakers: !!(b.trip || b.speakers),
        recurring: !!b.trip || (!!b.series && b.series !== b.key),
        note: b.publicNote || (b.showDesc ? b.description : null),
        link: b.publicLink || null,
        label: b.label || null,
        tentative: !!b.tentative,
      });
    }
  }
  items.push(...busyItems(sched, from, to));
  items.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.sort - b.sort));
  return items.map(({ sort, ...rest }) => rest);
}

// Why a time won't work, in plain words that say nothing about where he is or why.
export function whyNot(result, startMin, place, sched) {
  const where = place ? place.name : "your town";
  const r = result.reason || {};
  const start = clockFromMinutes(startMin);
  const hours = Math.round(sched.config.meetingMinutes / 60);
  const visit = hours === 1 ? "A one-hour visit" : `A ${["", "", "two", "three", "four"][hours] || hours}-hour visit`;
  switch (result.status) {
    case "open":
      return null;
    case "past":
      return `That's too soon. Steve needs at least ${Math.round(sched.config.minNoticeHours / 24)} days' notice.`;
    case "closed":
      if (r.kind === "ahead") return "That's further out than Steve schedules visits.";
      if (r.kind === "tripOnly") return "Steve doesn't usually schedule visits on Saturdays.";
      if (r.kind === "off") return (result.offNote || "Steve isn't scheduling visits then.");
      return "Steve doesn't schedule visits on Sundays.";
    case "tight":
      if (r.kind === "before") return `Steve can't reach ${where} by ${start} that day. The earliest he could be there is about ${clock(r.earliest)}.`;
      if (r.kind === "after") return `${visit} starting at ${start} runs too long. Steve would need to leave ${where} by ${clock(r.latestEnd)}.`;
      if (r.kind === "morning") return `${visit} starting at ${start} would end too late for Steve's early start the next morning.`;
      if (r.kind === "night") return `${visit} starting at ${start} would end too late for Steve's drive that evening.`;
      return `Steve can't fit the drive to ${where} around a visit at ${start}.`;
    default:
      if (r.kind === "far") return `Steve can't fit the drive to ${where} around his other commitments at ${start}.`;
      return `Steve is busy at ${start} that day.`;
  }
}

// The open times nearest a time that won't work: that day first, then nearby days.
export function alternatives(sched, date, startMin, place, now = Date.now(), n = 3) {
  const nearest = (d) =>
    slotsFor(sched, d, place, now)
      .filter((s) => s.status === "open")
      .sort((a, b) => Math.abs(a.minutes - startMin) - Math.abs(b.minutes - startMin) || a.minutes - b.minutes);
  const found = nearest(date)
    .slice(0, 2)
    .map((s) => ({ date, minutes: s.minutes }));
  for (let k = 1; k <= 14 && found.length < n; k++) {
    for (const d of [addDays(date, k), addDays(date, -k)]) {
      if (found.length >= n) break;
      if (!sched.days.has(d)) continue;
      const [best] = nearest(d);
      if (best) found.push({ date: d, minutes: best.minutes });
    }
  }
  return found
    // The same day first, then the other days in order.
    .sort((a, b) => (a.date === date) !== (b.date === date) ? (a.date === date ? -1 : 1) : a.date < b.date ? -1 : a.date > b.date ? 1 : a.minutes - b.minutes)
    .map((s) => ({ date: s.date, time: hhmm(s.minutes), label: clockFromMinutes(s.minutes) }));
}

// Extra driving a visit adds to his day, against going straight from where he'd
// be to where he goes next.
function extraDrive(fromPlace, toPlace, place, there) {
  if (!fromPlace || !toPlace) return there * 2;
  const on = leg(place, toPlace);
  const direct = leg(fromPlace, toPlace);
  // Where he goes next isn't known: count it as there and back.
  if (!on.estimated || !direct.estimated) return there * 2;
  return there + on.total - direct.total;
}

// Minutes of driving a visit adds to his day. On a day with an optional stop
// he'd like to make (an anchor), a visit after it counts from the stop, as if
// the trip there were already planned.
function addedDrive(r, place, day, startUtc) {
  // Lunch isn't extra driving: he'd eat that day anyway.
  const there = r.legIn ? r.legIn.total - (r.legIn.lunch || 0) : r.fromPlace ? leg(r.fromPlace, place).total : 0;
  let best = extraDrive(r.fromPlace, r.toPlace, place, there);
  for (const a of (day && day.anchors) || []) {
    const fromA = leg(a.place, place);
    if (!fromA.estimated || a.end + fromA.total * MIN > startUtc) continue;
    if (day.busy.some((b) => b.end > a.start && b.start < startUtc)) continue;
    best = Math.min(best, extraDrive(a.place, r.toPlace, place, fromA.total));
  }
  return best;
}

function runLabel(a, b) {
  if (a === b) return clockFromMinutes(a);
  const [x, y] = [clockFromMinutes(a), clockFromMinutes(b)];
  const same = x.slice(-2) === y.slice(-2);
  return `${same ? x.slice(0, -3) : x} to ${y}`;
}

// The days that suit both the visitor and his route best: the least extra
// driving first (in 15-minute bands), sooner on a tie. Each comes with the
// start times that work that day.
export function suggestedDays(sched, from, to, place, now = Date.now(), n = 4) {
  const step = sched.config.slotStep;
  const picks = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const open = slotsFor(sched, d, place, now)
      .filter((s) => s.status === "open")
      .map((s) => ({
        minutes: s.minutes,
        band: Math.round(addedDrive(s, place, sched.days.get(d), localToUtc(d, s.minutes)) / 15),
      }));
    if (!open.length) continue;
    const band = Math.min(...open.map((s) => s.band));
    const runs = [];
    for (const s of open.filter((x) => x.band === band)) {
      const last = runs[runs.length - 1];
      if (last && s.minutes === last[1] + step) last[1] = s.minutes;
      else runs.push([s.minutes, s.minutes]);
    }
    picks.push({ date: d, band, first: runs[0][0], times: runs.slice(0, 2).map(([a, b]) => runLabel(a, b)).join(" or ") });
  }
  picks.sort((a, b) => a.band - b.band || (a.date < b.date ? -1 : 1));
  // Days within about 90 minutes' extra driving of the best one, topped up
  // with the soonest days within three hours of it so there are a few to choose from.
  const best = picks.length ? picks[0].band : 0;
  const good = picks.filter((p) => p.band <= best + 6).slice(0, n);
  const rest = picks.filter((p) => !good.includes(p) && p.band <= best + 12).sort((a, b) => (a.date < b.date ? -1 : 1));
  return [...good, ...rest.slice(0, Math.max(0, 3 - good.length))]
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((p) => ({ date: p.date, time: hhmm(p.first), times: p.times }));
}

export function publicSlots(sched, date, place, now = Date.now()) {
  return slotsFor(sched, date, place, now).map((s) => ({
    time: hhmm(s.minutes),
    label: clockFromMinutes(s.minutes),
    status: s.status === "open" ? "open" : "no",
  }));
}

export function publicDays(sched, from, to, place, now = Date.now()) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const slots = slotsFor(sched, d, place, now);
    out.push({
      date: d,
      open: slots.filter((s) => s.status === "open").length,
      closed: slots.every((s) => s.status === "closed" || s.status === "past"),
    });
  }
  return out;
}

// One time checked for the visit form and the request endpoint.
export function checkSlot(sched, date, minutes, place, now = Date.now()) {
  const r = evaluate(sched, date, minutes, place, now);
  const ok = r.status === "open";
  return {
    status: ok ? "open" : "no",
    message: ok ? null : whyNot(r, minutes, place, sched),
    alternatives: ok ? [] : alternatives(sched, date, minutes, place, now),
  };
}
