// GET /api/slots?date=YYYY-MM-DD&city=Tyler, TX — start times for a visit that day.
//   With &time=HH:MM — whether that one time works, why not, and nearby times that do.
// GET /api/slots?from=...&to=...&city=... — how many open times each day has.
import { handle, json, InputError } from "../../lib/respond.js";
import { range } from "../../lib/dates.js";
import { isDate, addDays, parseHhmm } from "../../lib/time.js";
import { findPlace } from "../../lib/places.js";
import { loadSchedule } from "../../lib/db.js";
import { publicSlots, publicDays, checkSlot, alternatives, suggestedDays } from "../../lib/public.js";

const NEAR = 14; // days either side searched for times that work

export const onRequestGet = ({ request, env }) =>
  handle(async () => {
    const url = new URL(request.url);
    const cityText = (url.searchParams.get("city") || "").slice(0, 80);
    const place = findPlace(cityText);
    const date = url.searchParams.get("date");
    if (date) {
      if (!isDate(date)) throw new InputError("Dates look like 2026-12-08.");
      const { sched } = await loadSchedule(env.DB, addDays(date, -NEAR), addDays(date, NEAR + 1));
      const base = { date, place: place ? place.name : null, known: !!place };
      const time = url.searchParams.get("time");
      if (time != null) {
        const minutes = parseHhmm(time);
        if (minutes == null) throw new InputError("Times look like 09:30.");
        return json({ ...base, time, ...checkSlot(sched, date, minutes, place) });
      }
      const slots = publicSlots(sched, date, place);
      const none = !slots.some((s) => s.status === "open");
      return json({
        ...base,
        slots,
        // A day with nothing open: the nearest days that have something, around mid-morning.
        alternatives: none ? alternatives(sched, date, parseHhmm("10:00"), place) : [],
      });
    }
    const { from, to } = range(url, { defaultDays: 42, maxDays: 62 });
    const { sched } = await loadSchedule(env.DB, from, to);
    return json({
      from,
      to,
      place: place ? place.name : null,
      known: !!place,
      days: publicDays(sched, from, to, place),
      suggested: suggestedDays(sched, from, to, place),
    });
  });
