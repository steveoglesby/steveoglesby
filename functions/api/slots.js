// GET /api/slots?date=YYYY-MM-DD&city=Tyler, TX — start times for a visit that day.
// GET /api/slots?from=...&to=...&city=... — how many open times each day has.
import { handle, json, InputError } from "../../lib/respond.js";
import { range } from "../../lib/dates.js";
import { isDate, addDays } from "../../lib/time.js";
import { findPlace } from "../../lib/places.js";
import { loadSchedule } from "../../lib/db.js";
import { publicSlots, publicDays } from "../../lib/public.js";

export const onRequestGet = ({ request, env }) =>
  handle(async () => {
    const url = new URL(request.url);
    const cityText = (url.searchParams.get("city") || "").slice(0, 80);
    const place = findPlace(cityText);
    const date = url.searchParams.get("date");
    if (date) {
      if (!isDate(date)) throw new InputError("Dates look like 2026-12-08.");
      const { sched } = await loadSchedule(env.DB, date, addDays(date, 1));
      return json({ date, place: place ? place.name : null, known: !!place, slots: publicSlots(sched, date, place) });
    }
    const { from, to } = range(url, { defaultDays: 42, maxDays: 62 });
    const { sched } = await loadSchedule(env.DB, from, to);
    return json({ from, to, place: place ? place.name : null, known: !!place, days: publicDays(sched, from, to, place) });
  });
