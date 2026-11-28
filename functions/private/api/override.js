// POST /private/api/override {key, value} — per-date switches; value null clears it.
// Keys: hold:<id>:<date>, trip:<id>:<date>, details:<trip>:<date>, stay:<date>, skip:<event id>,
// info:<event id> (speaker, topic and a private note for one date of an event).
import { handle, json, readJson, InputError } from "../../../lib/respond.js";
import { loadConfig } from "../../../lib/db.js";
import { findPlace } from "../../../lib/places.js";

const DATE = "\\d{4}-\\d{2}-\\d{2}";

function check(key, value, config) {
  let m;
  if ((m = new RegExp(`^hold:([\\w-]+):(${DATE})$`).exec(key))) {
    if (!(config.holds || []).some((h) => h.id === m[1])) throw new InputError("Unknown hold.");
    if (value !== null && value !== "open") throw new InputError("A hold is open or not.");
    return value;
  }
  if ((m = new RegExp(`^trip:([\\w-]+):(${DATE})$`).exec(key))) {
    const trip = (config.trips || []).find((t) => t.id === m[1]);
    if (!trip) throw new InputError("Unknown trip.");
    if (value !== null && value !== "off" && value !== "on" && !(trip.options && trip.options[value])) throw new InputError("Unknown trip choice.");
    return value;
  }
  if ((m = new RegExp(`^details:([\\w-]+):(${DATE})$`).exec(key))) {
    if (!(config.trips || []).some((t) => t.id === m[1])) throw new InputError("Unknown trip.");
    if (value === null) return null;
    const v = typeof value === "object" ? value : {};
    const clean = (s, n) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, n) : "");
    const out = {
      venue: { name: clean(v.venue && v.venue.name, 120), address: clean(v.venue && v.venue.address, 200) },
      speaker: clean(v.speaker, 120),
      topic: clean(v.topic, 200),
    };
    return JSON.stringify(out);
  }
  if (new RegExp(`^stay:${DATE}$`).test(key)) {
    if (value === null) return null;
    const v = typeof value === "object" ? value : {};
    const place = typeof v.place === "string" ? v.place.replace(/\s+/g, " ").trim() : "";
    const p = findPlace(place);
    if (!p) throw new InputError(`I don't know "${place}". Use "City, ST".`);
    const name = typeof v.name === "string" ? v.name.replace(/\s+/g, " ").trim().slice(0, 120) : "";
    return JSON.stringify({ place: p.name, name });
  }
  if (/^info:[\w@.:-]{1,200}$/.test(key)) {
    if (value === null) return null;
    const v = typeof value === "object" ? value : {};
    const clean = (s, n) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, n) : "");
    const out = { speaker: clean(v.speaker, 120), topic: clean(v.topic, 200), note: clean(v.note, 500) };
    return out.speaker || out.topic || out.note ? JSON.stringify(out) : null;
  }
  if (/^skip:[\w@.:-]{1,200}$/.test(key)) {
    if (value !== null && value !== "1") throw new InputError("Skip is 1 or nothing.");
    return value;
  }
  throw new InputError("Unknown setting.");
}

export const onRequestPost = ({ request, env }) =>
  handle(async () => {
    const b = await readJson(request);
    const key = String(b.key || "");
    const value = check(key, b.value === undefined ? null : b.value, await loadConfig(env.DB));
    if (value === null) await env.DB.prepare("DELETE FROM overrides WHERE key = ?1").bind(key).run();
    else
      await env.DB.prepare(
        "INSERT INTO overrides (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT (key) DO UPDATE SET value = ?2, updated_at = ?3",
      )
        .bind(key, value, Date.now())
        .run();
    return json({ ok: true });
  });
