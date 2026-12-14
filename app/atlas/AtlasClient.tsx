"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AtlasMemory, AtlasPlace } from "@/lib/atlas";
import { api, btnCls, ghostCls, inputCls } from "../api";
import WorldMap, { type Pin } from "./WorldMap";

type TripLite = { id: number; name: string; start_date: string; end_date: string };
type Focus = { lat: number; lng: number; k?: number } | null;

const cardCls = "rounded-lg border border-line bg-surface p-4";

function dates(a: string | null, b: string | null) {
  if (!a) return "";
  const f = (d: string, y: boolean) =>
    new Date(d + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", ...(y ? { year: "numeric" } : {}) });
  return !b || a === b ? f(a, true) : `${f(a, false)} – ${f(b, true)}`;
}

/** Shrinks a photo to at most 2400px on its long side as a JPEG, so uploads stay small. */
async function shrink(file: File): Promise<File> {
  if (file.type === "image/gif") return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 1_500_000 && file.type === "image/jpeg") return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.86));
    if (!blob) return file;
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file; // A format this browser can't decode (e.g. HEIC outside Safari): send as is.
  }
}

export default function AtlasClient({
  places,
  trips,
  today,
  uploads,
}: {
  places: AtlasPlace[];
  trips: TripLite[];
  today: string;
  uploads: boolean;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<number | null>(null);
  const [adding, setAdding] = useState<{ tripId: number | null; name: string } | null>(null);
  const [draft, setDraft] = useState<{ lat: number; lng: number; country: string } | null>(null);
  const [focus, setFocus] = useState<Focus>(null);
  const place = places.find((p) => p.id === selected) ?? null;

  const pins: Pin[] = useMemo(
    () => places.map((p) => ({ id: p.id, lat: p.lat, lng: p.lng, label: p.trip_name && p.trip_name !== p.name ? `${p.name} · ${p.trip_name}` : p.name, count: p.memories.length })),
    [places]
  );
  const photoCount = places.reduce((s, p) => s + p.memories.filter((m) => m.kind === "photo").length, 0);
  const pinnedTrips = new Set(places.map((p) => p.trip_id));
  const unpinned = trips.filter((t) => t.start_date <= today && !pinnedTrips.has(t.id));

  const byYear = useMemo(() => {
    const groups = new Map<string, AtlasPlace[]>();
    for (const p of places) {
      const y = p.trip_start?.slice(0, 4) ?? "Other places";
      groups.set(y, [...(groups.get(y) ?? []), p]);
    }
    // Places not tied to a trip go last.
    return [...groups.entries()].sort(([a], [b]) => Number(a === "Other places") - Number(b === "Other places"));
  }, [places]);

  function select(id: number | null, fly = false) {
    setSelected(id);
    const p = places.find((x) => x.id === id);
    if (fly && p) setFocus({ lat: p.lat, lng: p.lng });
  }

  function startAdding(trip?: TripLite) {
    setSelected(null);
    setDraft(null);
    setAdding({ tripId: trip?.id ?? null, name: trip?.name ?? "" });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
        <h1 className="text-lg font-medium text-prose">Atlas</h1>
        <p className="text-sm text-faint">
          {places.length} {places.length === 1 ? "place" : "places"} · {photoCount} {photoCount === 1 ? "photo" : "photos"}
        </p>
        <span className="ml-auto">
          {adding ? (
            <button className={ghostCls} onClick={() => (setAdding(null), setDraft(null))}>
              cancel
            </button>
          ) : (
            <button className={btnCls} onClick={() => startAdding()}>
              + Add a place
            </button>
          )}
        </span>
      </div>

      <WorldMap
        pins={pins}
        selected={selected}
        draft={draft}
        adding={!!adding}
        focus={focus}
        onSelect={(id) => select(id)}
        onPick={setDraft}
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div>
          {adding ? (
            <AddPlace
              key={`${adding.tripId}`}
              trips={trips}
              initial={adding}
              draft={draft}
              onLocate={(p) => {
                setDraft({ ...p, country: "" });
                setFocus({ ...p, k: 6 });
              }}
              onDone={(id) => {
                setAdding(null);
                setDraft(null);
                router.refresh();
                if (id) setSelected(id);
              }}
            />
          ) : place ? (
            <PlacePanel key={place.id} place={place} trips={trips} uploads={uploads} onClose={() => setSelected(null)} />
          ) : (
            <div className={`${cardCls} text-sm text-faint`}>
              {places.length ? (
                <>Click a pin to see its photos and memories, or add somewhere new.</>
              ) : (
                <>
                  Nothing pinned yet. <button className="text-accent hover:text-prose" onClick={() => startAdding()}>Add a place</button>, then
                  hang photos, links and notes on it.
                </>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-4">
          {byYear.map(([year, list]) => (
            <section key={year}>
              <h2 className="mb-2 text-xs font-medium tracking-wide text-faint uppercase">{year}</h2>
              <ul className="flex flex-col gap-1">
                {list.map((p) => {
                  const cover = p.memories.find((m) => m.kind === "photo");
                  return (
                    <li key={p.id}>
                      <button
                        onClick={() => (setAdding(null), setDraft(null), select(p.id, true))}
                        className={`flex w-full items-center gap-3 rounded border px-2 py-1.5 text-left transition-colors ${
                          p.id === selected ? "border-accent bg-lift" : "border-transparent hover:border-line hover:bg-surface"
                        }`}
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded bg-lift text-xs text-faint">
                          {cover ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={cover.url} alt="" loading="lazy" className="h-full w-full object-cover" />
                          ) : (
                            "◉"
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm text-prose">{p.name}</span>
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

      {places.length > 0 && (
        <VisitedPlaces
          groups={byYear}
          places={places}
          onOpen={(id) => {
            setAdding(null);
            setDraft(null);
            select(id, true);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />
      )}
    </div>
  );
}

/** A caption over the bottom of a photo thumbnail. */
function PhotoCaption({ title, sub }: { title: string; sub?: string }) {
  return (
    <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/50 to-transparent px-2 pt-6 pb-1.5 text-left">
      <span className="block truncate text-xs text-white">{title}</span>
      {sub && <span className="block truncate text-[11px] text-white/70">{sub}</span>}
    </span>
  );
}

/**
 * "Places we've visited": every place, by year, with its photos — each photo
 * captioned with the place it's from (and its own caption).
 */
function VisitedPlaces({
  groups,
  places,
  onOpen,
}: {
  groups: [string, AtlasPlace[]][];
  places: AtlasPlace[];
  onOpen: (id: number) => void;
}) {
  const router = useRouter();
  const photos = useMemo(() => groups.flatMap(([, list]) => list.flatMap((p) => p.memories.filter((m) => m.kind === "photo"))), [groups]);
  const [viewing, setViewing] = useState<number | null>(null);
  const count = places.length;

  return (
    <section className="flex flex-col gap-5 border-t border-line pt-6">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-base font-medium text-prose">Places we&apos;ve visited</h2>
        <span className="text-sm text-faint">
          {count} {count === 1 ? "place" : "places"}
        </span>
      </div>
      {groups.map(([year, list]) => (
        <div key={year} className="flex flex-col gap-3">
          <h3 className="text-xs font-medium tracking-wide text-faint uppercase">{year}</h3>
          <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
            {list.map((p) => {
              const pics = p.memories.filter((m) => m.kind === "photo");
              const links = p.memories.filter((m) => m.kind === "link").length;
              const notes = p.memories.filter((m) => m.kind === "note").length;
              const extra = [
                pics.length && `${pics.length} ${pics.length === 1 ? "photo" : "photos"}`,
                links && `${links} ${links === 1 ? "link" : "links"}`,
                notes && `${notes} ${notes === 1 ? "note" : "notes"}`,
              ].filter(Boolean);
              return (
                <article key={p.id} className={`${cardCls} flex flex-col gap-3`}>
                  <button onClick={() => onOpen(p.id)} className="group flex items-baseline gap-2 text-left">
                    <span className="text-prose group-hover:text-accent">📍 {p.name}</span>
                    <span className="min-w-0 flex-1 truncate text-xs text-faint">
                      {[p.trip_name !== p.name ? p.trip_name : null, dates(p.trip_start, p.trip_end)].filter(Boolean).join(" · ")}
                    </span>
                    <span className="text-xs text-faint group-hover:text-accent">on map →</span>
                  </button>
                  {pics.length > 0 ? (
                    <div className="grid grid-cols-3 gap-1.5">
                      {pics.slice(0, 6).map((m, i) => {
                        const more = i === 5 && pics.length > 6 ? pics.length - 6 : 0;
                        return (
                          <button
                            key={m.id}
                            onClick={() => setViewing(photos.indexOf(m))}
                            className="group relative aspect-[4/3] overflow-hidden rounded bg-lift"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={m.url} alt={`${p.name}${m.caption ? ` — ${m.caption}` : ""}`} loading="lazy" className="h-full w-full object-cover transition-transform group-hover:scale-105" />
                            <PhotoCaption title={p.name} sub={m.caption || (m.taken ? dates(m.taken, null) : undefined)} />
                            {more > 0 && (
                              <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-sm text-white">+{more}</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-faint">No photos yet.</p>
                  )}
                  {(p.notes || extra.length > 0) && (
                    <p className="line-clamp-2 text-xs text-subtle">
                      {extra.join(" · ")}
                      {p.notes && extra.length > 0 && " — "}
                      {p.notes}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      ))}

      {viewing != null && photos[viewing] && (
        <Lightbox
          photos={photos}
          places={places}
          index={viewing}
          onIndex={setViewing}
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

/** Place search (OpenStreetMap, via /api/places) that moves the draft pin. */
function PlaceSearch({ onPick }: { onPick: (p: { value: string; lat: number; lng: number }) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ value: string; detail: string; lat: number; lng: number }[]>([]);
  useEffect(() => {
    const text = q.trim();
    if (text.length < 3) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/places?q=${encodeURIComponent(text)}`, { signal: ctrl.signal });
        const data = (await res.json()) as { places?: typeof results };
        setResults(data.places ?? []);
      } catch {
        // aborted or offline
      }
    }, 300);
    return () => (clearTimeout(t), ctrl.abort());
  }, [q]);
  return (
    <div className="relative">
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="…or search for a place"
        className={`${inputCls} w-full`}
      />
      {results.length > 0 && q.trim().length >= 3 && (
        <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded border border-line bg-surface shadow-lg">
          {results.map((r) => (
            <li key={r.value}>
              <button
                type="button"
                className="block w-full px-2 py-1.5 text-left text-sm hover:bg-lift"
                onClick={() => {
                  onPick(r);
                  setQ("");
                  setResults([]);
                }}
              >
                <span className="text-prose">{r.value}</span>
                {r.detail && <span className="ml-2 text-xs text-faint">{r.detail}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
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

function AddPlace({
  trips,
  initial,
  draft,
  onLocate,
  onDone,
}: {
  trips: TripLite[];
  initial: { tripId: number | null; name: string };
  draft: { lat: number; lng: number; country: string } | null;
  onLocate: (p: { lat: number; lng: number }) => void;
  onDone: (id: number | null) => void;
}) {
  const [name, setName] = useState(initial.name);
  const [tripId, setTripId] = useState(initial.tripId);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const typed = useRef(!!initial.name);

  // A click on the map names the place after its country until a name is typed.
  useEffect(() => {
    if (draft?.country && !typed.current) setName(draft.country);
  }, [draft]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return setError("Click the map (or search) to place the pin first");
    setBusy(true);
    setError("");
    try {
      const { id } = await api<{ id: number }>("atlas/places", "POST", { name, lat: draft.lat, lng: draft.lng, trip_id: tripId, notes });
      onDone(id);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className={`${cardCls} flex flex-col gap-3`}>
      <h2 className="text-sm font-medium text-prose">New place</h2>
      <p className="text-xs text-faint">
        {draft ? (
          <>
            Pin at {draft.lat.toFixed(2)}°, {draft.lng.toFixed(2)}° — click the map again to move it.
          </>
        ) : (
          <>Click on the map where you went (zoom in for precision).</>
        )}
      </p>
      <PlaceSearch
        onPick={(p) => {
          onLocate(p);
          if (!typed.current || !name) {
            setName(p.value.split(",")[0]);
            typed.current = true;
          }
        }}
      />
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
      <TripSelect trips={trips} value={tripId} onChange={setTripId} />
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
              await api(`atlas/places/${place.id}`, "PUT", { name, trip_id: tripId, notes });
              setEditing(false);
            });
          }}
        >
          <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} required />
          <TripSelect trips={trips} value={tripId} onChange={setTripId} />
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

function Lightbox({
  photos,
  places,
  index,
  onIndex,
  onDelete,
}: {
  photos: AtlasMemory[];
  /** To caption each photo with where it was taken. */
  places: AtlasPlace[];
  index: number;
  onIndex: (i: number | null) => void;
  onDelete: (m: AtlasMemory) => void;
}) {
  const m = photos[index];
  const where = places.find((p) => p.id === m.place_id);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") onIndex(null);
      if (e.key === "ArrowRight") onIndex((index + 1) % photos.length);
      if (e.key === "ArrowLeft") onIndex((index - 1 + photos.length) % photos.length);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [index, photos.length, onIndex]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/90 p-4" onClick={() => onIndex(null)}>
      <div className="flex items-center gap-4 text-sm text-subtle" onClick={(e) => e.stopPropagation()}>
        <span className="tabular-nums">
          {index + 1} / {photos.length}
        </span>
        <a href={m.url} target="_blank" rel="noreferrer" className="hover:text-prose">
          open original
        </a>
        <button className="hover:text-[#e07a6a]" onClick={() => onDelete(m)}>
          delete
        </button>
        <button className="ml-auto text-lg hover:text-prose" onClick={() => onIndex(null)} aria-label="Close">
          ✕
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center py-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={m.url} alt={m.caption} className="max-h-full max-w-full rounded object-contain" onClick={(e) => e.stopPropagation()} />
        {photos.length > 1 && (
          <>
            <button
              className="absolute left-0 h-full w-1/5 text-3xl text-white/40 hover:text-white"
              onClick={(e) => (e.stopPropagation(), onIndex((index - 1 + photos.length) % photos.length))}
              aria-label="Previous"
            >
              ‹
            </button>
            <button
              className="absolute right-0 h-full w-1/5 text-3xl text-white/40 hover:text-white"
              onClick={(e) => (e.stopPropagation(), onIndex((index + 1) % photos.length))}
              aria-label="Next"
            >
              ›
            </button>
          </>
        )}
      </div>
      <div className="text-center text-sm" onClick={(e) => e.stopPropagation()}>
        {where && (
          <p className="text-prose">
            📍 {where.name}
            {where.trip_name && where.trip_name !== where.name && <span className="text-faint"> · {where.trip_name}</span>}
          </p>
        )}
        {(m.caption || m.taken) && (
          <p className="text-subtle">
            {m.caption}
            {m.taken && <span className="ml-2 text-faint">{dates(m.taken, null)}</span>}
          </p>
        )}
      </div>
    </div>
  );
}
