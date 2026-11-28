// POST /private/api/entries — entries added here rather than on Google Calendar.
//   {action:"save", id?, title, date, end_date?, start?, end?, all_day, location, city, description,
//    visibility, public_title, label, tentative, blocks}
//   {action:"delete", id}
import { handle, json, readJson, text, longText, InputError } from "../../../lib/respond.js";
import { isDate, parseHhmm, localToUtc, addDays } from "../../../lib/time.js";
import { findPlace } from "../../../lib/places.js";

export const onRequestPost = ({ request, env }) =>
  handle(async () => {
    const b = await readJson(request);
    const db = env.DB;
    if (b.action === "delete") {
      const id = String(b.id || "");
      if (!id.startsWith("site-")) throw new InputError("Only entries added here can be deleted here.");
      await db.batch([
        db.prepare("DELETE FROM events WHERE id = ?1 AND calendar = 'site'").bind(id),
        db.prepare("DELETE FROM series_settings WHERE series_id = ?1").bind(id),
      ]);
      return json({ ok: true });
    }
    if (b.action !== "save") throw new InputError("Unknown action.");

    const title = text(b.title, 120, "a title", true);
    const date = b.date;
    if (!isDate(date)) throw new InputError("Please pick a date.");
    const allDay = !!b.all_day;
    let start, end;
    if (allDay) {
      const last = b.end_date && isDate(b.end_date) ? b.end_date : date;
      if (last < date) throw new InputError("The last day is before the first.");
      start = localToUtc(date, 0);
      end = localToUtc(addDays(last, 1), 0);
    } else {
      const s = parseHhmm(b.start);
      const e = parseHhmm(b.end);
      if (s == null || e == null || e <= s) throw new InputError("Please give a start and end time.");
      start = localToUtc(date, s);
      end = localToUtc(date, e);
    }
    const city = text(b.city, 80, "the city");
    if (city && !findPlace(city)) throw new InputError(`I don't know "${city}". Use "City, ST".`);
    const visibility = ["public", "city", "hidden"].includes(b.visibility) ? b.visibility : "city";
    const id = b.id && String(b.id).startsWith("site-") ? String(b.id) : `site-${date}-${crypto.randomUUID().slice(0, 8)}`;
    const now = Date.now();
    await db.batch([
      db.prepare(
        `INSERT INTO events (id, series_id, calendar, start_at, end_at, all_day, free, title, location, city, description, synced_at)
         VALUES (?1, ?1, 'site', ?2, ?3, ?4, 0, ?5, ?6, ?7, ?8, NULL)
         ON CONFLICT (id) DO UPDATE SET start_at = ?2, end_at = ?3, all_day = ?4, title = ?5, location = ?6, city = ?7, description = ?8`,
      ).bind(id, start, end, allDay ? 1 : 0, title, text(b.location, 200, "the place"), city, longText(b.description, 2000, "the notes")),
      db.prepare(
        `INSERT INTO series_settings (series_id, visibility, public_title, label, tentative, blocks, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT (series_id) DO UPDATE SET visibility = ?2, public_title = ?3, label = ?4, tentative = ?5, blocks = ?6, updated_at = ?7`,
      ).bind(id, visibility, text(b.public_title, 120, "the public title"), text(b.label, 60, "the label"), b.tentative ? 1 : 0, b.blocks === false ? 0 : 1, now),
    ]);
    return json({ ok: true, id });
  });
