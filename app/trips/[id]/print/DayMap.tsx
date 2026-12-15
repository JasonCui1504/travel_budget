"use client";

import { useEffect, useState } from "react";
import type { Leg, MapData, Stop } from "@/lib/geo";

// A static map of one day for the printed itinerary: OpenStreetMap tiles,
// the day's roads and numbered stops, drawn as one SVG with a fixed viewBox.
// Unlike a live Leaflet map it scales to whatever width the column or paper
// gives it and prints exactly as shown.

/** Logical size of the map; the SVG scales it to its box. */
const VW = 480;
const VH = 270;
const PAD = 26;
const TILE = 256;
const ROUTE = "#2f6fd0";
const FLIGHT = "#7a8a84";

/** Whether a stop belongs to this day (a night's stay is also the start of the next day). */
export const onDay = (s: Stop, d: string) => s.date === d || (!!s.until && s.date <= d && d <= s.until);

const norm = (q: string) => q.trim().replace(/\s+/g, " ").toLowerCase();

/** The trip's stops and legs, re-asked while the server is still finding places. */
export function useTripMap(tripId: number, enabled: boolean) {
  const [data, setData] = useState<MapData | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let stop = false;
    let tries = 0;
    async function load() {
      try {
        const res = await fetch(`/api/trips/${tripId}/map`);
        if (!res.ok) throw new Error();
        const d = (await res.json()) as MapData;
        if (stop) return;
        setData(d);
        if (d.pending > 0 && ++tries < 20) setTimeout(load, 1500);
      } catch {
        if (!stop) setFailed(true);
      }
    }
    load();
    return () => {
      stop = true;
    };
  }, [tripId, enabled]);
  return { data, failed };
}

/** One day's stops in order, numbered (stays aren't: they're the "H" pin). */
export function dayStops(data: MapData | null, date: string) {
  // A day that starts and ends at the same stay shows it once.
  const stays = new Set<string>();
  const stops = (data?.stops ?? []).filter((s) => {
    if (!onDay(s, date)) return false;
    if (!s.hotel) return true;
    const k = `${s.lat.toFixed(4)},${s.lng.toFixed(4)}`;
    return !stays.has(k) && !!stays.add(k);
  });
  let n = 0;
  return stops.map((s) => ({ stop: s, n: s.hotel ? 0 : ++n }));
}

/** The number an event's location has on its day's map, or 0. */
export function stopNumber(day: ReturnType<typeof dayStops>, location: string, startHour: number): number {
  if (!location.trim()) return 0;
  const same = day.filter((x) => !x.stop.hotel && norm(x.stop.location) === norm(location));
  if (same.length === 0) return 0;
  // A place visited twice in a day: the visit that started at or before this event.
  const before = same.filter((x) => x.stop.start_hour <= startHour + 1e-6);
  return (before[before.length - 1] ?? same[0]).n;
}

// Web Mercator: world pixels at zoom z.
const projX = (lng: number, z: number) => ((lng + 180) / 360) * TILE * 2 ** z;
const projY = (lat: number, z: number) => {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * TILE * 2 ** z;
};

export default function DayMap({ data, date }: { data: MapData; date: string }) {
  const stops = dayStops(data, date);
  if (stops.length === 0) return null;
  const legs = data.legs.filter((l) => l.date === date);

  // Everything to fit: the stops, and the roads between them.
  const pts: [number, number][] = [
    ...stops.map(({ stop }) => [stop.lat, stop.lng] as [number, number]),
    ...legs.filter((l) => l.mode === "drive").flatMap((l) => l.path),
  ];
  const lats = pts.map((p) => p[0]);
  const lngs = pts.map((p) => p[1]);
  const [s, n, w, e] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];

  // The closest zoom (to a quarter step) at which it all fits, capped so one stop isn't street-level.
  let z = 15;
  while (z > 1 && (projX(e, z) - projX(w, z) > VW - 2 * PAD || projY(s, z) - projY(n, z) > VH - 2 * PAD)) z -= 0.25;
  // Tiles one level sharper than the view, so print stays crisp.
  const tz = Math.min(18, Math.ceil(z) + 1);
  const k = 2 ** (z - tz); // tile pixels → view units
  const cx = (projX(w, z) + projX(e, z)) / 2;
  const cy = (projY(s, z) + projY(n, z)) / 2;
  const left = cx - VW / 2;
  const top = cy - VH / 2;
  const at = (lat: number, lng: number) => [projX(lng, z) - left, projY(lat, z) - top] as const;

  const tiles: { x: number; y: number; href: string; px: number; py: number }[] = [];
  const size = TILE * k;
  const count = 2 ** tz;
  for (let ty = Math.floor(top / size); ty <= Math.floor((top + VH) / size); ty++) {
    if (ty < 0 || ty >= count) continue;
    for (let tx = Math.floor(left / size); tx <= Math.floor((left + VW) / size); tx++) {
      const wrapped = ((tx % count) + count) % count;
      tiles.push({ x: tx, y: ty, px: tx * size - left, py: ty * size - top, href: `https://tile.openstreetmap.org/${tz}/${wrapped}/${ty}.png` });
    }
  }

  // Pins for nearby stops (a 15-minute hop down the street) would hide each
  // other, so they're pushed apart until each is readable; a hairline leads
  // from a moved pin back to its true spot.
  const pins = spread(stops.map(({ stop }) => at(stop.lat, stop.lng)));

  const path = (l: Leg) => l.path.map(([la, ln]) => at(la, ln).map((v) => v.toFixed(1)).join(",")).join(" ");

  return (
    <svg className="pv-map" viewBox={`0 0 ${VW} ${VH}`} role="img" aria-label="Map of the day's stops">
      {tiles.map((t) => (
        // Half a unit of overlap hides hairline seams between tiles.
        <image key={`${t.x},${t.y}`} href={t.href} x={t.px} y={t.py} width={size + 0.5} height={size + 0.5} preserveAspectRatio="none" />
      ))}
      <rect width={VW} height={VH} fill="#fff" opacity={0.18} />
      {legs.map((l, i) =>
        l.mode === "drive" ? (
          <polyline key={i} points={path(l)} fill="none" stroke={ROUTE} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" opacity={0.85} />
        ) : (
          <polyline
            key={i}
            points={path(l)}
            fill="none"
            stroke={l.mode === "flight" ? FLIGHT : ROUTE}
            strokeWidth={2}
            strokeDasharray={l.mode === "flight" ? "6 5" : "2 4"}
            opacity={0.85}
          />
        )
      )}
      {stops.map(({ stop }, i) => {
        const [x, y] = at(stop.lat, stop.lng);
        const [px, py] = pins[i];
        return Math.hypot(px - x, py - y) > 1 ? (
          <g key={`l${i}`}>
            <line x1={x} y1={y} x2={px} y2={py} stroke="#111" strokeWidth={0.8} />
            <circle cx={x} cy={y} r={2} fill="#111" stroke="#fff" strokeWidth={0.6} />
          </g>
        ) : null;
      })}
      {/* Stays under the numbered stops. */}
      {stops
        .map((x, i) => ({ ...x, i }))
        .sort((a, b) => Number(!a.stop.hotel) - Number(!b.stop.hotel))
        .map(({ stop, n: num, i }) => {
          const [x, y] = pins[i];
          return stop.hotel ? (
            <g key={`h${i}`}>
              <rect x={x - 8} y={y - 8} width={16} height={16} rx={3} fill="#173404" stroke="#fff" strokeWidth={1.5} />
              <text x={x} y={y + 4} textAnchor="middle" fontSize={11} fontWeight={700} fill="#fff">
                H
              </text>
            </g>
          ) : (
            <g key={`s${i}`}>
              <circle cx={x} cy={y} r={8.5} fill="#111" stroke="#fff" strokeWidth={1.5} />
              <text x={x} y={y + 3.6} textAnchor="middle" fontSize={num > 9 ? 9 : 10.5} fontWeight={700} fill="#fff">
                {num}
              </text>
            </g>
          );
        })}
      <text x={VW - 3} y={VH - 3} textAnchor="end" fontSize={7} fill="#333" stroke="#fff" strokeWidth={2} paintOrder="stroke">
        © OpenStreetMap contributors
      </text>
    </svg>
  );
}

/** Pins at least MIN apart: overlapping ones pushed away from each other, kept inside the map. */
const MIN = 19;
function spread(points: (readonly [number, number])[]): [number, number][] {
  const p = points.map(([x, y]) => [x, y] as [number, number]);
  // Stops at exactly the same spot (a stay and the day's first stop) start fanned out around it.
  p.forEach((a, i) => {
    for (let j = 0; j < i; j++) {
      if (Math.hypot(a[0] - p[j][0], a[1] - p[j][1]) < 0.5) {
        a[0] += Math.cos(i * 2.4) * 2;
        a[1] += Math.sin(i * 2.4) * 2;
      }
    }
  });
  for (let round = 0; round < 120; round++) {
    let moved = false;
    for (let i = 0; i < p.length; i++) {
      for (let j = i + 1; j < p.length; j++) {
        const dx = p[j][0] - p[i][0];
        const dy = p[j][1] - p[i][1];
        const d = Math.hypot(dx, dy) || 0.01;
        if (d >= MIN) continue;
        const push = (MIN - d) / 2 + 0.1;
        p[i][0] -= (dx / d) * push;
        p[i][1] -= (dy / d) * push;
        p[j][0] += (dx / d) * push;
        p[j][1] += (dy / d) * push;
        moved = true;
      }
    }
    for (const q of p) {
      q[0] = Math.max(10, Math.min(VW - 10, q[0]));
      q[1] = Math.max(10, Math.min(VH - 10, q[1]));
    }
    if (!moved) break;
  }
  return p;
}

/** The marker that ties an event line to its pin on the day's map. */
export function StopBadge({ n }: { n: number }) {
  return n ? <span className="pv-badge">{n}</span> : null;
}
