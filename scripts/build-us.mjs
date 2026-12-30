// Builds lib/us.json, the Atlas page's United States map: one SVG path per
// state (us-atlas, from the Census Bureau's 1:10m cartographic boundaries,
// simplified), projected with d3's Albers USA (the usual US map: Alaska and
// Hawaii in insets, bottom left) onto a 1000-wide canvas, with each state's
// label point, drawn area and postal code. The page places pins with the
// same projection from the stored scale and translate.
//
//   node scripts/build-us.mjs
//
// Only needs re-running to change the map's detail.
import { readFileSync, writeFileSync } from "fs";
import { createRequire } from "module";
import { geoAlbersUsa, geoPath } from "d3-geo";
import { feature, mesh } from "topojson-client";
import { presimplify, quantile, simplify } from "topojson-simplify";
import { ABBR } from "./us-states.mjs";

const require = createRequire(import.meta.url);
const topo = JSON.parse(readFileSync(require.resolve("us-atlas/states-10m.json"), "utf8"));
const pre = presimplify(topo);
const simple = simplify(pre, quantile(pre, 0.5));

// Only the 50 states and DC: Albers USA has no place for the territories.
const all = feature(simple, simple.objects.states).features.filter((f) => ABBR[f.id]);
const WIDTH = 1000;
const projection = geoAlbersUsa().fitWidth(WIDTH, { type: "FeatureCollection", features: all });
const path = geoPath(projection).digits(1);
const [[, y0], [, y1]] = path.bounds({ type: "FeatureCollection", features: all });
const height = Math.ceil(y1 + Math.max(0, -y0)) + 4;

/** Where a state's name goes (the middle of its biggest piece), and its drawn area. */
function label(f) {
  const polys = f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : [f.geometry.coordinates];
  let best = null;
  let bestArea = -1;
  for (const coordinates of polys) {
    const piece = { type: "Feature", geometry: { type: "Polygon", coordinates } };
    const a = path.area(piece);
    if (a > bestArea) {
      best = piece;
      bestArea = a;
    }
  }
  const [lx, ly] = path.centroid(best);
  return { lx: +lx.toFixed(1), ly: +ly.toFixed(1), a: Math.round(path.area(f)) };
}

const states = all
  .map((f) => ({ id: f.id, name: f.properties.name, abbr: ABBR[f.id], d: path(f), ...label(f) }))
  .filter((s) => s.d);
const out = {
  width: WIDTH,
  height,
  scale: projection.scale(),
  translate: projection.translate(),
  // The country's outline (thicker than the lines between states).
  outline: path(mesh(simple, simple.objects.states, (a, b) => a === b)),
  states,
};
writeFileSync(new URL("../lib/us.json", import.meta.url), JSON.stringify(out));
console.log(`${states.length} states, ${(JSON.stringify(out).length / 1024).toFixed(0)} KB, ${WIDTH}×${height}`);
