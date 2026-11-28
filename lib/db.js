// Loads what the schedule needs from D1 and builds it.

import { mergeConfig } from "./config.js";
import { build } from "./schedule.js";
import { addDays, localToUtc, DAY } from "./time.js";

export async function loadConfig(db) {
  const row = await db.prepare("SELECT value FROM config WHERE key = 'schedule'").first();
  let stored = null;
  if (row) {
    try {
      stored = JSON.parse(row.value);
    } catch {
      console.error("config 'schedule' is not valid JSON");
    }
  }
  return mergeConfig(stored);
}

export async function loadSchedule(db, from, to) {
  const config = await loadConfig(db);
  const lo = localToUtc(addDays(from, -4));
  const hi = localToUtc(addDays(to, 3));
  const [events, settings, overrides, requests] = await db.batch([
    db.prepare("SELECT * FROM events WHERE start_at < ?1 AND end_at > ?2").bind(hi, lo),
    db.prepare("SELECT * FROM series_settings"),
    db.prepare("SELECT key, value FROM overrides"),
    db
      .prepare("SELECT * FROM requests WHERE status IN ('pending','confirmed') AND start_at < ?1 AND end_at > ?2")
      .bind(hi, lo),
  ]);
  const byId = Object.fromEntries(settings.results.map((s) => [s.series_id, s]));
  const ov = Object.fromEntries(overrides.results.map((o) => [o.key, o.value]));
  const sched = build({
    from,
    to,
    events: events.results,
    settings: byId,
    overrides: ov,
    requests: requests.results,
    config,
  });
  return { sched, settings: byId, overrides: ov, requests: requests.results };
}

export async function lastSync(db) {
  const row = await db.prepare("SELECT value FROM sync_state WHERE key = 'last_sync'").first();
  return row ? Number(row.value) || null : null;
}

export { DAY };
