// POST /private/api/bring — what to bring.
//   {action:"add", scope:"series"|"event", ref, text}
//   {action:"remove", id}
//   {action:"done"|"undone", event_key, id}
//   {action:"kit", kit_id, scope, ref}  adds a kit's items
import { handle, json, readJson, text, InputError } from "../../../lib/respond.js";

export const onRequestPost = ({ request, env }) =>
  handle(async () => {
    const b = await readJson(request);
    const db = env.DB;
    const scope = b.scope === "series" ? "series" : "event";
    if (b.action === "add") {
      const ref = text(b.ref, 200, "the event", true);
      const item = text(b.text, 200, "the item", true);
      await db.prepare("INSERT INTO bring_items (scope, ref, text, created_at) VALUES (?1, ?2, ?3, ?4)").bind(scope, ref, item, Date.now()).run();
    } else if (b.action === "remove") {
      await db.batch([
        db.prepare("DELETE FROM bring_items WHERE id = ?1").bind(Number(b.id)),
        db.prepare("DELETE FROM bring_done WHERE item_id = ?1").bind(Number(b.id)),
      ]);
    } else if (b.action === "done" || b.action === "undone") {
      const key = text(b.event_key, 200, "the event", true);
      if (b.action === "done") await db.prepare("INSERT OR IGNORE INTO bring_done (event_key, item_id) VALUES (?1, ?2)").bind(key, Number(b.id)).run();
      else await db.prepare("DELETE FROM bring_done WHERE event_key = ?1 AND item_id = ?2").bind(key, Number(b.id)).run();
    } else if (b.action === "kit") {
      const ref = text(b.ref, 200, "the event", true);
      const kit = await db.prepare("SELECT items FROM kits WHERE id = ?1").bind(Number(b.kit_id)).first();
      if (!kit) throw new InputError("Unknown kit.");
      const lines = kit.items.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 40);
      await db.batch(lines.map((l) => db.prepare("INSERT INTO bring_items (scope, ref, text, created_at) VALUES (?1, ?2, ?3, ?4)").bind(scope, ref, l.slice(0, 200), Date.now())));
    } else {
      throw new InputError("Unknown action.");
    }
    return json({ ok: true });
  });
