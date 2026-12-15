import type { Client } from "@libsql/client";
import { buildMap, km, towns, type Point, type Stop } from "./geo";

// Suggested Atlas pins: the towns each past trip went to, worked out from its
// calendar (event locations and nights' stays, the same stops as the trip
// map), minus the ones already pinned. Lookups are rationed per request like
// the trip maps; `pending` > 0 means ask again for the rest.

export type PinSuggestion = Point & {
  /** Stable across requests, for dismissing: trip and rough position. */
  key: string;
  trip_id: number;
  trip_name: string;
  /** The town, e.g. "Kyoto". */
  name: string;
  country: string;
  /** Nights stayed there. */
  nights: number;
  /** A few of the trip's stops there (events and stays), for the list. */
  titles: string[];
};

type TripLite = { id: number; name: string; start_date: string; end_date: string };
type PlaceLite = Point & { trip_id: number | null };

/** Stops this close together count as one town. */
export const TOWN_KM = 35;
/** At most this many suggestions (and town lookups for them) at once. */
const MAX = 30;

const shift = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * The nights a stay stop covers. The trip map puts each night's hotel at the
 * end of its day (hour 24) and again at the start of the next (hour 0), and
 * merges repeats into one stop running `until` a later day.
 */
function nightsOf(s: Stop): string[] {
  if (!s.hotel) return [];
  const first = s.start_hour === 24 ? s.date : shift(s.date, -1);
  const last = s.until ? shift(s.until, -1) : first;
  const out: string[] = [];
  for (let d = first; d <= last && out.length < 366; d = shift(d, 1)) out.push(d);
  return out;
}

type Cluster = { trip: TripLite; seed: Stop; stops: Stop[]; nights: Set<string>; events: number; lead: Stop; leadWeight: number };

/** Groups one trip's stops into towns. */
function cluster(trip: TripLite, stops: Stop[]): Cluster[] {
  const out: Cluster[] = [];
  for (const s of stops) {
    const nights = nightsOf(s);
    let c = out.find((x) => km(x.seed, s) < TOWN_KM);
    if (!c) out.push((c = { trip, seed: s, stops: [], nights: new Set(), events: 0, lead: s, leadWeight: -1 }));
    c.stops.push(s);
    for (const n of nights) c.nights.add(n);
    if (!s.hotel) c.events++;
    // The town is named after its busiest stop (usually the hotel).
    const w = nights.length * 2 + (s.hotel ? 0 : s.titles.length);
    if (w > c.leadWeight) {
      c.lead = s;
      c.leadWeight = w;
    }
  }
  // A place seen only on the first or last day with no night there is where
  // the trip set off from or flew home through (home, an airport): skip it.
  return out.filter((c) => c.nights.size > 0 || c.stops.some((s) => s.date !== trip.start_date && s.date !== trip.end_date));
}

const weight = (c: Cluster) => c.nights.size * 2 + c.events;

export async function suggestPins(
  db: Client,
  trips: TripLite[],
  pinned: PlaceLite[],
  {
    budget = { places: 3, towns: 3 },
    max = MAX,
    oneEach = true,
  }: {
    budget?: { places: number; towns: number };
    /** At most this many in all. */
    max?: number;
    /**
     * One place per trip, its busiest town, and none for a trip that already
     * has a pin (the main suggestions list). Off for the "New place" form,
     * which offers a picked trip's few busiest unpinned towns.
     */
    oneEach?: boolean;
  } = {}
): Promise<{ suggestions: PinSuggestion[]; pending: number }> {
  if (!trips.length) return { suggestions: [], pending: 0 };
  // Stops only: no routes needed.
  const map = await buildMap(db, trips.map((t) => t.id), { places: budget.places, routes: 0 }, new Set());
  const byTrip = new Map<number, Stop[]>();
  for (const s of map.stops) byTrip.set(s.trip_id, [...(byTrip.get(s.trip_id) ?? []), s]);

  // Already on the map: a pin for this trip, or one tied to no trip, nearby.
  const isPinned = (trip: number, p: Point) => pinned.some((x) => (x.trip_id === trip || x.trip_id == null) && km(x, p) < TOWN_KM);

  const candidates: (Cluster & { at: Point })[] = [];
  for (const trip of trips) {
    const towns = cluster(trip, byTrip.get(trip.id) ?? []).sort((a, b) => weight(b) - weight(a));
    if (oneEach && pinned.some((x) => x.trip_id === trip.id)) continue;
    for (const c of oneEach ? towns.slice(0, 1) : towns) {
      const at = {
        lat: c.stops.reduce((s, x) => s + x.lat, 0) / c.stops.length,
        lng: c.stops.reduce((s, x) => s + x.lng, 0) / c.stops.length,
      };
      if (!isPinned(trip.id, at)) candidates.push({ ...c, at });
    }
  }
  const shortlist = candidates.slice(0, max);
  const named = await towns(db, shortlist.map((c) => c.lead), budget.towns);

  const suggestions: PinSuggestion[] = [];
  for (const c of shortlist) {
    const town = named.get(c.lead);
    if (town === undefined) continue; // not looked up yet
    const name = town?.name ?? c.lead.location.split(",")[0].trim();
    // A big city can come out as two groups: keep one pin per town per trip.
    const same = suggestions.find((s) => s.trip_id === c.trip.id && s.name === name);
    if (same) {
      same.nights += c.nights.size;
      continue;
    }
    suggestions.push({
      key: `${c.trip.id}:${c.at.lat.toFixed(1)},${c.at.lng.toFixed(1)}`,
      lat: +c.at.lat.toFixed(5),
      lng: +c.at.lng.toFixed(5),
      trip_id: c.trip.id,
      trip_name: c.trip.name,
      name,
      country: town?.country ?? "",
      nights: c.nights.size,
      titles: [...new Set(c.stops.flatMap((s) => s.titles))].slice(0, 4),
    });
  }
  return { suggestions, pending: map.pending + named.pending };
}
