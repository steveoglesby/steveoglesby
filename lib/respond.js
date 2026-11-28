// Small helpers for the Pages Functions.

export class InputError extends Error {}

export function json(data, init = {}) {
  const headers = new Headers(init.headers);
  if (!headers.has("Cache-Control")) headers.set("Cache-Control", "no-store");
  return Response.json(data, { ...init, headers });
}

// Runs a handler, turning bad input into a 400 with a readable message.
export async function handle(fn) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof InputError) return json({ error: err.message }, { status: 400 });
    if (err instanceof SyntaxError) return json({ error: "Bad request." }, { status: 400 });
    console.error(err);
    return json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}

export async function readJson(request) {
  const type = request.headers.get("Content-Type") || "";
  if (!type.includes("application/json")) throw new InputError("Send JSON.");
  const text = await request.text();
  if (text.length > 20000) throw new InputError("That's too long.");
  return JSON.parse(text);
}

export function text(value, max, label, required = false) {
  const v = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (required && !v) throw new InputError(`Please fill in ${label}.`);
  if (v.length > max) throw new InputError(`${label[0].toUpperCase()}${label.slice(1)} is too long.`);
  return v || null;
}

export function longText(value, max, label) {
  const v = typeof value === "string" ? value.replace(/\r\n/g, "\n").trim() : "";
  if (v.length > max) throw new InputError(`${label[0].toUpperCase()}${label.slice(1)} is too long.`);
  return v || null;
}
