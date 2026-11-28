// POST /private/api/kits — {action:"save", id?, name, items} or {action:"delete", id}.
import { handle, json, readJson, text, longText, InputError } from "../../../lib/respond.js";

export const onRequestPost = ({ request, env }) =>
  handle(async () => {
    const b = await readJson(request);
    if (b.action === "delete") {
      await env.DB.prepare("DELETE FROM kits WHERE id = ?1").bind(Number(b.id)).run();
      return json({ ok: true });
    }
    if (b.action !== "save") throw new InputError("Unknown action.");
    const name = text(b.name, 60, "the kit's name", true);
    const items = longText(b.items, 3000, "the items") || "";
    if (b.id) await env.DB.prepare("UPDATE kits SET name = ?2, items = ?3 WHERE id = ?1").bind(Number(b.id), name, items).run();
    else await env.DB.prepare("INSERT INTO kits (name, items) VALUES (?1, ?2)").bind(name, items).run();
    return json({ ok: true });
  });
