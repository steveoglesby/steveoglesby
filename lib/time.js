// Central-time helpers. Everything is stored as UTC milliseconds and shown in
// America/Chicago, which is where Steve's calendar lives.

export const TZ = "America/Chicago";
export const MIN = 60 * 1000;
export const DAY = 24 * 60 * MIN;

const partsFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  weekday: "short",
});

const DOW = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

// Wall-clock parts of a UTC instant in Central time.
export function localParts(ms) {
  const p = {};
  for (const { type, value } of partsFmt.formatToParts(new Date(ms))) p[type] = value;
  return {
    y: +p.year,
    m: +p.month,
    d: +p.day,
    hh: +p.hour,
    mm: +p.minute,
    dow: DOW[p.weekday],
    date: `${p.year}-${p.month}-${p.day}`,
    minutes: +p.hour * 60 + +p.minute,
  };
}

function offsetMinutes(ms) {
  const p = localParts(ms);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm);
  return Math.round((asUtc - Math.floor(ms / MIN) * MIN) / MIN);
}

// UTC instant for a Central wall-clock time ("2026-12-10", 14 * 60 + 30).
export function localToUtc(date, minutes = 0) {
  const [y, m, d] = date.split("-").map(Number);
  const wall = Date.UTC(y, m - 1, d, 0, 0) + minutes * MIN;
  let guess = wall - offsetMinutes(wall) * MIN;
  guess = wall - offsetMinutes(guess) * MIN;
  return guess;
}

export function localDate(ms) {
  return localParts(ms).date;
}

export function addDays(date, n) {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

export function dayOfWeek(date) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function isDate(s) {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
}

export function hhmm(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function parseHhmm(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s || "");
  if (!m) return null;
  const v = +m[1] * 60 + +m[2];
  return v >= 0 && v < 24 * 60 ? v : null;
}

// "2:30 PM"
export function clock(ms) {
  const { hh, mm } = localParts(ms);
  const h12 = ((hh + 11) % 12) + 1;
  return `${h12}:${String(mm).padStart(2, "0")} ${hh < 12 ? "AM" : "PM"}`;
}

export function clockFromMinutes(minutes) {
  const hh = Math.floor(minutes / 60) % 24;
  const mm = minutes % 60;
  const h12 = ((hh + 11) % 12) + 1;
  return `${h12}:${String(mm).padStart(2, "0")} ${hh < 12 ? "AM" : "PM"}`;
}

// "1 hr 35 min"
export function duration(minutes) {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (!h) return `${m} min`;
  if (!m) return `${h} hr`;
  return `${h} hr ${m} min`;
}
