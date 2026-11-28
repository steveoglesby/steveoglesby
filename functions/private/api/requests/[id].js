// POST /private/api/requests/:id {status} — confirm, decline or cancel a visit request.
import { handle, json, readJson, InputError } from "../../../../lib/respond.js";

export const onRequestPost = ({ request, env, params }) =>
  handle(async () => {
    const b = await readJson(request);
    if (!["confirmed", "declined", "cancelled", "pending"].includes(b.status)) throw new InputError("Unknown status.");
    const res = await env.DB.prepare("UPDATE requests SET status = ?2, updated_at = ?3 WHERE id = ?1").bind(String(params.id), b.status, Date.now()).run();
    if (!res.meta.changes) return json({ error: "Not found." }, { status: 404 });
    return json({ ok: true });
  });
