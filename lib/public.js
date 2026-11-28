// What the public may see: the calendar, open times, and travel alerts.
// Nothing here returns a private title, location, description or hotel.

import { leg } from "./travel.js";
import { evaluate, slotsFor, alertText } from "./schedule.js";
import { clock, clockFromMinutes, duration, hhmm, addDays } from "./time.js";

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
