// Synthetic data only. Nothing from Steve's real calendar belongs in this repo.
import test from "node:test";
import assert from "node:assert/strict";
import { build, evaluate, slotsFor } from "../lib/schedule.js";
import { mergeConfig } from "../lib/config.js";
import { publicCalendar, publicSlots, checkSlot, suggestedDays } from "../lib/public.js";
import { privateAgenda } from "../lib/agenda.js";
import { findPlace } from "../lib/places.js";
import { leg, padFor } from "../lib/travel.js";
import { localToUtc } from "../lib/time.js";

const NOW = Date.parse("2027-03-01T12:00:00Z");
const baseConfig = {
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
};
const config = mergeConfig(baseConfig);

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

test("a time that won't work says why, gives no details, and offers times that do", () => {
  const s = sched([ev("a", "2027-04-06", 9 * 60, 11 * 60, { city: "Texarkana, TX", title: "Meeting at Jane's house" })]);
  const tyler = findPlace("Tyler, TX");
  const slots = publicSlots(s, "2027-04-06", tyler, NOW);
  assert.equal(slots.find((x) => x.time === "11:30").status, "no");
  assert.equal(slots.find((x) => x.time === "14:30").status, "open");
  const c = checkSlot(s, "2027-04-06", 11 * 60 + 30, tyler, NOW);
  assert.equal(c.status, "no");
  assert.match(c.message, /can't reach Tyler, TX by 11:30 AM/);
  assert.ok(!/Texarkana|Jane|meeting/i.test(c.message)); // nothing about where he is or why
  assert.ok(c.alternatives.length >= 2);
  assert.equal(c.alternatives[0].date, "2027-04-06"); // the same day first
  assert.ok(c.alternatives.every((a) => checkSlot(s, a.date, Number(a.time.slice(0, 2)) * 60 + Number(a.time.slice(3)), tyler, NOW).status === "open"));
  // A Sunday offers the nearest weekdays instead.
  const sun = checkSlot(s, "2027-04-04", 10 * 60, tyler, NOW);
  assert.match(sun.message, /doesn't schedule visits on Sundays/);
  assert.ok(sun.alternatives.length && sun.alternatives.every((a) => a.date !== "2027-04-04"));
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

test("meetings show only as Busy, hidden ones not at all", () => {
  const s = sched(
    [
      ev("m1", "2027-04-15", 18 * 60, 20 * 60, { title: "Meeting at Jane's house", location: "12 Elm St, Tyler, TX 75701" }),
      ev("p1", "2027-04-16", 9 * 60, 10 * 60, { calendar: "personal", title: "Dentist", city: "Texarkana, TX" }),
    ],
  );
  const items = publicCalendar(s, "2027-04-01", "2027-04-30");
  const text = JSON.stringify(items);
  for (const word of ["Jane", "Elm St", "Tyler", "Dentist", "Texarkana", "New Boston"]) assert.ok(!text.includes(word), word);
  const m = items.filter((i) => i.date === "2027-04-15");
  assert.equal(m.length, 1);
  assert.equal(m[0].title, "Busy");
  assert.ok(m[0].busy && !m[0].area && !m[0].location);
  assert.ok(!items.some((i) => i.date === "2027-04-16")); // hidden, and the drive is short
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

test("travel shows as Busy with the meeting, long drives on their own, and never where", () => {
  const s = sched([
    ev("far", "2027-04-19", 18 * 60, 20 * 60, { city: "Tyler, TX", title: "Meeting at Jane's house" }),
    ev("near", "2027-04-20", 18 * 60, 19 * 60, { city: "Texarkana, TX" }),
    ev("lost", "2027-04-22", 18 * 60, 19 * 60, { title: "Somewhere new" }),
  ]);
  const busy = publicCalendar(s, "2027-04-19", "2027-04-22").filter((i) => i.busy);
  const on = (d) => busy.filter((i) => i.date === d);
  // Tyler: the drive there, the meeting and the drive home read as one stretch.
  assert.equal(on("2027-04-19").length, 1);
  assert.match(on("2027-04-19")[0].time, /^[1-5]:\d\d PM to (9|10|11):\d\d PM$/);
  // Texarkana: the short drive joins the meeting. An unknown place isn't guessed at.
  assert.match(on("2027-04-20")[0].time, /PM to 7:\d\d PM$/);
  assert.equal(on("2027-04-22")[0].time, "6:00 PM to 7:00 PM");
  const text = JSON.stringify(busy);
  assert.ok(!/Tyler|Jane|Texarkana|Somewhere|On the road/.test(text));

  // A drive to a trip lunch shows as Busy, the lunch itself in full, nothing in between.
  const trip = publicCalendar(sched(), "2027-04-11", "2027-04-13");
  assert.ok(trip.some((i) => i.busy && i.date === "2027-04-11"));
  const lunch = trip.find((i) => i.title === "Metro lunch");
  assert.ok(lunch && lunch.public);
  const tue = trip.filter((i) => i.busy && i.date === "2027-04-13");
  assert.ok(tue.every((i) => !/^1[01]:\d\d AM/.test(i.time))); // the lunch window isn't marked Busy
});

test("Saturdays take visits only on a trip or with an event out of town", () => {
  const tex = findPlace("Texarkana, TX");
  // At home: closed, and the reason says so without saying where he is.
  const home = sched();
  const r = evaluate(home, "2027-04-24", 10 * 60, tex, NOW);
  assert.equal(r.status, "closed");
  assert.match(checkSlot(home, "2027-04-24", 10 * 60, tex, NOW).message, /doesn't usually schedule visits on Saturdays/);
  // Sleeping away Friday night opens Saturday.
  const away = sched([], { "stay:2027-04-23": JSON.stringify({ place: "Tyler, TX", name: "Sample Inn" }) });
  assert.notEqual(evaluate(away, "2027-04-24", 10 * 60, findPlace("Tyler, TX"), NOW).status, "closed");
  // So does a public event out of town that day.
  const withEvent = sched([ev("rally", "2027-04-24", 10 * 60, 12 * 60, { city: "Tyler, TX" })], {}, { rally: { visibility: "public" } });
  const day = withEvent.days.get("2027-04-24");
  assert.equal(day.closed, false, "a public event out of town opens the day");
  // Sundays stay closed even on a trip.
  const sun = sched([], { "stay:2027-04-17": JSON.stringify({ place: "Tyler, TX", name: "Sample Inn" }) });
  assert.equal(evaluate(sun, "2027-04-18", 14 * 60, findPlace("Tyler, TX"), NOW).status, "closed");
});

test("suggested times favor days he's already nearby, soonest first among equals", () => {
  const tyler = findPlace("Tyler, TX");
  // A morning meeting in Tyler on Tuesday Apr 6 makes an afternoon visit there cheap.
  const s = sched([ev("t", "2027-04-06", 9 * 60, 11 * 60, { city: "Tyler, TX" })]);
  const picks = suggestedDays(s, "2027-04-02", "2027-04-30", tyler, NOW);
  assert.ok(picks.length >= 1 && picks.length <= 4);
  assert.equal(picks[0].date, "2027-04-06", "the day he's already in Tyler comes first");
  // A plain round trip from home costs hours more, so it isn't offered as a best fit.
  assert.ok(picks.length < 4);
  assert.deepEqual(picks.map((p) => p.date), [...picks.map((p) => p.date)].sort(), "shown in date order");
  for (const p of picks) {
    const [h, m] = p.time.split(":").map(Number);
    assert.equal(checkSlot(s, p.date, h * 60 + m, tyler, NOW).status, "open", `${p.date} ${p.time} works`);
    assert.ok(![0, 6].includes(new Date(`${p.date}T12:00:00Z`).getUTCDay()), "never a weekend at home");
    assert.ok(p.times && !/Tyler|Texarkana|meeting/i.test(p.times));
  }
});

// A fourth-Tuesday evening meeting with an optional lunch before it, a weekly
// coffee he'd like to make, and a week off.
const config2 = mergeConfig({
  ...baseConfig,
  trips: [
    ...baseConfig.trips,
    {
      id: "fourth",
      label: "Fourth Tuesday meeting",
      anchor: { dow: 2, nth: 4 },
      skipMonths: [12],
      event: { title: "Fourth Tuesday meeting", start: "17:30", end: "19:30", place: "Shreveport, LA", visibility: "city", assume: true },
    },
  ],
  holds: [
    ...baseConfig.holds,
    { id: "lunch", dow: 2, nth: 4, skipMonths: [12], from: "13:30", to: "15:00", place: "Shreveport, LA", label: "Lunch", yieldBefore: "12:00" },
  ],
  anchors: [{ id: "coffee", dow: 3, from: "08:00", to: "09:00", place: "Tyler, TX", label: "Coffee" }],
  offDays: [{ from: "2027-04-12", to: "2027-04-16", note: "Steve isn't scheduling visits over the holidays." }],
});
const sched2 = (from = "2027-04-01", to = "2027-04-30") => build({ from, to, events: [], settings: {}, overrides: {}, requests: [], config: config2 });

test("a fourth-Tuesday meeting blocks the evening, skips December, and its lunch gives way only to a morning visit", () => {
  const s = sched2();
  const shv = findPlace("Shreveport, LA");
  const monroe = findPlace("Monroe, LA");
  assert.ok(monroe);
  assert.equal(evaluate(s, "2027-04-27", 18 * 60, shv, NOW).status, "busy"); // the meeting
  assert.equal(evaluate(s, "2027-04-27", 12 * 60 + 30, shv, NOW).status, "busy"); // lunch holds in the afternoon
  // A morning visit far enough away to run into lunch is fine: he'd skip it.
  assert.equal(evaluate(s, "2027-04-27", 10 * 60, monroe, NOW).status, "open");
  assert.equal(evaluate(s, "2027-04-20", 18 * 60, shv, NOW).status, "open"); // only the 4th Tuesday
  const dec = sched2("2027-12-01", "2027-12-31");
  const NOV = Date.parse("2027-11-15T12:00:00Z");
  assert.equal(evaluate(dec, "2027-12-28", 18 * 60, shv, NOV).status, "open"); // no December meeting
  assert.equal(evaluate(dec, "2027-12-28", 14 * 60, shv, NOV).status, "open");
});

test("a calendar lunch he'd skip gives way to a morning visit, and blocks its drive after", () => {
  const lunch = ev("tt", "2027-04-27", 13 * 60 + 30, 15 * 60, { city: "Shreveport, LA", title: "Think-Tank Tuesday" });
  const s = sched([lunch], {}, { tt: { visibility: "city", block_after: 30, yield_before: "12:00" } });
  const shv = findPlace("Shreveport, LA");
  // A morning visit far enough away to run into lunch is fine: he'd skip it.
  assert.equal(evaluate(s, "2027-04-27", 10 * 60, findPlace("Monroe, LA"), NOW).status, "open");
  // From noon on, lunch holds, with the drive after it.
  assert.equal(evaluate(s, "2027-04-27", 12 * 60 + 30, shv, NOW).status, "busy");
  assert.equal(evaluate(s, "2027-04-27", 15 * 60, shv, NOW).status, "busy");
  assert.equal(evaluate(s, "2027-04-27", 15 * 60 + 30, shv, NOW).status, "open");
  // Without the setting it blocks the morning drive as before.
  const plain = sched([lunch], {}, { tt: { visibility: "city" } });
  assert.notEqual(evaluate(plain, "2027-04-27", 10 * 60, findPlace("Monroe, LA"), NOW).status, "open");
});

test("a drive under way at lunchtime gets a half hour for lunch, unless it ends at lunchtime", () => {
  const tex = findPlace("Texarkana, TX");
  const tyler = findPlace("Tyler, TX");
  const meeting = ev("tex", "2027-04-19", 11 * 60, 12 * 60, { city: "Texarkana, TX" });
  const withLunch = sched([meeting], {}, { tex: { visibility: "city" } });
  const noLunch = build({ from: "2027-04-01", to: "2027-04-30", events: [meeting], settings: { tex: { visibility: "city" } }, overrides: {}, requests: [], config: mergeConfig({ ...baseConfig, lunch: null }) });
  const firstOpen = (sc) => slotsFor(sc, "2027-04-19", tyler, NOW).find((x) => x.minutes >= 12 * 60 && x.status === "open");
  const plain = firstOpen(noLunch);
  const lunch = firstOpen(withLunch);
  assert.ok(plain && lunch);
  assert.equal(lunch.minutes, plain.minutes + 30, "the drive from Texarkana after noon allows for lunch");
  assert.equal(lunch.legIn.lunch, 30);
  assert.equal(lunch.legIn.total, leg(tex, tyler).total + 30);
  // Driving from home to a noon visit: he eats at or after it, so no extra time.
  const noon = evaluate(sched(), "2027-04-19", 12 * 60, tyler, NOW);
  assert.equal(noon.status, "open");
  assert.ok(!noon.legIn.lunch);
  // A morning drive that's over before 11:30 gets none either.
  assert.ok(!evaluate(sched(), "2027-04-19", 9 * 60, tyler, NOW).legIn.lunch);
});

test("days off take no visits and say so without saying where", () => {
  const s = sched2();
  const tex = findPlace("Texarkana, TX");
  assert.equal(evaluate(s, "2027-04-14", 10 * 60, tex, NOW).status, "closed");
  const c = checkSlot(s, "2027-04-14", 10 * 60, tex, NOW);
  assert.equal(c.message, "Steve isn't scheduling visits over the holidays.");
  assert.ok(c.alternatives.length && c.alternatives.every((a) => a.date < "2027-04-12" || a.date > "2027-04-16"));
  assert.equal(evaluate(s, "2027-04-19", 10 * 60, tex, NOW).status, "open");
});

test("a weekly stop he'd like to make pulls nearby visits to that day without blocking anything", () => {
  const s = sched2();
  const tyler = findPlace("Tyler, TX");
  // The coffee itself blocks nothing.
  assert.equal(evaluate(s, "2027-04-21", 8 * 60, findPlace("Texarkana, TX"), NOW).status, "open");
  const picks = suggestedDays(s, "2027-04-02", "2027-04-30", tyler, NOW);
  // The free Wednesdays come up, after the coffee; the Wednesday he's off doesn't.
  for (const date of ["2027-04-21", "2027-04-28"]) {
    const p = picks.find((x) => x.date === date);
    assert.ok(p, `${date} is suggested`);
    assert.ok(p.time >= "09:00", "after the coffee");
  }
  assert.ok(!picks.some((p) => p.date === "2027-04-14"), "not on a day off");
  // Without the coffee, a Tyler visit on those Wednesdays is a plain round trip and loses its pull.
  const plain = build({ from: "2027-04-01", to: "2027-04-30", events: [], settings: {}, overrides: {}, requests: [], config: mergeConfig({ ...baseConfig, anchors: [] }) });
  assert.ok(!suggestedDays(plain, "2027-04-02", "2027-04-30", tyler, NOW).every((p) => new Date(`${p.date}T12:00:00Z`).getUTCDay() === 3));
});
