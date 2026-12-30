// Builds lib/world.json, the Atlas page's world map: one SVG path per country
// (Natural Earth 1:50m via world-atlas, simplified), already projected onto a
// 1000-wide Natural Earth canvas, plus the globe's outline and graticule, and the projection's scale and translate so
// the page can place pins with the same projection. The US states (us-atlas) are
// drawn over the United States, in the same projection.
//
//   node scripts/build-world.mjs
//
// Only needs re-running to change the map's detail or projection.
import { readFileSync, writeFileSync } from "fs";
import { createRequire } from "module";
import { geoGraticule10, geoNaturalEarth1, geoPath } from "d3-geo";
import { feature } from "topojson-client";
import { presimplify, quantile, simplify } from "topojson-simplify";
import { ABBR } from "./us-states.mjs";

const require = createRequire(import.meta.url);
const topo = JSON.parse(readFileSync(require.resolve("world-atlas/countries-50m.json"), "utf8"));
const simple = simplify(presimplify(topo), quantile(presimplify(topo), 0.25));
const all = feature(simple, simple.objects.countries).features.filter((f) => f.properties.name !== "Antarctica");

const WIDTH = 1000;
const projection = geoNaturalEarth1().fitWidth(WIDTH, { type: "FeatureCollection", features: all });
const path = geoPath(projection).digits(1);
const [[, y0], [, y1]] = path.bounds({ type: "FeatureCollection", features: all });
const height = Math.ceil(y1 + Math.max(0, -y0)) + 2;

/**
 * Where a country's name goes: the middle of its biggest piece (so France's
 * label sits in France, not between it and French Guiana), and its drawn area,
 * so the page can show names only once a country is big enough on screen.
 */
function label(f, digits = 0) {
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
  return { lx: +lx.toFixed(1), ly: +ly.toFixed(1), a: +path.area(f).toFixed(digits) };
}

const countries = all
  // Ids are ISO numeric codes, which a few territories share with their country: keep them unique.
  .map((f, i) => ({ id: `${f.id ?? "x"}-${i}`, name: f.properties.name, d: path(f), ...label(f) }))
  .filter((c) => c.d);

// States are small at this scale, so they keep an extra decimal.
const usTopo = JSON.parse(readFileSync(require.resolve("us-atlas/states-10m.json"), "utf8"));
const usPre = presimplify(usTopo);
const us = simplify(usPre, quantile(usPre, 0.85));
path.digits(2);
const states = feature(us, us.objects.states)
  .features.filter((f) => ABBR[f.id])
  .map((f) => ({ id: `us-${f.id}`, name: f.properties.name, abbr: ABBR[f.id], d: path(f), ...label(f, 2) }));

const out = {
  width: WIDTH,
  height,
  scale: projection.scale(),
  translate: projection.translate(),
  sphere: path({ type: "Sphere" }),
  graticule: path(geoGraticule10()),
  countries,
  states,
};
writeFileSync(new URL("../lib/world.json", import.meta.url), JSON.stringify(out));
console.log(`${countries.length} countries, ${states.length} states, ${(JSON.stringify(out).length / 1024).toFixed(0)} KB, ${WIDTH}×${height}`);
