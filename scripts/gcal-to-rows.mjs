// Turns a Google Calendar events.list response into rows for the events table.
// Used by local seeding and by the calendar sync; prints SQL when run directly:
//   node scripts/gcal-to-rows.mjs jbs path/to/list.json > out.sql

import { localToUtc } from "../lib/time.js";

export function gcalToRows(calendar, data, syncedAt = Date.now()) {
  const rows = [];
  for (const ev of data.events || data.items || []) {
    if (ev.status === "cancelled" || !ev.start) continue;
    const allDay = !!ev.start.date;
    const startAt = allDay ? localToUtc(ev.start.date, 0) : Date.parse(ev.start.dateTime);
    const endAt = allDay ? localToUtc(ev.end.date, 0) : Date.parse(ev.end.dateTime);
    if (!Number.isFinite(startAt) || !Number.isFinite(endAt)) continue;
    rows.push({
      id: ev.id,
      series_id: ev.recurringEventId || ev.id,
      calendar,
      start_at: startAt,
      end_at: endAt,
      all_day: allDay ? 1 : 0,
      free: ev.transparency === "transparent" ? 1 : 0,
      title: ev.summary || "",
      location: ev.location || null,
      city: null,
      description: ev.description || null,
      synced_at: syncedAt,
    });
  }
  return rows;
}

const q = (v) => (v == null ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

export function rowsToSql(rows) {
  const cols = ["id", "series_id", "calendar", "start_at", "end_at", "all_day", "free", "title", "location", "city", "description", "synced_at"];
  return rows
    .map((r) => `INSERT OR REPLACE INTO events (${cols.join(", ")}) VALUES (${cols.map((c) => q(r[c])).join(", ")});`)
    .join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const fs = await import("node:fs");
  const [calendar, file] = process.argv.slice(2);
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  console.log(rowsToSql(gcalToRows(calendar, data)));
}
