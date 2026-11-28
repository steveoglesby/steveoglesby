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
  minNoticeHours: 48,
  bookAheadDays: 120,
  // Default visibility on the public calendar, by Google calendar.
  visibility: { jbs: "city", bcp: "public", church: "hidden", personal: "hidden" },
  holds: [],
  trips: [],
  venues: {}, // "Venue name": "City, ST" for calendar locations without a city
  calendarPlaces: {}, // calendar: "City, ST" for its events that have no location
  road: null, // { phone: "+1...", note, minMinutes }: show drives as "On the road" with a number to call
};

export function mergeConfig(stored) {
  const c = { ...DEFAULTS, ...(stored || {}) };
  c.visibility = { ...DEFAULTS.visibility, ...((stored && stored.visibility) || {}) };
  c.venues = { ...DEFAULTS.venues, ...((stored && stored.venues) || {}) };
  c.calendarPlaces = { ...DEFAULTS.calendarPlaces, ...((stored && stored.calendarPlaces) || {}) };
  return c;
}
