// Copies public/assets/places.json into lib/places-data.js so the server code
// can import it without JSON import attributes.
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const rows = JSON.parse(fs.readFileSync(path.join(root, "public/assets/places.json"), "utf8"));
fs.writeFileSync(
  path.join(root, "lib/places-data.js"),
  "// Generated from public/assets/places.json by scripts/build-places-module.cjs. Do not edit.\n" +
    "// Town names and locations: GeoNames (CC BY 4.0) and US zip-code centroids.\n" +
    "export default " + JSON.stringify(rows) + ";\n"
);
