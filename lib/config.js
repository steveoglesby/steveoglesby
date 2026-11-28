// Scheduling settings. The generic defaults live here; Steve's own standing
// commitments (weekly holds, regular trips, where he stays) live in the D1
// config table under the key "schedule", so they never sit in this public
// repository. See docs/SITE.md for the shape.

export const DEFAULTS = {
  home: "New Boston, TX",
  meetingMinutes: 120, // a visit takes about two hours
  slotStep: 30,
  firstStart: "08:00", // earliest visit start
  lastStart: "19:00", // latest visit start
  dayStartHome: "06:00", // earliest he leaves home
  dayStartAway: "07:00", // earliest he leaves a hotel
  dayEndAway: "23:00", // latest he reaches a hotel
  overnightAfter: "17:00", // an evening commitment that ends after this...
  overnightIfDriveOver: 120, // ...and is more than this many minutes' drive from home means he stays nearby
  closedDays: [0], // Sunday: travel only, no visits
  tripOnlyDays: [6], // Saturday: visits only as part of a trip
  lunch: { from: "11:30", to: "13:30", minutes: 30 }, // a drive under way then gets a half hour for lunch
  minNoticeHours: 48,
  bookAheadDays: 120,
  // Default visibility on the public calendar, by Google calendar: "public" shows
  // full details, "city" shows only as Busy, "hidden" leaves it off.
  visibility: { jbs: "city", bcp: "public", church: "hidden", personal: "hidden" },
  holds: [],
  trips: [],
  venues: {}, // "Venue name": "City, ST" for calendar locations without a city
  calendarPlaces: {}, // calendar: "City, ST" for its events that have no location
};

export function mergeConfig(stored) {
  const c = { ...DEFAULTS, ...(stored || {}) };
  c.visibility = { ...DEFAULTS.visibility, ...((stored && stored.visibility) || {}) };
  c.venues = { ...DEFAULTS.venues, ...((stored && stored.venues) || {}) };
  c.calendarPlaces = { ...DEFAULTS.calendarPlaces, ...((stored && stored.calendarPlaces) || {}) };
  return c;
}
