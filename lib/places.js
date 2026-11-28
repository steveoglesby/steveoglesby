// Town lookup for TX, LA, MS, AR and OK (built by scripts/build-places.cjs).
// City locations: GeoNames (CC BY 4.0) and US zip-code centroids.
import rows from "./places-data.js";

const byKey = new Map(rows.map(([name, lat, lon]) => [name.toLowerCase(), { name, lat, lon }]));

export const HOME = { name: "New Boston, TX", ...pick("New Boston, TX") };
export const CHURCH = { name: "Texarkana, TX", ...pick("Texarkana, TX") };

function pick(name) {
  const p = byKey.get(name.toLowerCase());
  return { lat: p.lat, lon: p.lon };
}

// "Tyler, TX" -> { name, lat, lon } or null.
export function findPlace(name) {
  if (typeof name !== "string") return null;
  const clean = name.replace(/\s+/g, " ").trim().toLowerCase();
  return byKey.get(clean) || null;
}

// Finds "City, ST" inside a free-text calendar location, for example
// "1601 Spring St, Shreveport, LA 71101, United States".
export function placeFromLocation(text) {
  if (!text) return null;
  const flat = text.replace(/\n/g, ", ");
  const re = /([A-Za-z][A-Za-z .'-]{1,40}),\s*(TX|LA|MS|AR|OK)\b/g;
  let m;
  let found = null;
  while ((m = re.exec(flat))) {
    const city = m[1].split(",").pop().replace(/^\s*\d+\s+/, "").trim();
    // Try the longest trailing run of words that names a known town.
    const words = city.split(/\s+/);
    for (let i = 0; i < words.length; i++) {
      const p = findPlace(`${words.slice(i).join(" ")}, ${m[2]}`);
      if (p) {
        found = p;
        break;
      }
    }
  }
  return found;
}
