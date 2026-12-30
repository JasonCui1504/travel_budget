"use client";

import { geoAlbersUsa, geoNaturalEarth1 } from "d3-geo";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import world from "@/lib/world.json";

// A hand-drawn-style world map in SVG (Natural Earth countries, pre-projected
// by scripts/build-world.mjs): no tiles, no map service. Drag to pan, scroll or
// pinch to zoom. Countries with a pin are lit up: green where we've been,
// blue where a trip is only planned so far. The United States is drawn as its
// states, which light up one by one. The "United States" view swaps in a bigger
// map of just the states (scripts/build-us.mjs, loaded when first opened).

/** A country (world map) or state (US map), drawn in map units. */
type Shape = { id: string; name: string; d: string; lx: number; ly: number; a: number; abbr?: string };

/** The United States on the world map: drawn plain under its states, filling the lakes and any gaps along the borders. */
const USA = "United States of America";
/** One of the two maps: its canvas, projection and shapes. */
type MapData = {
  kind: "world" | "us";
  w: number;
  h: number;
  /** Where a place goes on this map, or null if it isn't on it (outside the US on the US map). */
  project: (lat: number, lng: number) => [number, number] | null;
  invert: (x: number, y: number) => { lat: number; lng: number } | null;
  shapes: Shape[];
  sphere?: string;
  graticule?: string;
  /** The US map's outer border, drawn thicker than the lines between states. */
  outline?: string;
};

function makeMap(
  kind: MapData["kind"],
  data: { width: number; height: number; scale: number; translate: number[] },
  projection: ReturnType<typeof geoNaturalEarth1> | ReturnType<typeof geoAlbersUsa>,
  rest: Pick<MapData, "shapes" | "sphere" | "graticule" | "outline">
): MapData {
  projection.scale(data.scale).translate(data.translate as [number, number]);
  return {
    kind,
    w: data.width,
    h: data.height,
    project: (lat, lng) => projection([lng, lat]),
    invert: (x, y) => {
      const ll = projection.invert?.([x, y]);
      return ll && Number.isFinite(ll[0]) && Math.abs(ll[1]) <= 90 ? { lat: ll[1], lng: ll[0] } : null;
    },
    ...rest,
  };
}

const WORLD = makeMap("world", world, geoNaturalEarth1(), {
  shapes: [...world.countries, ...world.states],
  sphere: world.sphere,
  graticule: world.graticule,
});

/** The US map's data is ~140 KB, so it's only fetched when the view is first opened. */
let usMap: Promise<MapData> | null = null;
function loadUs() {
  usMap ??= import("@/lib/us.json").then(({ default: us }) =>
    makeMap("us", us, geoAlbersUsa(), { shapes: us.states, outline: us.outline })
  );
  return usMap;
}

export type PlaceState = "been" | "planned" | "wish";
/** Which one colours a country holding several: the highest. */
const RANK: Record<PlaceState, number> = { been: 2, planned: 1, wish: 0 };

export type Pin = {
  id: number;
  lat: number;
  lng: number;
  label: string;
  count: number;
  /** Been there: a green dot. Planned (on a trip that hasn't started): a blue ring. On the wishlist: a pink star. */
  state: PlaceState;
};

/** Colours for places we've been (green), places planned (blue) and places we'd like to go (pink). */
const BEEN = "#7fd3a0";
const PLANNED = "#8ab4f8";
export const WISH = "#f28bc2";
/** A five-pointed star around 0,0, for wishlist pins. */
export const STAR = "M0-6.4 1.9-2.6 6.1-2 3 1 3.8 5.2 0 3.2-3.8 5.2-3 1-6.1-2-1.9-2.6Z";
/** A pin we think belongs on the map but isn't saved: drawn hollow, click to add it. */
export type SuggestedPin = { key: string; lat: number; lng: number; label: string };
/** Where to fly. Normally never zooms out; `exact` goes to zoom `k` (on the world map's scale) either way. */
export type MapFocus = { lat: number; lng: number; k?: number; exact?: boolean } | null;
type View = { x: number; y: number; k: number };

const MAX_K = 40;
/** The world map zooms in further over the US, where there are states to see (Rhode Island is tiny). */
const MAX_K_US = 160;
/** Roughly the US, coasts included: [west, south, east, north] of the lower 48, Alaska and Hawaii. */
const US_BOXES = [
  [-125.5, 24, -66, 49.5],
  [-180, 51, -129.5, 72],
  [-161, 18, -154, 23],
];
/** How far one can zoom in at a point (in map units). */
function maxZoom(map: MapData, x: number, y: number) {
  const ll = map.kind === "world" ? map.invert(x, y) : null;
  return ll && US_BOXES.some(([w, s, e, n]) => ll.lng >= w && ll.lng <= e && ll.lat >= s && ll.lat <= n) ? MAX_K_US : MAX_K;
}

/** Quick views: [west, south, east, north] in degrees, or the US map. */
const REGIONS: { id: string; label: string; box: [number, number, number, number] | null }[] = [
  { id: "world", label: "World", box: null },
  { id: "us", label: "United States", box: null },
  { id: "na", label: "North America", box: [-168, 7, -52, 72] },
  { id: "sa", label: "South America", box: [-82, -56, -34, 13] },
  { id: "eu", label: "Europe", box: [-25, 34, 42, 71] },
  { id: "af", label: "Africa", box: [-18, -35, 52, 38] },
  { id: "as", label: "Asia", box: [26, -11, 150, 62] },
  { id: "oc", label: "Oceania", box: [110, -48, 180, 0] },
];

/** Continent names, shown only on the zoomed-out map. */
const CONTINENTS: { name: string; lat: number; lng: number }[] = [
  { name: "North America", lat: 47, lng: -102 },
  { name: "South America", lat: -14, lng: -60 },
  { name: "Europe", lat: 54, lng: 18 },
  { name: "Africa", lat: 6, lng: 20 },
  { name: "Asia", lat: 46, lng: 92 },
  { name: "Oceania", lat: -26, lng: 134 },
];

/** Shorter names for labels. */
const SHORT: Record<string, string> = {
  [USA]: "United States",
  "Central African Rep.": "C. African Rep.",
  "Dem. Rep. Congo": "DR Congo",
  "Bosnia and Herz.": "Bosnia",
  "United Arab Emirates": "UAE",
};

const HOME: View = { x: 0, y: 0, k: 1 };

/** The view that fits a lat/lng box in the frame (of the world map). */
function fitBox([w, s, e, n]: [number, number, number, number]): View {
  // The projection curves, so sample the box rather than just its corners.
  const pts: [number, number][] = [];
  for (let i = 0; i <= 8; i++) {
    for (let j = 0; j <= 8; j++) pts.push(WORLD.project(s + ((n - s) * i) / 8, w + ((e - w) * j) / 8) ?? [0, 0]);
  }
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = Math.min(MAX_K, Math.max(1, Math.min(WORLD.w / (x1 - x0), WORLD.h / (y1 - y0)) * 0.94));
  return clampView({ k, x: WORLD.w / 2 - ((x0 + x1) / 2) * k, y: WORLD.h / 2 - ((y0 + y1) / 2) * k }, WORLD);
}
const clampView = (v: View, map: MapData): View => {
  const k = Math.min(MAX_K_US, Math.max(1, v.k));
  // Keep the map covering the frame (no panning off into empty space).
  const x = Math.min(0, Math.max(map.w - map.w * k, v.x));
  const y = Math.min(0, Math.max(map.h - map.h * k, v.y));
  return { x, y, k };
};

/** Places we've been within this distance of each other count as one area for hotspots. */
const AREA_KM = 100;

/** How a hotspot looks for an area visited n times (n ≥ 2): warmer and bigger the more visits. */
function heat(n: number): { id: string; r: number } {
  return { id: n >= 5 ? "heat-hot" : n >= 3 ? "heat-warm" : "heat-mild", r: Math.min(50, 12 + 7 * n) };
}

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/**
 * Areas we've been to more than once: places we've been (not planned or wishlist ones)
 * grouped within AREA_KM, each with how many places it holds. Also how many
 * places share each pin's area, for its label.
 */
function hotspots(pins: Pin[]) {
  const areas: { lat: number; lng: number; seed: Pin; ids: number[] }[] = [];
  for (const p of pins) {
    if (p.state !== "been") continue;
    const a = areas.find((x) => km(x.seed, p) < AREA_KM);
    if (a) {
      a.lat = (a.lat * a.ids.length + p.lat) / (a.ids.length + 1);
      a.lng = (a.lng * a.ids.length + p.lng) / (a.ids.length + 1);
      a.ids.push(p.id);
    } else {
      areas.push({ lat: p.lat, lng: p.lng, seed: p, ids: [p.id] });
    }
  }
  const visits = new Map<number, number>();
  for (const a of areas) for (const id of a.ids) visits.set(id, a.ids.length);
  return { spots: areas.filter((a) => a.ids.length > 1).map((a) => ({ lat: a.lat, lng: a.lng, n: a.ids.length })), visits };
}

/** The glows for hotspots: yellow-green for 2 visits, amber for 3–4, orange for 5 or more. */
function HeatGradients() {
  return (
    <>
      {[
        ["heat-mild", "#d6e67a", 0.55],
        ["heat-warm", "#f0c674", 0.65],
        ["heat-hot", "#f08a4b", 0.72],
      ].map(([id, color, o]) => (
        <radialGradient key={id} id={String(id)}>
          <stop offset="0%" stopColor={String(color)} stopOpacity={Number(o)} />
          <stop offset="45%" stopColor={String(color)} stopOpacity={Number(o) * 0.45} />
          <stop offset="100%" stopColor={String(color)} stopOpacity="0" />
        </radialGradient>
      ))}
    </>
  );
}

/** What the pins mean. */
function Legend() {
  return (
    <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-faint">
      <span className="flex items-center gap-1.5">
        <svg width="12" height="12" viewBox="-6 -6 12 12" aria-hidden>
          <circle r={4.2} fill={BEEN} stroke="#0a0e0d" strokeWidth={1.5} />
        </svg>
        Been there
      </span>
      <span className="flex items-center gap-1.5">
        <svg width="12" height="12" viewBox="-6 -6 12 12" aria-hidden>
          <circle r={4.4} fill="#0a0e0d" stroke={PLANNED} strokeWidth={1.8} />
          <circle r={1.5} fill={PLANNED} />
        </svg>
        Planned
      </span>
      <span className="flex items-center gap-1.5">
        <svg width="12" height="12" viewBox="-7 -7 14 14" aria-hidden>
          <path d={STAR} fill={WISH} />
        </svg>
        Wishlist
      </span>
      <span className="flex items-center gap-1.5">
        <svg width="12" height="12" viewBox="-6 -6 12 12" aria-hidden>
          <circle r={4.4} fill="none" stroke={BEEN} strokeWidth={1.2} strokeDasharray="2 1.6" />
        </svg>
        Suggested
      </span>
      <span className="flex items-center gap-1.5" title="Somewhere we've been more than once: the more visits, the warmer">
        <svg width="16" height="12" viewBox="-8 -6 16 12" aria-hidden>
          <defs>
            <radialGradient id="legend-heat">
              <stop offset="0%" stopColor="#f08a4b" stopOpacity="0.9" />
              <stop offset="50%" stopColor="#f0c674" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#d6e67a" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle r={6} fill="url(#legend-heat)" />
          <circle r={2.6} fill={BEEN} stroke="#0a0e0d" strokeWidth={1} />
        </svg>
        Hotspot
      </span>
    </div>
  );
}

export default function WorldMap({
  pins,
  selected,
  draft,
  adding,
  focus,
  suggested = [],
  onSelect,
  onPick,
  onSuggest,
}: {
  pins: Pin[];
  selected: number | null;
  /** A pin being placed (not saved yet). */
  draft: { lat: number; lng: number } | null;
  /** In "add a place" mode a click drops the draft pin instead of selecting. */
  adding: boolean;
  /** Bumped (new object) to fly the view to a point. */
  focus: MapFocus;
  suggested?: SuggestedPin[];
  onSelect: (id: number | null) => void;
  onPick: (p: { lat: number; lng: number; country: string }) => void;
  onSuggest?: (key: string) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const countryEls = useRef(new Map<string, SVGPathElement>());
  /** The map on show: the world, or the US once its data has loaded. */
  const [map, setMap] = useState<MapData>(WORLD);
  const [loadingUs, setLoadingUs] = useState(false);
  const [view, setView] = useState<View>(HOME);
  const [hover, setHover] = useState<number | null>(null);
  const [hoverSuggest, setHoverSuggest] = useState<string | null>(null);
  /** Countries holding a pin: "been" wins over "planned", and both over "wish". */
  const [visited, setVisited] = useState<Map<string, PlaceState>>(new Map());
  // Flights between views are animated frame by frame (not with a CSS
  // transition), so the names and pins are always drawn for where the map is
  // right now, not where it's heading.
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);
  const frame = useRef<number | null>(null);
  const stopFlying = useCallback(() => {
    if (frame.current != null) cancelAnimationFrame(frame.current);
    frame.current = null;
  }, []);
  const flyTo = useCallback(
    (target: View, on: MapData, from = viewRef.current) => {
      stopFlying();
      // Glide the centre and zoom (zooming at an even rate), easing out.
      const centre = (v: View) => [(on.w / 2 - v.x) / v.k, (on.h / 2 - v.y) / v.k];
      const [ax, ay] = centre(from);
      const [bx, by] = centre(target);
      const start = performance.now();
      // With reduced motion, jump straight there (on the next frame).
      const ms = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 1 : 550;
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / ms);
        const e = 1 - (1 - t) ** 3;
        const k = from.k * (target.k / from.k) ** e;
        const cx = ax + (bx - ax) * e;
        const cy = ay + (by - ay) * e;
        setView(t < 1 ? clampView({ k, x: on.w / 2 - cx * k, y: on.h / 2 - cy * k }, on) : target);
        frame.current = t < 1 ? requestAnimationFrame(step) : null;
      };
      frame.current = requestAnimationFrame(step);
    },
    [stopFlying]
  );
  useEffect(() => stopFlying, [stopFlying]);
  /** The quick view last picked; cleared once the map is moved by hand. */
  const [region, setRegion] = useState<string | null>("world");
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: number; pinch?: number; pin?: number; suggest?: string } | null>(null);
  // Map units per screen pixel, so pins and labels keep the same on-screen size on any screen.
  const [width, setWidth] = useState(1000);
  useEffect(() => {
    const el = svg.current!;
    const ro = new ResizeObserver(() => setWidth(Math.max(1, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const u = map.w / width;

  /** Switch between the world and US maps, starting zoomed out. */
  function show(next: MapData) {
    stopFlying();
    setMap(next);
    setView(HOME);
    viewRef.current = HOME;
  }
  function openUs() {
    setRegion("us");
    if (map.kind === "us") return flyTo(HOME, map);
    setLoadingUs(true);
    loadUs()
      .then(show)
      .finally(() => setLoadingUs(false));
  }

  // Which countries (or states) hold a pin: point-in-shape on the drawn paths themselves.
  useEffect(() => {
    const lit = new Map<string, PlaceState>();
    // A coastal city can sit just off the simplified coastline, so also try a few points around it.
    const around = [[0, 0], ...Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)])];
    for (const p of pins) {
      const xy = map.project(p.lat, p.lng);
      if (!xy) continue;
      const [x, y] = xy;
      let found: string | null = null;
      for (const r of [0, 0.6, 1.2]) {
        for (const [dx, dy] of r ? around.slice(1) : around.slice(0, 1)) {
          for (const [id, el] of countryEls.current) {
            if (el.isPointInFill(new DOMPoint(x + dx * r, y + dy * r))) {
              found = id;
              break;
            }
          }
          if (found) break;
        }
        if (found) break;
      }
      if (!found) continue;
      const had = lit.get(found);
      if (!had || RANK[p.state] > RANK[had]) lit.set(found, p.state);
    }
    // Reads the drawn shapes, so it can only run after they're in the DOM.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setVisited(lit);
  }, [pins, map]);

  // Fly to a newly requested point (noticed while rendering; the flight starts in an effect).
  // A place outside the US takes the US map back to the world map first.
  const [flewTo, setFlewTo] = useState<typeof focus>(null);
  const [flight, setFlight] = useState<{ to: View; on: MapData; from?: View } | null>(null);
  if (focus !== flewTo) {
    setFlewTo(focus);
    if (focus) {
      const xy = map.project(focus.lat, focus.lng);
      const on = xy ? map : WORLD;
      const [px, py] = xy ?? WORLD.project(focus.lat, focus.lng) ?? [0, 0];
      // The US map starts out about four times closer than the world map.
      const k = focus.exact ? Math.max(1, (focus.k ?? 4) / (on.kind === "us" ? 4 : 1)) : Math.max(xy ? view.k : 1, focus.k ?? 4);
      setRegion(null);
      if (!xy) {
        setMap(WORLD);
        setView(HOME);
      }
      setFlight({ to: clampView({ k, x: on.w / 2 - px * k, y: on.h / 2 - py * k }, on), on, from: xy ? undefined : HOME });
    }
  }
  useEffect(() => {
    if (flight) flyTo(flight.to, flight.on, flight.from);
  }, [flight, flyTo]);

  /** A screen point in map (viewBox) units. */
  function toSvg(clientX: number, clientY: number): [number, number] {
    const el = svg.current!;
    const m = el.getScreenCTM();
    if (!m) return [0, 0];
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return [p.x, p.y];
  }

  const zoomAt = useCallback(
    (cx: number, cy: number, factor: number, smooth = false) => {
      setRegion(null);
      const zoomed = (v: View) => {
        // Zoomed in on the US and dragged elsewhere, the map keeps its zoom but goes no closer.
        const cap = Math.max(v.k, maxZoom(map, (cx - v.x) / v.k, (cy - v.y) / v.k));
        const k = Math.min(cap, Math.max(1, v.k * factor));
        const f = k / v.k;
        return clampView({ k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f }, map);
      };
      if (smooth) return flyTo(zoomed(viewRef.current), map);
      stopFlying();
      setView(zoomed);
    },
    [flyTo, stopFlying, map]
  );

  // Wheel zoom needs a non-passive listener to stop the page scrolling.
  useEffect(() => {
    const el = svg.current!;
    function wheel(e: WheelEvent) {
      e.preventDefault();
      const m = el.getScreenCTM();
      if (!m) return;
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
      zoomAt(p.x, p.y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)));
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoomAt]);

  function down(e: React.PointerEvent) {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // Read the pin now: once the pointer is captured, later events target the svg.
    const pin = (e.target as Element).closest("[data-pin]");
    const suggest = (e.target as Element).closest("[data-suggest]")?.getAttribute("data-suggest") ?? undefined;
    if (pointers.current.size === 1) gesture.current = { moved: 0, pin: pin ? Number(pin.getAttribute("data-pin")) : undefined, suggest };
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = { moved: 99, pinch: Math.hypot(a.x - b.x, a.y - b.y) };
    }
    stopFlying();
  }

  function move(e: React.PointerEvent) {
    const prev = pointers.current.get(e.pointerId);
    if (!prev || !gesture.current) return;
    const now = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, now);
    if (pointers.current.size === 2 && gesture.current.pinch) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const [cx, cy] = toSvg((a.x + b.x) / 2, (a.y + b.y) / 2);
      zoomAt(cx, cy, d / gesture.current.pinch);
      gesture.current.pinch = d;
      return;
    }
    const [x0, y0] = toSvg(prev.x, prev.y);
    const [x1, y1] = toSvg(now.x, now.y);
    gesture.current.moved += Math.hypot(now.x - prev.x, now.y - prev.y);
    if (gesture.current.moved > 6) setRegion(null);
    setView((v) => clampView({ ...v, x: v.x + x1 - x0, y: v.y + y1 - y0 }, map));
  }

  function up(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (pointers.current.size > 0) return;
    gesture.current = null;
    if (!g || g.moved > 6) return; // a drag, not a click
    if (g.suggest != null) {
      onSuggest?.(g.suggest);
      return;
    }
    if (g.pin != null && !adding) {
      onSelect(g.pin);
      return;
    }
    const [sx, sy] = toSvg(e.clientX, e.clientY);
    const mx = (sx - view.x) / view.k;
    const my = (sy - view.y) / view.k;
    if (!adding) {
      onSelect(null);
      return;
    }
    const ll = map.invert(mx, my);
    if (!ll) return;
    let country = "";
    for (const c of map.shapes) {
      if (countryEls.current.get(c.id)?.isPointInFill(new DOMPoint(mx, my))) {
        country = c.name;
        break;
      }
    }
    // The US map only takes pins inside a state (its insets have nothing around them).
    if (map.kind === "us" && !country) return;
    onPick({ ...ll, country });
  }

  const shown = useMemo(() => {
    // Selected pin and hovered pin draw last, on top.
    const order = (p: Pin) => (p.id === selected ? 2 : p.id === hover ? 1 : 0);
    return [...pins].sort((a, b) => order(a) - order(b) || b.lat - a.lat);
  }, [pins, selected, hover]);

  /** Where a place is on screen (in viewBox units), or null if it isn't on this map. */
  const at = (lat: number, lng: number): [number, number] | null => {
    const xy = map.project(lat, lng);
    return xy && [view.x + xy[0] * view.k, view.y + xy[1] * view.k];
  };
  const labels = useMemo(() => {
    const out: { key: string; text: string; x: number; y: number; continent?: boolean; lit?: PlaceState }[] = [];
    if (map.kind === "world" && view.k < 1.7) {
      for (const c of CONTINENTS) {
        const [px, py] = map.project(c.lat, c.lng) ?? [0, 0];
        out.push({ key: c.name, text: c.name, x: view.x + px * view.k, y: view.y + py * view.k, continent: true });
      }
      return out;
    }
    // Biggest first; a name is skipped if its shape is too small for it on screen or it would overlap one already placed.
    // A state too small for its name gets its postal code (NY, NJ) instead.
    const placed: [number, number, number, number][] = [];
    const px2 = (view.k / u) ** 2; // map-unit area → screen px²
    const fits = (text: string, areaPx: number, min: number) => {
      const wPx = text.length * 5.6 + 6;
      return areaPx >= min && areaPx >= wPx * wPx * 0.45 ? wPx : null;
    };
    // On the world map the states are named once a middling one has room for its postal code; until then it's "United States".
    const kansas = map.shapes.find((c) => c.abbr === "KS");
    const nameStates = !!kansas && kansas.a * px2 >= 150;
    for (const c of [...map.shapes].sort((a, b) => b.a - a.a)) {
      if (map.kind === "world" && (c.abbr ? !nameStates : c.name === USA && nameStates)) continue;
      const areaPx = c.a * px2;
      const name = SHORT[c.name] ?? c.name;
      let text = name;
      let wPx = fits(name, areaPx, 700);
      if (wPx == null && c.abbr) {
        text = c.abbr;
        wPx = fits(c.abbr, areaPx, 150);
      }
      if (wPx == null) continue;
      const x = view.x + c.lx * view.k;
      const y = view.y + c.ly * view.k;
      const hw = (wPx / 2) * u;
      const hh = 7 * u;
      // Whole names only: none cut off at the frame's edge.
      if (x - hw < 0 || x + hw > map.w || y - hh < 0 || y + hh > map.h) continue;
      const box: [number, number, number, number] = [x - hw, y - hh, x + hw, y + hh];
      if (placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
      placed.push(box);
      out.push({ key: c.id, text, x, y, lit: visited.get(c.id) });
    }
    return out;
  }, [map, view, u, visited]);

  const heatmap = useMemo(() => hotspots(pins), [pins]);
  const hoveredPin = pins.find((p) => p.id === (hover ?? selected));
  const visits = hoveredPin ? (heatmap.visits.get(hoveredPin.id) ?? 1) : 1;
  const hovered: { lat: number; lng: number; label: string } | undefined =
    suggested.find((s) => s.key === hoverSuggest) ??
    (hoveredPin && { ...hoveredPin, label: visits > 1 ? `${hoveredPin.label} · ${visits} visits around here` : hoveredPin.label });

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="-mx-1 flex min-w-0 gap-1 overflow-x-auto px-1 pb-0.5 text-xs" role="group" aria-label="Map views">
        {REGIONS.map((r) => (
          <button
            key={r.id}
            onClick={() => {
              if (r.id === "us") return openUs();
              // Back on the world map, its views start from the whole world.
              const from = map.kind === "world" ? undefined : HOME;
              if (from) show(WORLD);
              flyTo(r.box ? fitBox(r.box) : HOME, WORLD, from);
              setRegion(r.id);
            }}
            onPointerEnter={r.id === "us" ? () => void loadUs() : undefined}
            aria-pressed={region === r.id}
            aria-busy={r.id === "us" && loadingUs}
            className={`shrink-0 rounded-full border px-3 py-1 whitespace-nowrap ${
              region === r.id ? "border-[#7fd3a0] bg-[#7fd3a0] font-medium text-[#0a0e0d]" : "border-line text-subtle hover:border-accent hover:text-prose"
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>
        <Legend />
      </div>

      <div
        className={`relative overflow-hidden rounded-lg border bg-[#090d0c] transition-shadow ${
          adding ? "border-[#f0c674] shadow-[0_0_0_1px_#f0c674,0_0_24px_-4px_rgba(240,198,116,0.45)]" : "border-line"
        }`}
      >
      <svg
        ref={svg}
        viewBox={`0 0 ${map.w} ${map.h}`}
        className={`block h-auto w-full touch-none select-none ${adding ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing"}`}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          gesture.current = null;
        }}
        role="img"
        aria-label={map.kind === "us" ? "Map of the US states we've been to" : "World map of the places we've been"}
      >
        <defs>
          <HeatGradients />
          <radialGradient id="atlas-glow">
            <stop offset="0%" stopColor="#7fd3a0" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#7fd3a0" stopOpacity="0" />
          </radialGradient>
        </defs>
        <g
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, transformOrigin: "0 0" }}
        >
          {/* The sea: a touch of blue-green inside the globe's outline, so the land reads clearly. */}
          {map.sphere ? (
            <path d={map.sphere} fill="#0d1a1a" stroke="#1c2b29" strokeWidth={0.8 / view.k} />
          ) : (
            <rect width={map.w} height={map.h} fill="#0d1a1a" />
          )}
          {map.graticule && <path d={map.graticule} fill="none" stroke="#172624" strokeWidth={0.5 / view.k} />}
          {map.shapes.map((c) => {
            // Close up, the plain US shape's rougher coast would peek out from under the states.
            if (c.name === USA && view.k > 12) return null;
            const state = visited.get(c.id);
            const lit = !!state;
            const fill = state === "been" ? "#2f6247" : state === "planned" ? "#263a4c" : state === "wish" ? "#46293c" : "#25342c";
            return (
              <path
                key={`${map.kind}-${c.id}`}
                ref={(el) => {
                  // Pins and clicks in the US belong to a state.
                  if (el && c.name !== USA) countryEls.current.set(c.id, el);
                  else countryEls.current.delete(c.id);
                }}
                d={c.d}
                fill={fill}
                // States get the solid, even borders of a classic US map; countries a lighter line.
                stroke={map.kind === "us" ? "#7d978a" : state === "been" ? "#5aa27a" : state === "planned" ? "#5b82ad" : state === "wish" ? "#a8688c" : c.abbr ? "#5f7a6c" : "#3e5147"}
                // (The state lines keep the same thickness on screen at any size: ~1.3px.)
                strokeWidth={(map.kind === "us" ? 1.3 * u : lit ? 0.8 : c.abbr ? 0.5 : 0.55) / view.k}
                strokeLinejoin="round"
              >
                <title>{c.name}</title>
              </path>
            );
          })}
          {map.outline && (
            <path d={map.outline} fill="none" stroke="#a3bcae" strokeWidth={(2.1 * u) / view.k} strokeLinejoin="round" pointerEvents="none" />
          )}
        </g>

        {/* Hotspots: a warm glow under areas we've been to more than once, bigger and warmer with each visit. */}
        <g pointerEvents="none" style={{ mixBlendMode: "screen" }}>
          {heatmap.spots.map((h) => {
            const xy = at(h.lat, h.lng);
            if (!xy) return null;
            const [x, y] = xy;
            const { id, r } = heat(h.n);
            return <circle key={`${h.lat},${h.lng}`} transform={`translate(${x} ${y}) scale(${u})`} r={r} fill={`url(#${id})`} />;
          })}
        </g>

        {/* Names stay the same size at every zoom too: continents when zoomed out, then countries big enough to hold theirs. */}
        <g pointerEvents="none">
          {labels.map((l) => (
            <text
              key={l.key}
              transform={`translate(${l.x} ${l.y}) scale(${u})`}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize={l.continent ? 10.5 : 10}
              letterSpacing={l.continent ? "0.18em" : undefined}
              fontWeight={l.continent ? 600 : 400}
              fill={l.continent ? "#6f8f7f" : l.lit === "been" ? "#c9e6d3" : l.lit === "planned" ? "#c8daf5" : l.lit === "wish" ? "#f6cfe4" : "#94ab9f"}
              stroke="#0d1a1a"
              strokeWidth={3}
              strokeLinejoin="round"
              paintOrder="stroke"
            >
              {l.continent ? l.text.toUpperCase() : l.text}
            </text>
          ))}
        </g>

        {/* Pins stay the same size at every zoom, so they're drawn outside the scaled group. */}
        <g>
          {suggested.map((s) => {
            const xy = at(s.lat, s.lng);
            if (!xy) return null;
            const [x, y] = xy;
            const hot = s.key === hoverSuggest;
            return (
              <g
                key={s.key}
                data-suggest={s.key}
                transform={`translate(${x} ${y}) scale(${u})`}
                style={{ cursor: "pointer" }}
                onPointerEnter={() => setHoverSuggest(s.key)}
                onPointerLeave={() => setHoverSuggest((h) => (h === s.key ? null : h))}
              >
                <circle r={10} fill="transparent" />
                <circle
                  r={hot ? 6.5 : 5}
                  fill={hot ? "#7fd3a033" : "#0a0e0d88"}
                  stroke="#7fd3a0"
                  strokeWidth={1.4}
                  strokeDasharray="2.2 1.8"
                  opacity={hot ? 1 : 0.8}
                />
                <text y={hot ? 2.6 : 2.2} textAnchor="middle" fontSize={hot ? 8 : 7} fill="#7fd3a0" pointerEvents="none">
                  +
                </text>
              </g>
            );
          })}
          {shown.map((p) => {
            const xy = at(p.lat, p.lng);
            if (!xy) return null;
            const [x, y] = xy;
            const on = p.id === selected;
            const hot = on || p.id === hover;
            return (
              <g
                key={p.id}
                data-pin={p.id}
                transform={`translate(${x} ${y}) scale(${u})`}
                style={{ cursor: adding ? "crosshair" : "pointer" }}
                onPointerEnter={() => setHover(p.id)}
                onPointerLeave={() => setHover((h) => (h === p.id ? null : h))}
              >
                <circle r={9} fill="transparent" />
                {p.state === "wish" ? (
                  <>
                    {hot && <circle r={13} fill={WISH} opacity={0.18} />}
                    <path d={STAR} transform={hot ? "scale(1.25)" : undefined} fill={on ? "#ffe6f3" : WISH} stroke="#0a0e0d" strokeWidth={1.5} strokeLinejoin="round" paintOrder="stroke" />
                  </>
                ) : p.state === "planned" ? (
                  // Planned: an open blue ring with a dot, no glow — not been there yet.
                  <>
                    {hot && <circle r={13} fill={PLANNED} opacity={0.15} />}
                    <circle r={hot ? 6 : 4.8} fill={on ? "#dbe8fb" : "#0a0e0d"} stroke={PLANNED} strokeWidth={2} />
                    <circle r={1.7} fill={on ? "#0a0e0d" : PLANNED} />
                  </>
                ) : (
                  <>
                    <circle r={hot ? 16 : 11} fill="url(#atlas-glow)" />
                    <circle r={hot ? 5.5 : 4.2} fill={on ? "#e8fff0" : BEEN} stroke="#0a0e0d" strokeWidth={1.5} />
                    {p.count > 0 && !hot && <circle r={1.6} fill="#0a0e0d" />}
                  </>
                )}
              </g>
            );
          })}
          {draft &&
            (() => {
              const xy = at(draft.lat, draft.lng);
              if (!xy) return null;
              const [x, y] = xy;
              return (
                <g transform={`translate(${x} ${y}) scale(${u})`} pointerEvents="none">
                  <circle r={10} fill="none" stroke="#f0c674" strokeWidth={1.5} strokeDasharray="3 3" />
                  <circle r={4.5} fill="#f0c674" stroke="#0a0e0d" strokeWidth={1.5} />
                </g>
              );
            })()}
        </g>

        {hovered &&
          (() => {
            const xy = at(hovered.lat, hovered.lng);
            if (!xy) return null;
            const [x, y] = xy;
            if (x < 0 || x > map.w || y < 0 || y > map.h) return null;
            const w = Math.min(360, hovered.label.length * 6.4 + 18);
            const left = Math.min(map.w - (w + 4) * u, Math.max(4 * u, x - (w / 2) * u));
            const top = y - 34 * u < 4 * u ? y + 14 * u : y - 34 * u;
            return (
              <g pointerEvents="none" transform={`translate(${left} ${top}) scale(${u})`}>
                <rect width={w} height={22} rx={3} fill="#141c17" stroke="#2c3a32" />
                <text x={w / 2} y={15} textAnchor="middle" fontSize={11.5} fill="#deeade">
                  {hovered.label.length > 56 ? hovered.label.slice(0, 55) + "…" : hovered.label}
                </text>
              </g>
            );
          })()}
      </svg>

      <div className="absolute right-2 bottom-2 flex flex-col overflow-hidden rounded border border-line bg-surface text-subtle">
        {[
          { label: "+", title: "Zoom in", f: 1.8 },
          { label: "−", title: "Zoom out", f: 1 / 1.8 },
        ].map((b) => (
          <button
            key={b.label}
            title={b.title}
            onClick={() => zoomAt(map.w / 2, map.h / 2, b.f, true)}
            className="h-7 w-7 border-b border-line text-sm leading-none hover:bg-lift hover:text-prose sm:h-8 sm:w-8 sm:text-base"
          >
            {b.label}
          </button>
        ))}
        <button
          title={map.kind === "us" ? "All of the US" : "Whole world"}
          onClick={() => {
            flyTo(HOME, map);
            setRegion(map.kind === "us" ? "us" : "world");
          }}
          className="h-7 w-7 text-xs hover:bg-lift hover:text-prose sm:h-8 sm:w-8"
        >
          ⤢
        </button>
      </div>
      {adding && (
        <div className="pointer-events-none absolute top-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-[#f0c674]/50 bg-[#141c17]/95 px-4 py-1.5 text-sm whitespace-nowrap text-[#f0c674] shadow-lg">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#f0c674] opacity-60" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#f0c674]" />
          </span>
          {draft ? "Pin dropped — click again to move it" : "Click the map to drop the pin"}
        </div>
      )}
      </div>
    </div>
  );
}
