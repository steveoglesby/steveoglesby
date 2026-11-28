// Builds a city list (city, state, lat, lon) for the states around Steve's territory
// from the zipcodes package, averaging each city's zip centroids.
const { codes } = require('zipcodes/lib/codes.js');
const STATES = new Set(['TX', 'LA', 'MS', 'AR', 'OK']);
const by = new Map();
for (const z of Object.values(codes)) {
  if (!STATES.has(z.state) || !z.city || typeof z.latitude !== 'number') continue;
  const name = z.city.replace(/\s+/g, ' ').trim().replace(/\b([a-z])/g, (m) => m.toUpperCase());
  const key = `${name}, ${z.state}`;
  const cur = by.get(key) || { n: 0, lat: 0, lon: 0 };
  cur.n++; cur.lat += z.latitude; cur.lon += z.longitude;
  by.set(key, cur);
}
const rows = [...by.entries()].map(([k, v]) => [k, +(v.lat / v.n).toFixed(4), +(v.lon / v.n).toFixed(4)]);
rows.sort((a, b) => a[0].localeCompare(b[0]));
process.stdout.write(JSON.stringify(rows));
