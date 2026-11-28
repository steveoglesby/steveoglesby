// POST /private/api/settings — how a recurring event (or a one-off) shows and behaves.
import { handle, json, readJson, text, longText, InputError } from "../../../lib/respond.js";
import { findPlace } from "../../../lib/places.js";

const flag = (v) => (v === true || v === 1 ? 1 : v === false || v === 0 ? 0 : null);

export const onRequestPost = ({ request, env }) =>
  handle(async () => {
    const b = await readJson(request);
    const id = text(b.series_id, 200, "the event", true);
    const visibility = b.visibility == null ? null : ["public", "city", "hidden"].includes(b.visibility) ? b.visibility : null;
    if (b.visibility != null && !visibility) throw new InputError("Visibility is public, city or hidden.");
    const city = text(b.city, 80, "the city");
    if (city && !findPlace(city)) throw new InputError(`I don't know "${city}". Use "City, ST".`);
    await env.DB.prepare(
      `INSERT INTO series_settings (series_id, visibility, public_title, public_note, label, tentative, show_desc, blocks, city, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
       ON CONFLICT (series_id) DO UPDATE SET visibility = ?2, public_title = ?3, public_note = ?4, label = ?5,
         tentative = ?6, show_desc = ?7, blocks = ?8, city = ?9, updated_at = ?10`,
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
        Date.now(),
      )
      .run();
    return json({ ok: true });
  });
