// GET /api/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD — the public calendar.
import { handle, json } from "../../lib/respond.js";
import { range } from "../../lib/dates.js";
import { loadSchedule, lastSync } from "../../lib/db.js";
import { publicCalendar } from "../../lib/public.js";

export const onRequestGet = ({ request, env }) =>
  handle(async () => {
    const { from, to } = range(new URL(request.url), { defaultDays: 90 });
    const { sched } = await loadSchedule(env.DB, from, to);
    return json(
      { from, to, home: sched.home.name, updated: await lastSync(env.DB), items: publicCalendar(sched, from, to) },
      { headers: { "Cache-Control": "public, max-age=120" } },
    );
  });
