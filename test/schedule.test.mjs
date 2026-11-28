// Synthetic data only. Nothing from Steve's real calendar belongs in this repo.
import test from "node:test";
import assert from "node:assert/strict";
import { build, evaluate } from "../lib/schedule.js";
import { mergeConfig } from "../lib/config.js";
import { publicCalendar, publicSlots } from "../lib/public.js";
import { privateAgenda } from "../lib/agenda.js";
import { findPlace } from "../lib/places.js";
import { leg, padFor } from "../lib/travel.js";
import { localToUtc } from "../lib/time.js";

const NOW = Date.parse("2027-03-01T12:00:00Z");
const config = mergeConfig({
  home: "New Boston, TX",
  calendarPlaces: { church: "Texarkana, TX" },
  holds: [{ id: "wed", dow: 3, from: "17:30", to: "21:00", place: "Texarkana, TX", label: "Wednesday evening", absorb: { calendar: "church" } }],
  trips: [
    {
      id: "metro",
      label: "Metro lunch",
      anchor: { dow: 2, nth: 2 },
      match: "Metro lunch",
      event: { title: "Metro lunch", start: "11:00", end: "14:00", publicStart: "11:30", publicEnd: "13:00", place: "Richardson, TX", visibility: "public", assume: true },
      venue: { name: "Sample Hall", address: "1 Main St, Richardson, TX" },
      stay: { place: "Richardson, TX", name: "Sample Hotel" },
      arrive: { daysBefore: 2, leave: "15:00" },
    },
    {
      id: "west",
      label: "West lunch",
      anchor: { dow: 4, nth: 2 },
      event: { title: "West lunch", start: "11:00", end: "14:00", place: "Midland, TX", visibility: "public", assume: true },
      venueChanges: true,
      stay: { place: "Midland, TX", name: "West Hotel" },
      arrive: { daysBefore: 1, leave: "08:00" },
    },
  ],
});

const ev = (id, date, from, to, extra = {}) => ({
  id,
  series_id: extra.series_id || id,
  calendar: extra.calendar || "jbs",
  start_at: localToUtc(date, from),
  end_at: localToUtc(date, to),
  all_day: 0,
  free: 0,
  title: extra.title || "Chapter meeting",
  location: extra.location || null,
  city: extra.city || null,
  description: extra.description || null,
});

function sched(events = [], overrides = {}, settings = {}) {
  return build({ from: "2027-04-01", to: "2027-04-30", events, settings, overrides, requests: [], config });
}

test("padding is at least 15 minutes", () => {
  assert.equal(padFor(20), 15);
  assert.ok(padFor(400) >= 40);
  const l = leg(findPlace("New Boston, TX"), findPlace("Tyler, TX"));
  assert.ok(l.pad >= 15 && l.total >= l.drive + 15);
});

test("Sundays take no visits", () => {
  const s = sched();
  const r = evaluate(s, "2027-04-04", 10 * 60, findPlace("Texarkana, TX"), NOW);
  assert.equal(r.status, "closed");
});

test("the Wednesday hold blocks the evening until opened", () => {
  const tex = findPlace("Texarkana, TX");
  assert.equal(evaluate(sched(), "2027-04-21", 18 * 60, tex, NOW).status, "busy");
  const opened = sched([], { "hold:wed:2027-04-21": "open" });
  assert.equal(evaluate(opened, "2027-04-21", 18 * 60, tex, NOW).status, "open");
});

test("a start that leaves too little drive time is tight, with an alert", () => {
  const s = sched([ev("a", "2027-04-06", 9 * 60, 11 * 60, { city: "Texarkana, TX" })]);
  const slots = publicSlots(s, "2027-04-06", findPlace("Tyler, TX"), NOW);
  const noon = slots.find((x) => x.time === "11:30");
  assert.equal(noon.status, "tight");
  assert.match(noon.alert, /driving/);
  const later = slots.find((x) => x.time === "14:30");
  assert.equal(later.status, "open");
});

test("trip lunches show publicly 11:30 to 1:00 with the venue; changing venues wait to be announced", () => {
  const s = sched();
  const items = publicCalendar(s, "2027-04-01", "2027-04-30");
  const metro = items.find((i) => i.title === "Metro lunch");
  assert.ok(metro);
  assert.match(metro.time, /11:30 AM to 1:00 PM/);
  assert.match(metro.location, /Sample Hall/);
  const west = items.find((i) => i.title === "West lunch");
  assert.equal(west.location, "Venue to be announced");

  const set = sched([], { "details:west:2027-04-08": JSON.stringify({ venue: { name: "West Room", address: "2 Oak St, Midland, TX" }, speaker: "A Speaker", topic: "A Topic" }) });
  const west2 = publicCalendar(set, "2027-04-01", "2027-04-30").find((i) => i.title === "West lunch");
  assert.match(west2.location, /West Room/);
  assert.equal(west2.speaker, "A Speaker");
});

test("he drives to the trip city two days ahead and sleeps there", () => {
  const s = sched();
  const day = privateAgenda(s, "2027-04-11", "2027-04-13").find((d) => d.date === "2027-04-11");
  assert.ok(day.items.some((i) => i.kind === "travel" && /Richardson/.test(i.leg.to)));
  assert.equal(day.sleep.place, "Richardson, TX");
});

test("private meetings show only the town, hidden ones not at all", () => {
  const s = sched(
    [
      ev("m1", "2027-04-15", 18 * 60, 20 * 60, { title: "Meeting at Jane's house", location: "12 Elm St, Tyler, TX 75701" }),
      ev("p1", "2027-04-16", 9 * 60, 10 * 60, { calendar: "personal", title: "Dentist", city: "Texarkana, TX" }),
    ],
  );
  const items = publicCalendar(s, "2027-04-01", "2027-04-30");
  const text = JSON.stringify(items);
  assert.ok(!text.includes("Jane"));
  assert.ok(!text.includes("Elm St"));
  assert.ok(!text.includes("Dentist"));
  const m = items.find((i) => i.date === "2027-04-15");
  assert.equal(m.area || m.location, "Tyler, TX");
});

test("a night he picks adds the evening drive there and starts the next day from it", () => {
  const s = sched(
    [ev("e1", "2027-04-15", 18 * 60, 20 * 60, { city: "Lubbock, TX" })],
    { "stay:2027-04-15": JSON.stringify({ place: "Midland, TX", name: "Sample Inn" }) },
  );
  const [thu, fri] = privateAgenda(s, "2027-04-15", "2027-04-16");
  const drive = thu.items.find((i) => i.kind === "travel");
  assert.ok(drive && drive.leg.from === "Lubbock, TX" && drive.leg.to === "Midland, TX");
  assert.equal(thu.sleep.place, "Midland, TX");
  assert.equal(fri.wake.place, "Midland, TX");
});

test("a weekly club meeting blocks extra time, shows its speaker, and stays off weeks he can't be there", () => {
  const club = (date) => ev(`club_${date}`, date, 17 * 60, 20 * 60, { series_id: "club", calendar: "bcp", title: "Sample Club", location: "Sample BBQ", city: "Nash, TX" });
  const tour = { ...ev("tour", "2027-04-26", 0, 0, { calendar: "site", title: "Speaking tour" }), all_day: 1, end_at: localToUtc("2027-05-01", 0) };
  const s = sched(
    [club("2027-04-01"), club("2027-04-08"), club("2027-04-15"), club("2027-04-22"), club("2027-04-29"), tour],
    {
      "info:club_2027-04-01": JSON.stringify({ speaker: "Pat Sample", topic: "Local races", note: "Bring the sign-up sheets" }),
      "skip:club_2027-04-22": "1",
    },
    {
      club: { series_id: "club", visibility: "public", public_location: "Sample BBQ, 1 Main St, Nash, TX", public_note: "Time to connect before the meeting.", block_before: 30, speakers: 1, public_start: "18:00", public_end: "19:30", public_link: "https://club.example.org/" },
      tour: { series_id: "tour", visibility: "hidden", blocks: 1 },
    },
  );
  const items = publicCalendar(s, "2027-04-01", "2027-04-30").filter((i) => i.title === "Sample Club");
  assert.deepEqual(items.map((i) => i.date), ["2027-04-01", "2027-04-15"]); // not the West trip, the skipped week or the tour
  const first = items[0];
  assert.equal(first.time, "6:00 PM to 7:30 PM"); // the official time, though he's blocked 4:30 to 8
  assert.equal(first.link, "https://club.example.org/");
  assert.equal(first.location, "Sample BBQ, 1 Main St, Nash, TX");
  assert.equal(first.speaker, "Pat Sample");
  assert.equal(first.topic, "Local races");
  assert.equal(first.note, "Time to connect before the meeting.");
  assert.ok(items[1].speakers && !items[1].speaker); // shown as "to be announced"
  assert.ok(!JSON.stringify(items).includes("sign-up")); // the note is his alone
  const [day] = privateAgenda(s, "2027-04-01", "2027-04-01");
  const mine = day.items.find((i) => i.title === "Sample Club");
  assert.equal(mine.time, "4:30 PM to 8:00 PM");
  assert.equal(mine.info.note, "Bring the sign-up sheets");
});

test("drives of an hour or more show as On the road with a number to call, and never say where", () => {
  const roadConfig = mergeConfig({ ...config, road: { phone: "+15555550123", note: "Text or leave a voicemail." } });
  const s = build({
    from: "2027-04-01",
    to: "2027-04-30",
    events: [
      ev("far", "2027-04-19", 18 * 60, 20 * 60, { city: "Tyler, TX", title: "Meeting at Jane's house" }),
      ev("near", "2027-04-20", 18 * 60, 19 * 60, { city: "Texarkana, TX" }),
      ev("lost", "2027-04-21", 18 * 60, 19 * 60, { title: "Somewhere new" }),
    ],
    settings: {},
    overrides: {},
    requests: [],
    config: roadConfig,
  });
  const road = publicCalendar(s, "2027-04-19", "2027-04-21").filter((i) => i.road);
  // Tyler and back; Texarkana is under an hour; an unknown place isn't guessed at.
  assert.deepEqual(road.map((i) => i.date), ["2027-04-19", "2027-04-19"]);
  assert.match(road[0].time, /PM to 6:00 PM$/);
  assert.match(road[1].time, /^8:00 PM to /);
  assert.equal(road[0].phoneText, "(555) 555-0123");
  assert.ok(!JSON.stringify(road).includes("Tyler") && !JSON.stringify(road).includes("Jane"));
  // Off unless a phone number is set.
  assert.equal(publicCalendar(sched([ev("far", "2027-04-19", 18 * 60, 20 * 60, { city: "Tyler, TX" })]), "2027-04-19", "2027-04-19").filter((i) => i.road).length, 0);
});
