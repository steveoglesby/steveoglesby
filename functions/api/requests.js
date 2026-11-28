// POST /api/requests — a visit request from the public form.
import { handle, json, readJson, text, longText, InputError } from "../../lib/respond.js";
import { isDate, parseHhmm, addDays, localToUtc, MIN } from "../../lib/time.js";
import { findPlace } from "../../lib/places.js";
import { loadSchedule } from "../../lib/db.js";
import { checkSlot } from "../../lib/public.js";
import { today } from "../../lib/dates.js";

const STATES = ["TX", "LA", "AR", "OK", "MS", "NM", "KS", "MO", "AL", "TN", "GA", "FL", "CO"];
const TYPES = ["Chapter meeting", "Presentation or talk", "One-on-one", "Other"];
const DAILY_LIMIT = 5;

async function sha256(textValue) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(textValue));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function newId() {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return [...bytes].map((b) => abc[b % abc.length]).join("");
}

export const onRequestPost = ({ request, env }) =>
  handle(async () => {
    const url = new URL(request.url);
    if (request.headers.get("Origin") !== url.origin) return json({ error: "Bad origin" }, { status: 403 });
    const body = await readJson(request);

    // Bots fill in the hidden field; tell them it worked and store nothing.
    if (body.website) return json({ ok: true });

    const name = text(body.name, 100, "your name", true);
    const email = text(body.email, 200, "your email", true);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new InputError("Please check your email address.");
    const phone = text(body.phone, 40, "your phone number");
    const organization = text(body.organization, 120, "your group's name");
    const meetingType = TYPES.includes(body.meeting_type) ? body.meeting_type : "Other";
    const attendance = text(body.attendance, 40, "expected attendance");
    const venue = text(body.venue, 200, "the venue");
    const address = text(body.address, 200, "the address");
    const cityName = text(body.city, 60, "the city", true);
    const state = String(body.state || "").toUpperCase();
    if (!STATES.includes(state)) throw new InputError("Please pick the state.");
    const topic = text(body.topic, 200, "the topic");
    const notes = longText(body.notes, 2000, "your notes");
    const needs = longText(body.needs, 500, "equipment or other needs");

    const date = body.date;
    const minutes = parseHhmm(body.time);
    if (!isDate(date) || minutes == null) throw new InputError("Please pick a date and time.");

    const place = findPlace(`${cityName}, ${state}`);
    const { sched } = await loadSchedule(env.DB, date, addDays(date, 1));
    const check = checkSlot(sched, date, minutes, place);
    if (check.status === "past") throw new InputError("That time is too soon. Please pick a time at least two days out.");
    if (check.status !== "open" && check.status !== "tight") {
      return json({ error: "That time is no longer open. Please pick another." }, { status: 409 });
    }
    if (check.status === "tight" && body.accept_tight !== true) {
      return json({ error: "Please confirm you've read the travel note.", alert: check.alert }, { status: 409 });
    }

    // A few requests per visitor per day.
    const ip = request.headers.get("CF-Connecting-IP") || "local";
    const ipHash = (await sha256(`${env.RATE_SALT || "steveoglesby"}|${ip}`)).slice(0, 32);
    const day = today();
    const rate = await env.DB.prepare("SELECT count FROM rate WHERE ip_hash = ?1 AND day = ?2").bind(ipHash, day).first();
    if (rate && rate.count >= DAILY_LIMIT) throw new InputError("You've sent several requests today. Please email Steve instead.");

    const id = newId();
    const start = localToUtc(date, minutes);
    const end = start + sched.config.meetingMinutes * MIN;
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO requests (id, created_at, status, start_at, end_at, name, email, phone, organization, meeting_type,
           attendance, venue, address, city, state, lat, lon, topic, notes, needs, travel_ok, travel_note, ip_hash, updated_at)
         VALUES (?1, ?2, 'pending', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?2)`,
      ).bind(
        id, now, start, end, name, email, phone, organization, meetingType, attendance, venue, address,
        place ? place.name.split(", ")[0] : cityName, state, place ? place.lat : null, place ? place.lon : null,
        topic, notes, needs, check.status === "tight" ? 0 : 1, check.alert, ipHash,
      ),
      env.DB.prepare(
        "INSERT INTO rate (ip_hash, day, count) VALUES (?1, ?2, 1) ON CONFLICT (ip_hash, day) DO UPDATE SET count = count + 1",
      ).bind(ipHash, day),
      env.DB.prepare("DELETE FROM rate WHERE day < ?1").bind(addDays(day, -7)),
    ]);
    return json({ ok: true, id, tight: check.status === "tight" });
  });
