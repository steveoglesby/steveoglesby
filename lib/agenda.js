// Steve's private view: every block with its drive, leave-by time and what to bring.

import { leg, legArriving } from "./travel.js";
import { clock, duration, localToUtc, MIN } from "./time.js";

function placeName(p) {
  return p ? p.name : null;
}

function legInfo(l, from, to) {
  return {
    from: placeName(from),
    to: placeName(to),
    miles: l.miles,
    drive: l.drive,
    pad: l.pad,
    total: l.total,
    estimated: l.estimated,
    lunch: l.lunch || 0,
    text: l.total ? `${duration(l.total)} incl. ${l.pad} min pad${l.lunch ? ` and ${l.lunch} min for lunch` : ""}${l.miles ? `, about ${l.miles} mi` : ""}` : null,
  };
}

export function privateAgenda(sched, from, to, { bring = [], done = [] } = {}) {
  const seriesItems = new Map();
  const eventItems = new Map();
  for (const it of bring) {
    const map = it.scope === "series" ? seriesItems : eventItems;
    if (!map.has(it.ref)) map.set(it.ref, []);
    map.get(it.ref).push(it);
  }
  const doneSet = new Set(done.map((d) => `${d.event_key}|${d.item_id}`));

  const days = [];
  for (const [date, day] of sched.days) {
    if (date < from || date > to) continue;
    let at = day.wake.place;
    let free = localToUtc(date, day.wake.from);
    const items = [];
    for (const b of day.blocks) {
      const item = {
        key: b.key,
        kind: b.kind,
        series: b.series || null,
        title: b.title,
        start: b.start,
        end: b.end,
        time: b.kind === "allday" ? "All day" : `${clock(b.start)} to ${clock(b.end)}`,
        firstDay: b.firstDay || null,
        lastDay: b.lastDay || null,
        publicTitle: b.publicTitle || null,
        editable: b.calendar === "site",
        publicTime: b.publicStart ? `${clock(b.publicStart)} to ${clock(b.publicEnd)}` : null,
        place: placeName(b.place),
        location: b.location || null,
        description: b.description || null,
        calendar: b.calendar || null,
        visibility: b.visibility,
        busy: !!b.busy,
        skipped: !!b.skipped,
        absorbed: !!b.absorbed,
        tentative: !!b.tentative,
        label: b.label || null,
        speakers: !!b.speakers,
        info: b.trip ? null : { speaker: b.speaker || null, topic: b.topic || null, note: b.privateNote || null },
        hold: b.kind === "hold" ? { id: b.holdId, open: !!b.open } : null,
        trip: b.trip
          ? {
              id: b.trip.id,
              anchor: b.trip.anchor,
              state: b.trip.state,
              venue: b.trip.venue,
              venueChanges: b.trip.venueChanges,
              speaker: b.trip.speaker,
              topic: b.trip.topic,
            }
          : null,
        request: b.request || null,
        clash: null,
        bring: [],
        leg: null,
      };
      const clash = b.clash || null;
      if (clash) item.clash = clash.title;
      if (b.series && seriesItems.has(b.series)) {
        for (const it of seriesItems.get(b.series)) item.bring.push({ id: it.id, text: it.text, scope: "series", done: doneSet.has(`${b.key}|${it.id}`) });
      }
      if (eventItems.has(b.key)) {
        for (const it of eventItems.get(b.key)) item.bring.push({ id: it.id, text: it.text, scope: "event", done: doneSet.has(`${b.key}|${it.id}`) });
      }
      if (b.kind === "travel") {
        item.leg = { ...legInfo(b.leg, b.startPlace, b.endPlace), leaveBy: clock(b.start), late: false };
        at = b.endPlace;
        free = b.end;
      } else if (clash) {
        // Shown, but the route plans around it.
      } else if (b.busy && b.kind !== "allday") {
        const l = legArriving(at, b.startPlace, b.start, sched.config.lunch);
        if (l.total) {
          item.leg = {
            ...legInfo(l, at, b.startPlace),
            leaveBy: clock(b.start - l.total * MIN),
            late: free + l.total * MIN > b.start,
          };
        } else if (free > b.start) {
          item.leg = { late: true, overlap: true };
        }
        // A block he can't reach is probably one he'll skip; plan the rest without it.
        if (!(item.leg && item.leg.late)) {
          if (b.endPlace) at = b.endPlace;
          free = Math.max(free, b.end);
        }
      } else if (b.busy && b.kind === "allday" && b.place && at && at.name !== b.place.name) {
        const l = leg(at, b.place);
        item.leg = { ...legInfo(l, at, b.place), leaveBy: null, late: false, flexible: true };
        at = b.place;
      }
      items.push(item);
    }
    days.push({
      date,
      dow: day.dow,
      closed: day.closed,
      wake: { place: placeName(day.wake.place), name: day.wake.name, away: day.wake.away },
      sleep: { place: placeName(day.sleep.place), name: day.sleep.name },
      items,
    });
  }
  return days;
}
