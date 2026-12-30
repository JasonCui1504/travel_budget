"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AtlasMemory, AtlasPlace } from "@/lib/atlas";
import { api, btnCls, ghostCls, inputCls } from "../api";
import { shrink } from "../shrink";
import { dates, Lightbox, PhotoCaption } from "./Photos";
import type { PinSuggestion } from "@/lib/atlas-suggestions";
import WorldMap, { STAR, WISH, type Pin, type MapFocus, type PlaceState, type SuggestedPin } from "./WorldMap";

type TripLite = { id: number; name: string; start_date: string; end_date: string };

const cardCls = "rounded-lg border border-line bg-surface p-4";

/** A map pin with a plus: the "Add a place" mark. */
function PinPlus({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" />
      <path d="M12 7.5v5M9.5 10h5" />
    </svg>
  );
}

/** The main "Add a place" button: bright, the map's pin green, so it's the obvious thing to press. */
function AddPlaceButton({ onClick, label = "Add a place" }: { onClick: () => void; label?: string }) {
  return (
    <button
      onClick={onClick}
      className="group inline-flex items-center gap-2 rounded-full bg-[#7fd3a0] py-2 pr-4 pl-2.5 text-sm font-semibold text-[#0a0e0d] shadow-[0_0_0_4px_rgba(127,211,160,0.12),0_6px_18px_-6px_rgba(127,211,160,0.55)] transition-all hover:-translate-y-px hover:bg-[#9be3b6] hover:shadow-[0_0_0_5px_rgba(127,211,160,0.18),0_8px_22px_-6px_rgba(127,211,160,0.7)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7fd3a0] active:translate-y-0"
    >
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0a0e0d]/15">
        <PinPlus />
      </span>
      {label}
    </button>
  );
}

/** Same as lib/atlas-suggestions' TOWN_KM: a suggestion this close to a pin for its trip is already on the map. */
const TOWN_KM = 35;
const DISMISSED = "atlas-dismissed-suggestions";

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/**
 * Suggested pins from /api/atlas/suggestions (all past trips, or with `trip`
 * just that trip's), asking again while places are still being looked up.
 * Refetched when the pins change. `trip` = 0 fetches nothing.
 */
function useSuggestions(placeCount: number, trip?: number | null) {
  const [list, setList] = useState<PinSuggestion[]>([]);
  const [loading, setLoading] = useState(trip !== 0);
  const [prevTrip, setPrevTrip] = useState(trip);
  if (trip !== prevTrip) {
    // A different trip: drop the old trip's suggestions straight away.
    setPrevTrip(trip);
    setList([]);
    setLoading(trip !== 0);
  }
  useEffect(() => {
    if (trip === 0) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load(tries: number) {
      try {
        const res = await fetch(`/api/atlas/suggestions${trip ? `?trip=${trip}` : ""}`);
        const d = (await res.json()) as { suggestions?: PinSuggestion[]; pending?: number };
        if (!live) return;
        setList(d.suggestions ?? []);
        if ((d.pending ?? 0) > 0 && tries < 30) {
          timer = setTimeout(() => load(tries + 1), 1500);
          return;
        }
      } catch {
        // offline: no suggestions
      }
      if (live) setLoading(false);
    }
    load(0);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [placeCount, trip]);
  return { list, loading };
}

/** A place on a trip goes by the trip: planned until it starts, then been. One on no trip is on the wishlist, or somewhere we've been. */
function stateOf(p: AtlasPlace, today: string): PlaceState {
  if (p.trip_id != null) return p.trip_start && p.trip_start > today ? "planned" : "been";
  return p.wishlist ? "wish" : "been";
}

export default function AtlasClient({
  places,
  trips,
  today,
  uploads,
  initialPlace = null,
  initialTrip = null,
}: {
  places: AtlasPlace[];
  trips: TripLite[];
  today: string;
  uploads: boolean;
  /** From /atlas?place=<id>: open on this place. */
  initialPlace?: number | null;
  /** From /atlas?trip=<id> for a trip with no pin yet: start pinning it. */
  initialTrip?: TripLite | null;
}) {
  const router = useRouter();
  const start = places.find((p) => p.id === initialPlace);
  const [selected, setSelected] = useState<number | null>(start?.id ?? null);
  const [adding, setAdding] = useState<{ tripId: number | null; name: string; suggestion?: string } | null>(
    initialTrip ? { tripId: initialTrip.id, name: initialTrip.name } : null
  );
  const [draft, setDraft] = useState<{ lat: number; lng: number; country: string } | null>(null);
  const [focus, setFocus] = useState<MapFocus>(start ? { lat: start.lat, lng: start.lng } : null);
  /** A place just searched for: shown on the map, not saved yet. */
  const [found, setFound] = useState<Found | null>(null);
  const place = places.find((p) => p.id === selected) ?? null;

  const isPlanned = (p: AtlasPlace) => stateOf(p, today) === "planned";
  const isWish = (p: AtlasPlace) => stateOf(p, today) === "wish";
  const pins: Pin[] = useMemo(
    () =>
      places.map((p) => {
        const state = stateOf(p, today);
        const label = p.trip_name && p.trip_name !== p.name ? `${p.name} · ${p.trip_name}` : p.name;
        return { id: p.id, lat: p.lat, lng: p.lng, label: state === "planned" ? `${label} (planned)` : state === "wish" ? `${label} (wishlist)` : label, count: p.memories.length, state };
      }),
    [places, today]
  );
  const plannedCount = places.filter(isPlanned).length;
  const wishCount = places.filter(isWish).length;
  const beenPlaces = places.filter((p) => stateOf(p, today) === "been");
  const photoCount = places.reduce((s, p) => s + p.memories.filter((m) => m.kind === "photo").length, 0);
  const pinnedTrips = new Set(places.map((p) => p.trip_id));

  const suggestions = useSuggestions(places.length);
  // The trip picked in the "New place" form, and its own suggestions (0 = none picked).
  const [formTrip, setFormTrip] = useState<number | null>(initialTrip?.id ?? null);
  const tripSuggestions = useSuggestions(places.length, adding && formTrip ? formTrip : 0);
  const [chosen, setChosen] = useState<PinSuggestion | null>(null);
  function choose(s: PinSuggestion) {
    setChosen(s);
    setDraft({ lat: s.lat, lng: s.lng, country: s.country });
    setFocus({ lat: s.lat, lng: s.lng, k: 5 });
  }
  const [dismissed, setDismissed] = useState<string[]>([]);
  useEffect(() => {
    try {
      // localStorage is only readable in the browser, after the first render.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDismissed(JSON.parse(localStorage.getItem(DISMISSED) ?? "[]"));
    } catch {
      // ignore a corrupt entry
    }
  }, []);
  function dismiss(keys: string[]) {
    const next = [...new Set([...dismissed, ...keys])];
    setDismissed(next);
    localStorage.setItem(DISMISSED, JSON.stringify(next));
  }
  // Hide ones pinned since they were worked out (the list refreshes behind).
  // One per trip: a trip that has any pin now is done.
  const suggested = suggestions.list.filter(
    (s) => !dismissed.includes(s.key) && !places.some((p) => p.trip_id === s.trip_id || (p.trip_id == null && !p.wishlist && km(p, s) < TOWN_KM))
  );
  // While pinning a chosen trip, the map shows that trip's suggestions instead.
  const forTrip = !!adding && !!formTrip;
  const mapSuggestions = forTrip ? tripSuggestions.list.filter((s) => s.key !== chosen?.key) : suggested;
  // Picking a trip in the form flies the map to its first suggestion (once per trip, if no pin is down yet).
  const [flownFor, setFlownFor] = useState<number | null>(null);
  const firstForTrip = forTrip ? tripSuggestions.list[0] : undefined;
  if (firstForTrip && flownFor !== formTrip && !draft) {
    setFlownFor(formTrip);
    setFocus({ lat: firstForTrip.lat, lng: firstForTrip.lng, k: 4 });
  }
  const suggestedPins: SuggestedPin[] = mapSuggestions.map((s) => ({ key: s.key, lat: s.lat, lng: s.lng, label: `Suggested: ${s.name} · ${s.trip_name}` }));
  const [pinning, setPinning] = useState<string[]>([]);
  async function pinSuggestions(list: PinSuggestion[]) {
    setPinning(list.map((s) => s.key));
    try {
      for (const s of list) await api("atlas/places", "POST", { name: s.name, lat: s.lat, lng: s.lng, trip_id: s.trip_id, notes: "" });
    } catch (e) {
      alert((e as Error).message);
    }
    setPinning([]);
    router.refresh();
  }
  function reviewSuggestion(key: string) {
    const fromTrip = forTrip && tripSuggestions.list.find((x) => x.key === key);
    if (fromTrip) return choose(fromTrip);
    const s = suggested.find((x) => x.key === key);
    if (!s) return;
    setSelected(null);
    setFound(null);
    setAdding({ tripId: s.trip_id, name: s.name, suggestion: s.key });
    setFormTrip(s.trip_id);
    setChosen(null);
    setDraft({ lat: s.lat, lng: s.lng, country: s.country });
    setFocus({ lat: s.lat, lng: s.lng, k: 5 });
  }

  const suggestedTrips = new Set(suggested.map((s) => s.trip_id));
  const unpinned = trips.filter((t) => t.start_date <= today && !pinnedTrips.has(t.id) && !suggestedTrips.has(t.id));

  const byYear = useMemo(() => {
    const groups = new Map<string, AtlasPlace[]>();
    for (const p of places) {
      const state = stateOf(p, today);
      const y = state === "planned" ? "Planned" : state === "wish" ? "Wishlist" : (p.trip_start?.slice(0, 4) ?? "Other places");
      groups.set(y, [...(groups.get(y) ?? []), p]);
    }
    // Planned places first, then the wishlist, then by year; places not tied to a trip go last.
    const rank = (k: string) => (k === "Planned" ? -2 : k === "Wishlist" ? -1 : k === "Other places" ? 1 : 0);
    return [...groups.entries()].sort(([a], [b]) => rank(a) - rank(b));
  }, [places, today]);

  function select(id: number | null, fly = false) {
    // Opening a pin puts a search result away; a click on empty map doesn't.
    if (found && !adding) {
      if (id == null) return;
      setFound(null);
      setDraft(null);
    }
    setSelected(id);
    const p = places.find((x) => x.id === id);
    if (fly && p) setFocus({ lat: p.lat, lng: p.lng });
  }

  /** Fly to a search result and mark it; it fills in the form if that's open, else offers to save it. */
  function showFound(p: Found) {
    setChosen(null);
    setSelected(null);
    setFound(p);
    setDraft({ lat: p.lat, lng: p.lng, country: "" });
    setFocus({ lat: p.lat, lng: p.lng, k: zoomFor(p), exact: true });
  }

  function startAdding(trip?: TripLite) {
    setFound(null);
    setSelected(null);
    setDraft(null);
    setFormTrip(trip?.id ?? null);
    setChosen(null);
    setAdding({ tripId: trip?.id ?? null, name: trip?.name ?? "" });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
        <h1 className="text-lg font-medium text-prose">Atlas</h1>
        <p className="text-sm text-faint">
          {beenPlaces.length} {beenPlaces.length === 1 ? "place" : "places"}
          {plannedCount > 0 && <span className="text-[#8ab4f8]"> · {plannedCount} planned</span>}
          {wishCount > 0 && <span style={{ color: WISH }}> · {wishCount} on the wishlist</span>} · {photoCount}{" "}
          {photoCount === 1 ? "photo" : "photos"}
        </p>
        <span className="ml-auto self-center">
          {adding ? (
            <button
              className="inline-flex items-center gap-1.5 rounded-full border border-[#f0c674]/60 px-4 py-2 text-sm text-[#f0c674] transition-colors hover:bg-[#f0c674]/10"
              onClick={() => (setAdding(null), setDraft(null), setFound(null))}
            >
              <span aria-hidden>✕</span> Cancel adding
            </button>
          ) : (
            <AddPlaceButton onClick={() => startAdding()} />
          )}
        </span>
      </div>

      <MapSearch
        places={places}
        onPlace={(id) => {
          setAdding(null);
          setDraft(null);
          setFound(null);
          select(id, true);
        }}
        onPick={showFound}
      />

      <WorldMap
        pins={pins}
        selected={selected}
        draft={draft}
        adding={!!adding}
        focus={focus}
        suggested={suggestedPins}
        onSelect={(id) => select(id)}
        onPick={(p) => {
          // A pin dropped by hand isn't the picked suggestion any more.
          setChosen(null);
          setDraft(p);
        }}
        onSuggest={reviewSuggestion}
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div>
          {adding ? (
            <AddPlace
              key={`${adding.tripId}|${adding.suggestion ?? ""}`}
              trips={trips}
              initial={adding}
              draft={draft}
              suggestions={tripSuggestions}
              chosen={chosen}
              onTrip={(id) => {
                setFormTrip(id);
                setChosen(null);
              }}
              onChoose={choose}
              found={found}
              onDone={(id) => {
                setAdding(null);
                setDraft(null);
                setFound(null);
                router.refresh();
                if (id) setSelected(id);
              }}
            />
          ) : found ? (
            <FoundPlace
              key={found.value}
              found={found}
              onSaved={(id) => {
                setFound(null);
                setDraft(null);
                setSelected(id);
                router.refresh();
              }}
              onMore={() => {
                setFormTrip(null);
                setAdding({ tripId: null, name: found.name });
              }}
              onClose={() => (setFound(null), setDraft(null))}
            />
          ) : place ? (
            <PlacePanel key={place.id} place={place} trips={trips} uploads={uploads} onClose={() => setSelected(null)} />
          ) : (
            <div className={`${cardCls} text-sm text-faint`}>
              <div className="flex flex-col items-start gap-x-4 gap-y-3 sm:flex-row sm:items-center">
                <p className="min-w-0 flex-1">
                  {places.length
                    ? "Click a pin to see its photos and memories, or add somewhere new."
                    : "Nothing pinned yet. Add a place, then hang photos, links and notes on it."}
                </p>
                <AddPlaceButton onClick={() => startAdding()} label={places.length ? "Add a place" : "Add your first place"} />
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-4">
          {byYear.map(([year, list]) => (
            <section key={year}>
              <h2 className={`mb-2 text-xs font-medium tracking-wide uppercase ${year === "Planned" ? "text-[#8ab4f8]" : year === "Wishlist" ? "text-[#f28bc2]" : "text-faint"}`}>
                {year === "Planned" ? "Planned trips" : year}
              </h2>
              <ul className="flex flex-col gap-1">
                {list.map((p) => {
                  const cover = p.memories.find((m) => m.kind === "photo");
                  return (
                    <li key={p.id}>
                      <button
                        onClick={() => (setAdding(null), setDraft(null), setFound(null), select(p.id, true))}
                        className={`flex w-full items-center gap-3 rounded border px-2 py-1.5 text-left transition-colors ${
                          p.id === selected ? "border-accent bg-lift" : "border-transparent hover:border-line hover:bg-surface"
                        }`}
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded bg-lift text-xs text-faint">
                          {cover ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={cover.url} alt="" loading="lazy" className="h-full w-full object-cover" />
                          ) : isPlanned(p) ? (
                            <svg width="14" height="14" viewBox="-7 -7 14 14" aria-hidden>
                              <circle r={5} fill="none" stroke="#8ab4f8" strokeWidth={2} />
                              <circle r={1.8} fill="#8ab4f8" />
                            </svg>
                          ) : isWish(p) ? (
                            <svg width="16" height="16" viewBox="-7 -7 14 14" aria-hidden>
                              <path d={STAR} fill={WISH} />
                            </svg>
                          ) : (
                            "◉"
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate text-sm text-prose">{p.name}</span>
                            {isPlanned(p) && (
                              <span className="shrink-0 rounded-full border border-[#8ab4f8]/50 px-1.5 text-[10px] leading-4 text-[#8ab4f8]">Planned</span>
                            )}
                          </span>
                          <span className="block truncate text-xs text-faint">
                            {[p.trip_name !== p.name ? p.trip_name : null, dates(p.trip_start, p.trip_end)].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                        {p.memories.length > 0 && <span className="text-xs text-faint tabular-nums">{p.memories.length}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}

          {suggested.length > 0 && (
            <section>
              <div className="mb-2 flex items-baseline gap-2">
                <h2 className="text-xs font-medium tracking-wide text-faint uppercase">Suggested pins</h2>
                <span className="text-xs text-faint">from your trip calendars</span>
                {suggested.length > 1 && (
                  <button
                    className="ml-auto text-xs text-accent hover:text-prose disabled:opacity-50"
                    disabled={pinning.length > 0}
                    onClick={() => pinSuggestions(suggested)}
                  >
                    Pin all {suggested.length}
                  </button>
                )}
              </div>
              <ul className="flex flex-col gap-1">
                {suggested.map((s) => (
                  <li key={s.key} className="flex items-center gap-1 rounded border border-dashed border-line px-2 py-1">
                    <button className="min-w-0 flex-1 text-left" onClick={() => reviewSuggestion(s.key)} title="Show on the map and edit before pinning">
                      <span className="block truncate text-sm text-prose">
                        {s.name}
                        {s.country && <span className="text-faint">, {s.country}</span>}
                      </span>
                      <span className="block truncate text-xs text-faint">
                        {[s.trip_name, s.nights ? `${s.nights} ${s.nights === 1 ? "night" : "nights"}` : null, s.titles.slice(0, 2).join(", ")]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </button>
                    <button
                      className="rounded px-2 py-0.5 text-xs text-accent hover:bg-lift hover:text-prose disabled:opacity-50"
                      disabled={pinning.length > 0}
                      onClick={() => pinSuggestions([s])}
                    >
                      {pinning.includes(s.key) ? "…" : "Pin"}
                    </button>
                    <button className="px-1 text-xs text-faint hover:text-prose" onClick={() => dismiss([s.key])} aria-label={`Dismiss ${s.name}`} title="Not this one">
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {suggestions.loading && suggested.length === 0 && <p className="text-xs text-faint">Looking for places from your trips…</p>}

          {unpinned.length > 0 && (
            <section>
              <h2 className="mb-2 text-xs font-medium tracking-wide text-faint uppercase">Trips not on the map yet</h2>
              <div className="flex flex-wrap gap-1.5">
                {unpinned.slice(0, 12).map((t) => (
                  <button
                    key={t.id}
                    onClick={() => startAdding(t)}
                    className="rounded-full border border-line px-2.5 py-0.5 text-xs text-subtle transition-colors hover:border-accent hover:text-prose"
                  >
                    + {t.name}
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>

      {beenPlaces.length > 0 && (
        <VisitedPlaces
          groups={byYear.filter(([k]) => k !== "Planned" && k !== "Wishlist")}
          places={beenPlaces}
          onMap={(id) => {
            setAdding(null);
            setDraft(null);
            setFound(null);
            select(id, true);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />
      )}
    </div>
  );
}

/**
 * "Places we've visited": a block per place, by year. A block opens to show
 * its photos (each captioned with the place), links and notes, with buttons to
 * the trip page and to the pin on the map.
 */
function VisitedPlaces({
  groups,
  places,
  onMap,
}: {
  groups: [string, AtlasPlace[]][];
  places: AtlasPlace[];
  onMap: (id: number) => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<number | null>(null);
  const [viewing, setViewing] = useState<{ photos: AtlasMemory[]; index: number } | null>(null);

  return (
    <section className="flex flex-col gap-5 border-t border-line pt-6">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-base font-medium text-prose">Places we&apos;ve visited</h2>
        <span className="text-sm text-faint">
          {places.length} {places.length === 1 ? "place" : "places"}
        </span>
      </div>
      {groups.map(([year, list]) => (
        <div key={year} className="flex flex-col gap-3">
          <h3 className="text-xs font-medium tracking-wide text-faint uppercase">{year}</h3>
          <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((p) => {
              const pics = p.memories.filter((m) => m.kind === "photo");
              const others = p.memories.filter((m) => m.kind !== "photo");
              const links = others.filter((m) => m.kind === "link").length;
              const notes = others.length - links;
              const counts = [
                pics.length && `${pics.length} ${pics.length === 1 ? "photo" : "photos"}`,
                links && `${links} ${links === 1 ? "link" : "links"}`,
                notes && `${notes} ${notes === 1 ? "note" : "notes"}`,
              ].filter(Boolean);
              const isOpen = open === p.id;
              return (
                <article
                  key={p.id}
                  className={`overflow-hidden rounded-lg border bg-surface transition-colors ${
                    isOpen ? "border-accent sm:col-span-2 lg:col-span-3" : "border-line hover:border-accent"
                  }`}
                >
                  <button
                    onClick={() => setOpen(isOpen ? null : p.id)}
                    aria-expanded={isOpen}
                    className="flex w-full items-center gap-3 p-3 text-left"
                  >
                    <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded bg-lift text-faint">
                      {pics[0] ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={pics[0].url} alt="" loading="lazy" className="h-full w-full object-cover" />
                      ) : (
                        "📍"
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-prose">{p.name}</span>
                      <span className="block truncate text-xs text-faint">
                        {[p.trip_name !== p.name ? p.trip_name : null, dates(p.trip_start, p.trip_end)].filter(Boolean).join(" · ")}
                      </span>
                      <span className="block truncate text-xs text-subtle">{counts.join(" · ") || "Nothing added yet"}</span>
                    </span>
                    <span className={`text-faint transition-transform ${isOpen ? "rotate-180" : ""}`}>⌄</span>
                  </button>

                  {isOpen && (
                    <div className="flex flex-col gap-3 border-t border-line p-3">
                      {pics.length > 0 ? (
                        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-6">
                          {pics.map((m, i) => (
                            <button
                              key={m.id}
                              onClick={() => setViewing({ photos: pics, index: i })}
                              className="group relative aspect-[4/3] overflow-hidden rounded bg-lift"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={m.url}
                                alt={`${p.name}${m.caption ? ` — ${m.caption}` : ""}`}
                                loading="lazy"
                                className="h-full w-full object-cover transition-transform group-hover:scale-105"
                              />
                              <PhotoCaption title={p.name} sub={m.caption || (m.taken ? dates(m.taken, null) : undefined)} />
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-faint">No photos yet — add some from the place on the map.</p>
                      )}
                      {p.notes && <p className="text-sm whitespace-pre-wrap text-subtle">{p.notes}</p>}
                      {others.length > 0 && (
                        <ul className="flex flex-col gap-1 text-sm">
                          {others.map((m) => (
                            <li key={m.id} className="text-subtle">
                              {m.kind === "link" ? (
                                <a href={m.url} target="_blank" rel="noreferrer" className="hover:text-accent">
                                  ↗ {m.caption || m.url}
                                </a>
                              ) : (
                                <span className="whitespace-pre-wrap">✎ {m.caption}</span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        {p.trip_id && (
                          <Link href={`/trips/${p.trip_id}`} className={btnCls}>
                            Open trip page →
                          </Link>
                        )}
                        <button
                          onClick={() => onMap(p.id)}
                          className="rounded border border-line px-3 py-1.5 text-sm text-subtle transition-colors hover:border-accent hover:text-prose"
                        >
                          Show on map / add photos
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      ))}

      {viewing && viewing.photos[viewing.index] && (
        <Lightbox
          photos={viewing.photos}
          places={places}
          index={viewing.index}
          onIndex={(i) => setViewing(i == null ? null : { ...viewing, index: i })}
          onDelete={async (m) => {
            if (!confirm("Delete this photo?")) return;
            try {
              await api(`atlas/memories/${m.id}`, "DELETE");
              setViewing(null);
              router.refresh();
            } catch (err) {
              alert((err as Error).message);
            }
          }}
        />
      )}
    </section>
  );
}

type Found = { value: string; name: string; kind: string; detail: string; lat: number; lng: number; span?: number };

/** How far to zoom in on a search result: all of a country, closer for a town. */
function zoomFor(p: Found) {
  // Overseas territories can make a country's extent span the globe, hence the minimum.
  const min = p.kind === "Continent" ? 1.5 : 3;
  return p.span ? Math.min(12, Math.max(min, 200 / p.span)) : 12;
}

/** The search box over the map: our own pins by name, then anywhere in the world (OpenStreetMap, via /api/places). */
function MapSearch({ places, onPlace, onPick }: { places: AtlasPlace[]; onPlace: (id: number) => void; onPick: (p: Found) => void }) {
  const [q, setQ] = useState("");
  /** The last answer and the text it was for. */
  const [answer, setAnswer] = useState<{ q: string; list: Found[]; failed?: boolean }>({ q: "", list: [] });
  /** Enter pressed before the answer came: take the first result when it does. */
  const waiting = useRef(false);
  const text = q.trim();
  const mine = text.length >= 2 ? places.filter((p) => p.name.toLowerCase().includes(text.toLowerCase())).slice(0, 3) : [];
  const ready = answer.q === text;

  function done() {
    waiting.current = false;
    setQ("");
  }
  function pick(p: Found) {
    done();
    onPick(p);
  }
  const pickRef = useRef(pick);
  useEffect(() => {
    pickRef.current = pick;
  });

  useEffect(() => {
    if (text.length < 3) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      let next: typeof answer = { q: text, list: [], failed: true };
      try {
        const res = await fetch(`/api/places?q=${encodeURIComponent(text)}`, { signal: ctrl.signal });
        const data = (await res.json()) as { places?: Found[]; error?: string };
        next = { q: text, list: data.places ?? [], failed: !res.ok || !!data.error };
      } catch {
        // offline
      }
      if (ctrl.signal.aborted) return;
      setAnswer(next);
      if (waiting.current && next.list[0]) pickRef.current(next.list[0]);
      waiting.current = false;
    }, 300);
    return () => (clearTimeout(t), ctrl.abort());
  }, [text]);

  function key(e: React.KeyboardEvent) {
    if (e.key === "Escape") done();
    if (e.key !== "Enter") return;
    e.preventDefault();
    const own = mine.find((p) => p.name.toLowerCase() === text.toLowerCase());
    if (own) return done(), onPlace(own.id);
    if (ready && answer.list[0]) pick(answer.list[0]);
    else if (!ready) waiting.current = true;
  }

  const row = "block w-full px-3 py-2 text-left text-sm hover:bg-lift focus:bg-lift";
  return (
    <div className="relative">
      <input
        type="search"
        value={q}
        onChange={(e) => {
          waiting.current = false;
          setQ(e.target.value);
        }}
        onKeyDown={key}
        placeholder="🔍 Search for a city, country or sight…"
        aria-label="Search the map"
        autoComplete="off"
        className={`${inputCls} w-full`}
      />
      {(mine.length > 0 || text.length >= 3) && (
        <ul className="absolute z-20 mt-1 max-h-80 w-full overflow-y-auto rounded border border-line bg-surface shadow-lg">
          {mine.map((p) => (
            <li key={p.id}>
              <button type="button" className={row} onClick={() => (done(), onPlace(p.id))}>
                <span className="text-prose">{p.name}</span>
                <span className="ml-2 text-xs text-accent">already on your map</span>
              </button>
            </li>
          ))}
          {text.length >= 3 &&
            answer.list.map((r) => (
              <li key={r.value}>
                <button type="button" className={row} onClick={() => pick(r)}>
                  <span className="text-prose">{r.name}</span>
                  <span className="ml-2 text-xs text-faint">{[r.kind, r.detail !== r.name ? r.detail : ""].filter(Boolean).join(" · ")}</span>
                </button>
              </li>
            ))}
          {text.length >= 3 && !(ready && answer.list.length) && (
            <li className="px-3 py-2 text-xs text-faint">
              {!ready ? "Searching…" : answer.failed ? "Search isn't available right now. Try again in a bit." : "No places found."}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/** A place just searched for: save it in one tap, or open the full form for a trip or notes. */
function FoundPlace({ found, onSaved, onMore, onClose }: { found: Found; onSaved: (id: number) => void; onMore: () => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(wishlist: boolean) {
    setBusy(true);
    setError("");
    try {
      const { id } = await api<{ id: number }>("atlas/places", "POST", { name: found.name, lat: found.lat, lng: found.lng, trip_id: null, notes: "", wishlist });
      onSaved(id);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  const pill = "rounded-full border px-3 py-1.5 text-sm transition-colors disabled:opacity-50";
  return (
    <div className={`${cardCls} flex flex-col gap-3`}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-base text-prose">{found.name}</h2>
          {found.detail && found.detail !== found.name && <p className="text-xs text-faint">{found.detail}</p>}
        </div>
        <button className={ghostCls} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button disabled={busy} onClick={() => save(true)} className={`${pill} border-[#f28bc2] bg-[#f28bc2]/15 text-[#f28bc2] hover:bg-[#f28bc2]/25`}>
          ★ Want to go
        </button>
        <button disabled={busy} onClick={() => save(false)} className={`${pill} border-[#7fd3a0] bg-[#7fd3a0]/15 text-[#7fd3a0] hover:bg-[#7fd3a0]/25`}>
          ● Been there
        </button>
        <button disabled={busy} onClick={onMore} className="px-1 text-sm text-accent hover:text-prose">
          Add to a trip, notes…
        </button>
      </div>
      {error && <p className="text-xs text-[#e07a6a]">{error}</p>}
    </div>
  );
}

function TripSelect({ trips, value, onChange }: { trips: TripLite[]; value: number | null; onChange: (v: number | null) => void }) {
  return (
    <select value={value ?? ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} className={`${inputCls} w-full`}>
      <option value="">No trip</option>
      {trips.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name} — {dates(t.start_date, t.end_date)}
        </option>
      ))}
    </select>
  );
}

/** For a place on no trip: have we been, or do we want to go? */
function WishChoice({ value, onChange }: { value: boolean; onChange: (wish: boolean) => void }) {
  return (
    <div className="flex gap-1.5" role="group" aria-label="Been there or wishlist">
      {[false, true].map((wish) => (
        <button
          key={String(wish)}
          type="button"
          aria-pressed={value === wish}
          onClick={() => onChange(wish)}
          className={`rounded-full border px-3 py-1 text-xs transition-colors ${
            value !== wish
              ? "border-line text-faint hover:text-prose"
              : wish
                ? "border-[#f28bc2] bg-[#f28bc2]/15 text-[#f28bc2]"
                : "border-[#7fd3a0] bg-[#7fd3a0]/15 text-[#7fd3a0]"
          }`}
        >
          {wish ? "★ Want to go" : "● Been there"}
        </button>
      ))}
    </div>
  );
}

function AddPlace({
  trips,
  initial,
  draft,
  suggestions,
  chosen,
  onTrip,
  onChoose,
  found,
  onDone,
}: {
  trips: TripLite[];
  initial: { tripId: number | null; name: string };
  draft: { lat: number; lng: number; country: string } | null;
  /** The picked trip's suggested places (top few towns on its calendar). */
  suggestions: { list: PinSuggestion[]; loading: boolean };
  /** The suggestion last picked (in the form or on the map): names the place. */
  chosen: PinSuggestion | null;
  onTrip: (id: number | null) => void;
  onChoose: (s: PinSuggestion) => void;
  /** A place searched for while the form is open: names it too, unless a name was typed. */
  found: Found | null;
  onDone: (id: number | null) => void;
}) {
  const [name, setName] = useState(initial.name);
  const [tripId, setTripId] = useState(initial.tripId);
  const [wish, setWish] = useState(false);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const typed = useRef(!!initial.name);

  // A click on the map names the place after its country until a name is typed.
  useEffect(() => {
    if (draft?.country && !typed.current && !chosen) setName(draft.country);
  }, [draft, chosen]);

  // Picking a suggestion names the place after its town (adjusting state while rendering).
  const [named, setNamed] = useState<string | null>(null);
  if (chosen && chosen.key !== named) {
    setNamed(chosen.key);
    setName(chosen.name);
  }

  const [searched, setSearched] = useState(found);
  if (found && found !== searched) {
    // The old name stays only if it was typed by hand.
    if (!name || name === searched?.name || name === draft?.country || name === chosen?.name) setName(found.name);
    setSearched(found);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return setError("Search or click the map to place the pin first");
    setBusy(true);
    setError("");
    try {
      const { id } = await api<{ id: number }>("atlas/places", "POST", { name, lat: draft.lat, lng: draft.lng, trip_id: tripId, notes, wishlist: wish && tripId == null });
      onDone(id);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className={`${cardCls} flex flex-col gap-3`}>
      <h2 className="text-sm font-medium text-prose">New place</h2>
      <TripSelect
        trips={trips}
        value={tripId}
        onChange={(id) => {
          setTripId(id);
          onTrip(id);
        }}
      />
      {tripId == null && <WishChoice value={wish} onChange={setWish} />}
      {tripId != null && (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs text-faint">
            {suggestions.list.length
              ? "Suggested from this trip's calendar — pick one, or put the pin anywhere:"
              : suggestions.loading
                ? "Looking at this trip's calendar…"
                : "Nothing on this trip's calendar to suggest (or it's all pinned already)."}
          </p>
          {suggestions.list.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {suggestions.list.map((s) => {
                const on = chosen?.key === s.key;
                return (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => onChoose(s)}
                    title={s.titles.join(", ")}
                    className={`rounded-full border px-2.5 py-1 text-left text-xs transition-colors ${
                      on ? "border-accent bg-lift text-prose" : "border-dashed border-line text-subtle hover:border-accent hover:text-prose"
                    }`}
                  >
                    📍 {s.name}
                    {s.country && <span className="text-faint">, {s.country}</span>}
                    {s.nights > 0 && <span className="text-faint"> · {s.nights === 1 ? "1 night" : `${s.nights} nights`}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
      <p className="text-xs text-faint">
        {draft ? (
          <>
            Pin at {draft.lat.toFixed(2)}°, {draft.lng.toFixed(2)}° — click the map again to move it.
          </>
        ) : (
          <>Search above the map, or click it to drop the pin.</>
        )}
      </p>
      <input
        value={name}
        onChange={(e) => {
          typed.current = true;
          setName(e.target.value);
        }}
        placeholder="Name, e.g. Kyoto"
        className={inputCls}
        required
      />
      <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (optional)" rows={2} className={inputCls} />
      {error && <p className="text-xs text-[#e07a6a]">{error}</p>}
      <div className="flex items-center gap-3">
        <button className={btnCls} disabled={busy || !draft || !name.trim()}>
          {busy ? "Saving…" : "Pin it"}
        </button>
        <button type="button" className={ghostCls} onClick={() => onDone(null)}>
          cancel
        </button>
      </div>
    </form>
  );
}

function PlacePanel({ place, trips, uploads, onClose }: { place: AtlasPlace; trips: TripLite[]; uploads: boolean; onClose: () => void }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(place.name);
  const [tripId, setTripId] = useState(place.trip_id);
  const [wish, setWish] = useState(place.wishlist);
  const [notes, setNotes] = useState(place.notes);
  const [error, setError] = useState("");
  const [viewing, setViewing] = useState<number | null>(null);
  const photos = place.memories.filter((m) => m.kind === "photo");
  const others = place.memories.filter((m) => m.kind !== "photo");

  async function run(fn: () => Promise<unknown>) {
    setError("");
    try {
      await fn();
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className={`${cardCls} flex flex-col gap-4`}>
      {editing ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await api(`atlas/places/${place.id}`, "PUT", { name, trip_id: tripId, notes, wishlist: wish });
              setEditing(false);
            });
          }}
        >
          <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} required />
          <TripSelect trips={trips} value={tripId} onChange={setTripId} />
          {tripId == null && <WishChoice value={wish} onChange={setWish} />}
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes" rows={3} className={inputCls} />
          <div className="flex items-center gap-3">
            <button className={btnCls}>Save</button>
            <button type="button" className={ghostCls} onClick={() => setEditing(false)}>
              cancel
            </button>
            <button
              type="button"
              className={`${ghostCls} ml-auto hover:text-[#e07a6a]`}
              onClick={() => {
                if (!confirm(`Remove ${place.name} and its ${place.memories.length} memories from the atlas?`)) return;
                run(async () => {
                  await api(`atlas/places/${place.id}`, "DELETE");
                  onClose();
                });
              }}
            >
              remove place
            </button>
          </div>
        </form>
      ) : (
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base text-prose">{place.name}</h2>
            {place.trip_id && (
              <Link href={`/trips/${place.trip_id}`} className="text-xs text-accent hover:text-prose">
                {place.trip_name} · {dates(place.trip_start, place.trip_end)} →
              </Link>
            )}
            {place.trip_id == null && place.wishlist && (
              <p className="flex flex-wrap items-center gap-x-3 text-xs">
                <span style={{ color: WISH }}>★ On the wishlist</span>
                <button
                  className="text-accent hover:text-prose"
                  onClick={() =>
                    run(async () => {
                      await api(`atlas/places/${place.id}`, "PUT", { wishlist: false });
                      setWish(false);
                    })
                  }
                >
                  We&apos;ve been — mark visited
                </button>
              </p>
            )}
            {place.notes && <p className="mt-2 text-sm whitespace-pre-wrap text-subtle">{place.notes}</p>}
          </div>
          <button className={ghostCls} onClick={() => setEditing(true)}>
            edit
          </button>
          <button className={ghostCls} onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
      )}

      {photos.length > 0 && (
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
          {photos.map((m, i) => (
            <button key={m.id} onClick={() => setViewing(i)} className="group relative aspect-square overflow-hidden rounded bg-lift">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={m.url} alt={m.caption} loading="lazy" className="h-full w-full object-cover transition-transform group-hover:scale-105" />
              {m.caption && <PhotoCaption title={m.caption} />}
            </button>
          ))}
        </div>
      )}

      {others.length > 0 && (
        <ul className="flex flex-col gap-2">
          {others.map((m) => (
            <MemoryRow key={m.id} m={m} onDelete={() => run(() => api(`atlas/memories/${m.id}`, "DELETE"))} />
          ))}
        </ul>
      )}

      <AddMemory placeId={place.id} uploads={uploads} onAdded={() => router.refresh()} />
      {error && <p className="text-xs text-[#e07a6a]">{error}</p>}

      {viewing != null && photos[viewing] && (
        <Lightbox
          photos={photos}
          places={[place]}
          index={viewing}
          onIndex={setViewing}
          onDelete={(m) =>
            confirm("Delete this photo?") &&
            run(async () => {
              await api(`atlas/memories/${m.id}`, "DELETE");
              setViewing(null);
            })
          }
        />
      )}
    </div>
  );
}

function MemoryRow({ m, onDelete }: { m: AtlasMemory; onDelete: () => void }) {
  let host = "";
  try {
    host = m.url ? new URL(m.url).hostname.replace(/^www\./, "") : "";
  } catch {}
  return (
    <li className="group flex items-start gap-2 rounded border border-line bg-canvas px-3 py-2 text-sm">
      <span className="mt-0.5 text-faint">{m.kind === "link" ? "↗" : "✎"}</span>
      <div className="min-w-0 flex-1">
        {m.kind === "link" ? (
          <a href={m.url} target="_blank" rel="noreferrer" className="break-words text-prose hover:text-accent">
            {m.caption || host}
            {m.caption && <span className="ml-2 text-xs text-faint">{host}</span>}
          </a>
        ) : (
          <p className="whitespace-pre-wrap text-subtle">{m.caption}</p>
        )}
        {m.taken && <p className="text-xs text-faint">{dates(m.taken, null)}</p>}
      </div>
      <button onClick={() => confirm("Delete this?") && onDelete()} className={`${ghostCls} opacity-0 group-hover:opacity-100 focus:opacity-100`}>
        ✕
      </button>
    </li>
  );
}

function AddMemory({ placeId, uploads, onAdded }: { placeId: number; uploads: boolean; onAdded: () => void }) {
  const [tab, setTab] = useState<"upload" | "photo" | "link" | "note" | null>(null);
  const [url, setUrl] = useState("");
  const [caption, setCaption] = useState("");
  const [taken, setTaken] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  function reset() {
    setUrl("");
    setCaption("");
    setTaken("");
    setTab(null);
  }

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setError("");
    const list = [...files];
    try {
      for (let i = 0; i < list.length; i++) {
        setBusy(`Uploading ${i + 1} of ${list.length}…`);
        const form = new FormData();
        form.set("place_id", String(placeId));
        form.set("file", await shrink(list[i]));
        if (caption.trim()) form.set("caption", caption.trim());
        if (taken) form.set("taken", taken);
        const res = await fetch("/api/atlas/memories", { method: "POST", body: form });
        if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `Upload failed (${res.status})`);
      }
      reset();
      onAdded();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy("");
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy("Saving…");
    try {
      await api("atlas/memories", "POST", { place_id: placeId, kind: tab === "upload" ? "photo" : tab, url, caption, taken });
      reset();
      onAdded();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy("");
    }
  }

  const tabs = [
    { id: "upload", label: "Upload photos" },
    { id: "photo", label: "Photo link" },
    { id: "link", label: "Link" },
    { id: "note", label: "Note" },
  ] as const;

  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      <div className="flex flex-wrap gap-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(tab === t.id ? null : t.id)}
            className={`rounded px-2 py-0.5 text-xs transition-colors ${tab === t.id ? "bg-lift text-prose" : "text-faint hover:text-subtle"}`}
          >
            + {t.label}
          </button>
        ))}
      </div>
      {tab === "upload" &&
        (uploads ? (
          <div className="flex flex-col gap-2">
            <div className="flex gap-2">
              <input value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Caption (optional, for all)" className={`${inputCls} flex-1`} />
              <input type="date" value={taken} onChange={(e) => setTaken(e.target.value)} className={inputCls} title="Taken on (optional)" />
            </div>
            <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => upload(e.target.files)} />
            <button className={btnCls} disabled={!!busy} onClick={() => fileRef.current?.click()}>
              {busy || "Choose photos…"}
            </button>
            <p className="text-xs text-faint">Resized to 2400px and kept in a private store; only signed-in people can see them.</p>
          </div>
        ) : (
          <p className="text-xs text-faint">
            Uploads aren&apos;t switched on yet: connect a Vercel Blob store to the project (Storage → Blob, private). Until then, use{" "}
            <button className="text-accent" onClick={() => setTab("photo")}>
              Photo link
            </button>
            .
          </p>
        ))}
      {(tab === "photo" || tab === "link" || tab === "note") && (
        <form onSubmit={save} className="flex flex-col gap-2">
          {tab !== "note" && (
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={tab === "photo" ? "Image URL (https://…/photo.jpg)" : "https://… (album, video, article, booking…)"}
              className={inputCls}
              required
            />
          )}
          {tab === "note" ? (
            <textarea value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="What do you want to remember?" rows={3} className={inputCls} required />
          ) : (
            <input value={caption} onChange={(e) => setCaption(e.target.value)} placeholder={tab === "photo" ? "Caption (optional)" : "Title (optional)"} className={inputCls} />
          )}
          <div className="flex items-center gap-2">
            <input type="date" value={taken} onChange={(e) => setTaken(e.target.value)} className={inputCls} title="Date (optional)" />
            <button className={btnCls} disabled={!!busy}>
              {busy || "Add"}
            </button>
          </div>
        </form>
      )}
      {error && <p className="text-xs text-[#e07a6a]">{error}</p>}
    </div>
  );
}
