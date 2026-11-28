// City list for the visit page: GeoNames towns (pop 1,000+) plus zip-code towns,
// for TX, LA, MS, AR and OK. Output rows: ["City, ST", lat, lon].
const zipRows = require('./places.json');
const geo = require('cities.json').filter((x) => x.country === 'US' && ['TX', 'LA', 'MS', 'AR', 'OK'].includes(x.admin1));
const zip = new Map(zipRows.map((r) => [r[0].toLowerCase(), r]));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const groups = new Map();
for (const g of geo) {
  const key = `${g.name}, ${g.admin1}`;
  (groups.get(key) || groups.set(key, []).get(key)).push([+g.lat, +g.lng]);
}
const out = new Map();
for (const [key, pts] of groups) {
  let best = pts[0];
  const z = zip.get(key.toLowerCase());
  if (z && pts.length > 1) best = pts.reduce((a, p) => (dist(p, [z[1], z[2]]) < dist(a, [z[1], z[2]]) ? p : a), pts[0]);
  out.set(key.toLowerCase(), [key, +best[0].toFixed(4), +best[1].toFixed(4)]);
}
for (const r of zipRows) if (!out.has(r[0].toLowerCase())) out.set(r[0].toLowerCase(), r);
const rows = [...out.values()].sort((a, b) => a[0].localeCompare(b[0]));
process.stdout.write(JSON.stringify(rows));
