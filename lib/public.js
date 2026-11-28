// What the public may see: the calendar, open times, and travel alerts.
// Nothing here returns a private title, location, description or hotel.

import { leg } from "./travel.js";
import { evaluate, slotsFor, alertText } from "./schedule.js";
import { clock, clockFromMinutes, duration, hhmm, addDays, MIN } from "./time.js";
import { privateAgenda } from "./agenda.js";
import { findPlace } from "./places.js";

function timeRange(start, end) {
  return `${clock(start)} to ${clock(end)}`;
}

function driveNote(home, place) {
  if (!place || place.name === home.name) return null;
  const l = leg(home, place);
  if (!l.estimated || !l.total) return null;
  return `About ${duration(l.total)} from ${home.name.replace(/, TX$/, "")}`;
}

function publicLocation(b) {
  if (b.trip) {
    if (b.trip.venue) return [b.trip.venue.name, b.trip.venue.address].filter(Boolean).join(", ");
    if (b.trip.venueChanges) return "Venue to be announced";
  }
  return b.publicLocation || b.location || (b.place ? b.place.name : null);
}

function phoneText(e164) {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
}

// Drives of an hour or more, as "On the road" with a number to call. Only the
// time shows, never where he's going. Off unless config.road has a phone.
function roadItems(sched, from, to) {
  const road = sched.config && sched.config.road;
  if (!road || typeof road.phone !== "string" || !/^\+\d{8,15}$/.test(road.phone)) return [];
  const min = Number(road.minMinutes) || 60;
  const out = [];
  const add = (date, start, end) =>
    out.push({
      date,
      endDate: null,
      allDay: false,
      time: start == null ? null : timeRange(start, end),
      sort: start == null ? 1 : start,
      public: true,
      road: true,
      title: "On the road",
      area: null,
      location: null,
      speaker: null,
      topic: null,
      speakers: false,
      recurring: false,
      note: road.note ? String(road.note) : null,
      phone: road.phone,
      phoneText: phoneText(road.phone),
      link: null,
      label: null,
      tentative: false,
      drive: null,
    });
  for (const day of privateAgenda(sched, from, to)) {
    let at = day.wake.place; // null once a place isn't known: then no guessing
    let lastEnd = null;
    let partDay = false;
    for (const it of day.items) {
      if (it.clash || it.skipped || it.absorbed) continue;
      const l = it.leg;
      if (l && l.late) continue;
      if (l && l.total) {
        if (!l.estimated) at = null;
        else {
          if (l.total >= min) {
            if (it.kind === "travel") add(day.date, it.start, it.end);
            else if (l.flexible) partDay = true; // a whole-day trip: he drives some time that day
            else add(day.date, it.start - l.total * MIN, it.start);
          }
          if (l.to) at = l.to;
        }
      }
      if (it.busy && it.kind !== "allday") lastEnd = Math.max(lastEnd || 0, it.end);
    }
    // The drive home (or on to the night's stop) after the day's last item.
    if (at && day.sleep.place && at !== day.sleep.place) {
      const a = findPlace(at);
      const b = findPlace(day.sleep.place);
      const l = a && b ? leg(a, b) : null;
      if (l && l.estimated && l.total >= min) {
        if (lastEnd) add(day.date, lastEnd, lastEnd + l.total * MIN);
        else partDay = true;
      }
    }
    if (partDay) add(day.date, null, null);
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
      if (!["event", "assumed", "allday", "request"].includes(b.kind)) continue;
      if (b.skipped || b.absorbed) continue;
      if (b.visibility !== "public" && b.visibility !== "city") continue;
      if (b.kind === "request" && b.status !== "confirmed") continue;
      // Something he can't make (a trip, a drive, a whole-day entry is in the way) stays off.
      if (b.clash) continue;
      if (b.kind === "allday") {
        if (seen.has(b.key)) continue;
        seen.add(b.key);
      }
      const isPublic = b.visibility === "public";
      const start = b.publicStart || b.start;
      const end = b.publicEnd || b.end;
      items.push({
        date: b.kind === "allday" ? b.firstDay : date,
        endDate: b.kind === "allday" && b.lastDay !== b.firstDay ? b.lastDay : null,
        allDay: b.kind === "allday",
        time: b.kind === "allday" ? null : timeRange(start, end),
        sort: b.kind === "allday" ? 0 : start,
        public: isPublic,
        title: isPublic ? b.publicTitle || b.title : b.publicTitle || "Private meeting",
        area: b.place ? b.place.name : null,
        location: isPublic ? publicLocation(b) : null,
        speaker: isPublic ? (b.trip ? b.trip.speaker : b.speaker) || null : null,
        topic: isPublic ? (b.trip ? b.trip.topic : b.topic) || null : null,
        speakers: isPublic && !!(b.trip || b.speakers),
        recurring: !!b.trip || (!!b.series && b.series !== b.key),
        note: isPublic ? b.publicNote || (b.showDesc ? b.description : null) : null,
        link: isPublic && b.publicLink ? b.publicLink : null,
        label: b.label || null,
        tentative: !!b.tentative,
        drive: driveNote(sched.home, b.place),
      });
    }
  }
  items.push(...roadItems(sched, from, to));
  items.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.sort - b.sort));
  return items.map(({ sort, ...rest }) => rest);
}

function publicStatus(status) {
  return status === "open" || status === "tight" || status === "past" ? status : "unavailable";
}

export function publicSlots(sched, date, place, now = Date.now()) {
  return slotsFor(sched, date, place, now).map((s) => ({
    time: hhmm(s.minutes),
    label: clockFromMinutes(s.minutes),
    status: publicStatus(s.status),
    alert: s.status === "tight" ? alertText(s, place) : null,
    drive: s.legIn && s.legIn.total ? duration(s.legIn.total) : null,
  }));
}

export function publicDays(sched, from, to, place, now = Date.now()) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const slots = slotsFor(sched, d, place, now);
    out.push({
      date: d,
      open: slots.filter((s) => s.status === "open").length,
      tight: slots.filter((s) => s.status === "tight").length,
    });
  }
  return out;
}

export function checkSlot(sched, date, minutes, place, now = Date.now()) {
  const r = evaluate(sched, date, minutes, place, now);
  return { ...r, alert: r.status === "tight" ? alertText(r, place) : null };
}
