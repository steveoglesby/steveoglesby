// GET /private/api/agenda?from&to — Steve's full schedule with legs and what to bring.
import { handle, json } from "../../../lib/respond.js";
import { range } from "../../../lib/dates.js";
import { loadSchedule, lastSync } from "../../../lib/db.js";
import { privateAgenda } from "../../../lib/agenda.js";

export const onRequestGet = ({ request, env }) =>
  handle(async () => {
    const { from, to } = range(new URL(request.url), { defaultDays: 21, maxDays: 125 });
    const db = env.DB;
    const { sched, settings } = await loadSchedule(db, from, to);
    const [bring, done, kits, pending] = await db.batch([
      db.prepare("SELECT id, scope, ref, text FROM bring_items ORDER BY id"),
      db.prepare("SELECT event_key, item_id FROM bring_done"),
      db.prepare("SELECT id, name, items FROM kits ORDER BY name"),
      db.prepare("SELECT * FROM requests WHERE status = 'pending' AND end_at > ?1 ORDER BY start_at").bind(Date.now()),
    ]);
    return json({
      from,
      to,
      updated: await lastSync(db),
      home: sched.home.name,
      days: privateAgenda(sched, from, to, { bring: bring.results, done: done.results }),
      trips: sched.trips.filter((t) => t.anchor >= from && t.anchor <= to),
      holds: (sched.config.holds || []).map((h) => ({ id: h.id, label: h.label, dow: h.dow, from: h.from, to: h.to })),
      settings,
      kits: kits.results,
      pending: pending.results,
    });
  });
