// Drive-time estimates between towns, with no map service.
//
// Road miles are 1.25 x the straight-line distance for trips up to 150 miles,
// easing to 1.08 x by 400 miles (long West Texas runs are nearly straight on
// I-20). Average speed
// rises with trip length (town streets for short hops, highway for long
// ones): 47 mph for a short trip, approaching 68 mph on long interstate runs.
// Five minutes are added for parking and walking in, and every leg is padded
// by 10%, never less than 15 minutes, rounded up to the next 5 minutes.
// Checked against known trips, the estimate runs a little long, which is the
// safe side for a schedule.

import { localParts, localToUtc, parseHhmm, MIN } from "./time.js";

export const UNKNOWN_DRIVE = 120; // minutes assumed when a place can't be found
export const MIN_PAD = 15;

const R = 3958.8; // earth radius, miles

export function straightMiles(a, b) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function roadMiles(a, b) {
  const s = straightMiles(a, b);
  const factor = 1.08 + 0.17 * Math.min(1, Math.max(0, (400 - s) / 250));
  return s * factor;
}

function known(p) {
  return p && Number.isFinite(p.lat) && Number.isFinite(p.lon);
}

// Driving minutes, before padding. Same place (under a mile) is 0.
export function driveMinutes(a, b) {
  if (!known(a) || !known(b)) return UNKNOWN_DRIVE;
  const road = roadMiles(a, b);
  if (road < 1) return 0;
  const mph = 47 + 21 * (1 - Math.exp(-road / 90));
  return Math.round((road / mph) * 60 + 5);
}

export function padFor(drive) {
  if (drive <= 0) return 0;
  return Math.max(MIN_PAD, Math.ceil((drive * 0.1) / 5) * 5);
}

// { miles, drive, pad, total, estimated } where total = drive + pad, rounded
// up to the next 5 minutes. estimated is false when a place wasn't known and
// the two-hour default was used.
export function leg(a, b) {
  const estimated = known(a) && known(b);
  const drive = driveMinutes(a, b);
  const pad = padFor(drive);
  const total = drive ? Math.ceil((drive + pad) / 5) * 5 : 0;
  const miles = estimated ? Math.round(roadMiles(a, b)) : null;
  return { miles, drive, pad, total, estimated };
}

// Lunch on the road: a drive that's under way during the lunch window
// (config.lunch, 11:30 to 1:30 by default) gets a half hour more, unless it
// ends in that window, where he'll eat at or after what he's driving to.
// The leg then carries lunch: minutes, and total includes it.
export const LUNCH = { from: "11:30", to: "13:30", minutes: 30 };

function lunchFits(start, end, lunch) {
  for (const d of new Set([localParts(start).date, localParts(end).date])) {
    const a = localToUtc(d, parseHhmm(lunch.from));
    const b = localToUtc(d, parseHhmm(lunch.to));
    if (end >= a && end <= b) return false; // arrives at lunchtime, or at a 1:30 lunch
    if (start < b && end > a) return true;
  }
  return false;
}

function withLunch(l, start, end, lunch) {
  if (!lunch || !lunch.minutes || !l.total || !lunchFits(start, end, lunch)) return l;
  return { ...l, lunch: lunch.minutes, total: l.total + lunch.minutes };
}

// The drive from a to b when he leaves at departAt (UTC ms).
export function legLeaving(a, b, departAt, lunch = LUNCH) {
  const l = leg(a, b);
  return withLunch(l, departAt, departAt + l.total * MIN, lunch);
}

// The drive from a to b when he has to be there by arriveBy (UTC ms).
export function legArriving(a, b, arriveBy, lunch = LUNCH) {
  const l = leg(a, b);
  return withLunch(l, arriveBy - l.total * MIN, arriveBy, lunch);
}
