// POST /private/api/settings — how a recurring event (or a one-off) shows and behaves.
import { handle, json, readJson, text, longText, InputError } from "../../../lib/respond.js";
import { findPlace } from "../../../lib/places.js";

const flag = (v) => (v === true || v === 1 ? 1 : v === false || v === 0 ? 0 : null);
const minutes = (v, what) => {
  if (v == null || v === "") return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 240) throw new InputError(`${what} is a whole number of minutes, 0 to 240.`);
  return n || null;
};
const clockText = (v, what) => {
  if (v == null || v === "") return null;
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(v).trim());
  if (!m) throw new InputError(`${what} is a time like 18:00.`);
  return `${m[1].padStart(2, "0")}:${m[2]}`;
};
const httpsLink = (v) => {
  if (v == null || String(v).trim() === "") return null;
  let u;
  try {
    u = new URL(String(v).trim());
  } catch {
    throw new InputError("The link must be a full https:// address.");
  }
  if (u.protocol !== "https:" || u.username || u.password || u.href.length > 300) throw new InputError("The link must be a full https:// address.");
  return u.href;
};

export const onRequestPost = ({ request, env }) =>
  handle(async () => {
    const b = await readJson(request);
    const id = text(b.series_id, 200, "the event", true);
    const visibility = b.visibility == null ? null : ["public", "city", "hidden"].includes(b.visibility) ? b.visibility : null;
    if (b.visibility != null && !visibility) throw new InputError("Visibility is public, city or hidden.");
    const city = text(b.city, 80, "the city");
    if (city && !findPlace(city)) throw new InputError(`I don't know "${city}". Use "City, ST".`);
    await env.DB.prepare(
      `INSERT INTO series_settings (series_id, visibility, public_title, public_note, label, tentative, show_desc, blocks, city,
         public_location, block_before, block_after, speakers, public_start, public_end, public_link, yield_before, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)
       ON CONFLICT (series_id) DO UPDATE SET visibility = ?2, public_title = ?3, public_note = ?4, label = ?5,
         tentative = ?6, show_desc = ?7, blocks = ?8, city = ?9, public_location = ?10, block_before = ?11,
         block_after = ?12, speakers = ?13, public_start = ?14, public_end = ?15, public_link = ?16, yield_before = ?17, updated_at = ?18`,
    )
      .bind(
        id,
        visibility,
        text(b.public_title, 120, "the public title"),
        longText(b.public_note, 500, "the public note"),
        text(b.label, 60, "the label"),
        flag(b.tentative),
        flag(b.show_desc),
        flag(b.blocks),
        city,
        text(b.public_location, 200, "the public location"),
        minutes(b.block_before, "Time blocked before"),
        minutes(b.block_after, "Time blocked after"),
        flag(b.speakers),
        clockText(b.public_start, "The public start"),
        clockText(b.public_end, "The public end"),
        httpsLink(b.public_link),
        clockText(b.yield_before, "The time a visit can take its place"),
        Date.now(),
      )
      .run();
    return json({ ok: true });
  });
