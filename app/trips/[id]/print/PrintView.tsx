"use client";

import Link from "next/link";
import { useState } from "react";
import type { EventStatus } from "@/lib/db";
import type { Flight, Person, Trip, TripDay, TripEvent, TripIdea } from "@/lib/queries";
import { STATUS, tzLabel } from "../../plan";
import { dayShift, flightLength, timeOf } from "../Flights";
import DayMap, { dayStops, StopBadge, stopNumber, useTripMap } from "./DayMap";

// A compact itinerary for paper / PDF. Unlike the hourly calendar, every event
// gets its own line however short it is, so a 15-minute stop prints as clearly
// as a 3-hour one. Everything wraps inside its column (long URLs are shortened
// to their site), so nothing runs off the page.

type Props = { trip: Trip; events: TripEvent[]; days: TripDay[]; ideas: TripIdea[]; people: Person[] };

const SIZES = { S: "7.5pt", M: "8.5pt", L: "10pt" } as const;
type Size = keyof typeof SIZES;

function datesBetween(a: string, b: string): string[] {
  const out: string[] = [];
  const d = new Date(a + "T00:00:00Z");
  while (d.toISOString().slice(0, 10) <= b && out.length < 120) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

function dayLabel(d: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" }) {
  return new Date(d + "T00:00:00").toLocaleDateString("en-US", opts);
}

/** 9 → "9", 9.5 → "9:30", 13.25 → "1:15"; with the a/p suffix when asked. */
function hm(h: number, suffix: boolean) {
  const total = Math.round(h * 60) % (24 * 60);
  const hh = Math.floor(total / 60);
  const m = total % 60;
  return `${hh % 12 === 0 ? 12 : hh % 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${suffix ? (hh < 12 ? "a" : "p") : ""}`;
}

/** Compact range: "9–9:30a", "11:30a–1p", "all day". */
function rangeParts(start: number, end: number): [string, string] | null {
  if (start <= 0 && end >= 24) return null;
  const sameHalf = start < 12 === end % 24 < 12 && end < 24;
  return [hm(start, !sameHalf), `–${hm(end, true)}`];
}

function lengthLabel(h: number) {
  const min = Math.round(h * 60);
  return [Math.floor(min / 60) && `${Math.floor(min / 60)}h`, min % 60 && `${min % 60}m`].filter(Boolean).join(" ");
}

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.slice(0, 30);
  }
}

const URL_RE = /(https?:\/\/[^\s)]+)/g;

/** Text with URLs shown as their site (still clickable in a PDF), line breaks kept. */
function ShortLinks({ text }: { text: string }) {
  return (
    <>
      {text.split(URL_RE).map((part, i) =>
        /^https?:\/\//.test(part) ? (
          <a key={i} href={part} className="pv-link">
            {host(part)}
          </a>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

const confirmed = (s: string) => /confirm/i.test(s);

/** Travellers on the same flight share one line. */
function flightLines(flights: Flight[], people: Person[]) {
  const groups = new Map<string, { f: Flight; who: string[] }>();
  for (const f of flights) {
    const key = [f.flight_no, f.from_code, f.to_code, f.depart, f.arrive].join("|");
    const name = people.find((p) => p.id === f.person_id)?.name ?? "";
    const g = groups.get(key);
    if (g) g.who.push(name);
    else groups.set(key, { f, who: [name] });
  }
  return [...groups.values()].map(({ f, who }) => ({
    f,
    who: people.length > 1 && who.length < people.length ? who.filter(Boolean).join(" & ") : "",
  }));
}

export default function PrintView({ trip, events, days, ideas, people }: Props) {
  const [cols, setCols] = useState(2);
  const [size, setSize] = useState<Size>("M");
  const [landscape, setLandscape] = useState(false);
  const [showDetails, setShowDetails] = useState(true);
  const [showNotes, setShowNotes] = useState(true);
  const [showIdeas, setShowIdeas] = useState(false);
  const [showDoc, setShowDoc] = useState(false);
  const [showMaps, setShowMaps] = useState(!trip.hide_map);
  const map = useTripMap(trip.id, showMaps);

  // Every trip day, plus any day an event sits on outside the trip's dates.
  const dates = [...new Set([...datesBetween(trip.start_date, trip.end_date), ...events.map((e) => e.date)])].sort();
  const byDate = new Map<string, TripEvent[]>();
  for (const e of [...events].sort((a, b) => a.start_hour - b.start_hour || a.end_hour - b.end_hour || a.id - b.id)) {
    byDate.set(e.date, [...(byDate.get(e.date) ?? []), e]);
  }
  const dayInfo = new Map(days.map((d) => [d.date, d]));
  const usedStatuses = (Object.keys(STATUS) as EventStatus[]).filter((k) => k !== "none" && events.some((e) => e.status === k));

  function eventRow(e: TripEvent, stops: ReturnType<typeof dayStops>) {
    const st = STATUS[e.status] ?? STATUS.none;
    const range = rangeParts(e.start_hour, e.end_hour);
    const plain = e.status === "none";
    const links = [
      e.map_link && !e.location ? { href: e.map_link, text: "📍 map" } : null,
      e.reservation_link ? { href: e.reservation_link, text: `🎟 ${host(e.reservation_link)}` } : null,
      e.other_link ? { href: e.other_link, text: `🔗 ${host(e.other_link)}` } : null,
    ].filter((l): l is { href: string; text: string } => !!l);
    return (
      <div key={e.id} className="pv-event">
        <div
          className="pv-time"
          style={plain ? { borderColor: "#bbb" } : { background: st.bg, color: st.fg, borderColor: st.bg }}
          title={st.label}
        >
          {range ? (
            <>
              {range[0]}
              <wbr />
              {range[1]}
            </>
          ) : (
            "all day"
          )}
        </div>
        <div className="pv-body">
          <div>
            {showMaps && <StopBadge n={stopNumber(stops, e.location, e.start_hour)} />}
            <span className="pv-title">{e.title || "Untitled"}</span>
            {range && <span className="pv-faint"> · {lengthLabel(e.end_hour - e.start_hour)}</span>}
            {e.location && (
              <span className="pv-loc">
                {" · 📍 "}
                {e.map_link ? (
                  <a href={e.map_link} className="pv-link-plain">
                    {e.location}
                  </a>
                ) : (
                  e.location
                )}
              </span>
            )}
            {links.map((l) => (
              <span key={l.href} className="pv-faint">
                {" · "}
                <a href={l.href} className="pv-link">
                  {l.text}
                </a>
              </span>
            ))}
          </div>
          {flightLines(e.flights, people).map(({ f, who }) => (
            <div key={f.id} className="pv-flight">
              ✈ <b>{f.flight_no}</b> {f.from_code} {timeOf(f.depart)} → {f.to_code} {timeOf(f.arrive)}
              {dayShift(f)}
              {flightLength(f) && <span className="pv-faint"> · {flightLength(f)}</span>}
              {who && <span className="pv-faint"> · {who}</span>}
            </div>
          ))}
          {showNotes && e.notes.trim() && (
            <div className="pv-notes">
              <ShortLinks text={e.notes.trim()} />
            </div>
          )}
        </div>
      </div>
    );
  }

  function dayDetails(date: string) {
    const d = dayInfo.get(date);
    if (!d || !showDetails) return null;
    const meals = [
      d.breakfast && `B: ${d.breakfast}`,
      d.lunch && `L: ${d.lunch}`,
      d.dinner && `D: ${d.dinner}`,
    ].filter(Boolean) as string[];
    const lines: React.ReactNode[] = [];
    if (d.accommodation)
      lines.push(
        <div key="stay">
          🛏 <b>{d.accommodation}</b>
          {confirmed(d.accommodation_status) ? <span className="pv-ok"> ✓</span> : <span className="pv-warn"> (unconfirmed)</span>}
          {d.stay_address && <span className="pv-faint"> · {d.stay_address}</span>}
          {d.stay_link && (
            <span className="pv-faint">
              {" · "}
              <a href={d.stay_link} className="pv-link">
                {host(d.stay_link)}
              </a>
            </span>
          )}
        </div>
      );
    if (d.car)
      lines.push(
        <div key="car">
          🚗 <b>{d.car}</b>
          {confirmed(d.car_status) ? <span className="pv-ok"> ✓</span> : <span className="pv-warn"> (unconfirmed)</span>}
          {d.car_notes && (
            <span className="pv-faint">
              {" · "}
              <ShortLinks text={d.car_notes} />
            </span>
          )}
        </div>
      );
    if (meals.length)
      lines.push(
        <div key="meals">
          🍽 <ShortLinks text={meals.join(" · ")} />
        </div>
      );
    if (d.notes.trim())
      lines.push(
        <div key="notes" className="pv-notes">
          <ShortLinks text={d.notes.trim()} />
        </div>
      );
    return lines.length ? <div className="pv-details">{lines}</div> : null;
  }

  const firstDay = trip.start_date;
  const dayNo = (date: string) => Math.round((Date.parse(date) - Date.parse(firstDay)) / 86_400_000) + 1;
  const tripDays = datesBetween(trip.start_date, trip.end_date).length;

  const btn = (on: boolean) =>
    `rounded px-2.5 py-1 text-xs transition-colors ${on ? "bg-lift text-prose" : "text-faint hover:text-subtle"}`;
  const check = "flex items-center gap-1.5 text-xs text-subtle";

  return (
    <div className="flex flex-col gap-4">
      <style>{`@page { size: ${landscape ? "landscape" : "portrait"}; margin: 9mm; }`}</style>

      {/* Options: on screen only. */}
      <div className="no-print flex flex-wrap items-center gap-x-5 gap-y-2">
        <Link href={`/trips/${trip.id}`} className="text-sm text-faint hover:text-prose">
          ← Back to trip
        </Link>
        <div className="flex items-center gap-1.5 text-xs text-faint">
          Columns
          <div className="flex rounded border border-line p-0.5">
            {[1, 2, 3].map((n) => (
              <button key={n} className={btn(cols === n)} onClick={() => setCols(n)}>
                {n}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-faint">
          Text
          <div className="flex rounded border border-line p-0.5">
            {(Object.keys(SIZES) as Size[]).map((s) => (
              <button key={s} className={btn(size === s)} onClick={() => setSize(s)}>
                {s}
              </button>
            ))}
          </div>
        </div>
        <div className="flex rounded border border-line p-0.5">
          <button className={btn(!landscape)} onClick={() => setLandscape(false)}>
            Portrait
          </button>
          <button className={btn(landscape)} onClick={() => setLandscape(true)}>
            Landscape
          </button>
        </div>
        <label className={check}>
          <input type="checkbox" checked={showDetails} onChange={(e) => setShowDetails(e.target.checked)} />
          Stays, cars & meals
        </label>
        <label className={check}>
          <input type="checkbox" checked={showMaps} onChange={(e) => setShowMaps(e.target.checked)} />
          Day maps
        </label>
        <label className={check}>
          <input type="checkbox" checked={showNotes} onChange={(e) => setShowNotes(e.target.checked)} />
          Event notes
        </label>
        {ideas.length > 0 && (
          <label className={check}>
            <input type="checkbox" checked={showIdeas} onChange={(e) => setShowIdeas(e.target.checked)} />
            Ideas
          </label>
        )}
        {trip.doc.trim() && (
          <label className={check}>
            <input type="checkbox" checked={showDoc} onChange={(e) => setShowDoc(e.target.checked)} />
            Trip notes
          </label>
        )}
        <button
          onClick={() => window.print()}
          className="ml-auto rounded bg-accent px-4 py-1.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
        >
          Print / Save PDF
        </button>
      </div>
      <p className="no-print -mt-2 text-[11px] text-faint">
        {showMaps && map.failed && "Couldn’t load the maps right now. "}
        {showMaps && !map.failed && (!map.data || map.data.pending > 0) && "Finding places for the maps… "}
        {showMaps && map.data && map.data.missing.length > 0 && `Not on the maps: ${map.data.missing.join(", ")} (try adding the city). `}
        In the print dialog choose “Save as PDF” as the destination. Turn off “Headers and footers” for the cleanest page.
      </p>

      <div className="pv-scroll">
        <article className={`pv-sheet ${landscape ? "pv-landscape" : ""}`} style={{ fontSize: SIZES[size] }}>
          <header className="pv-head">
            <h1>{trip.name}</h1>
            <div className="pv-faint">
              {dayLabel(trip.start_date)} – {dayLabel(trip.end_date, { weekday: "short", month: "short", day: "numeric", year: "numeric" })} ·{" "}
              {tripDays} days{trip.time_zone && <> · times in {tzLabel(trip.time_zone)}</>}
            </div>
            {usedStatuses.length > 0 && (
              <div className="pv-legend">
                {usedStatuses.map((k) => (
                  <span key={k}>
                    <i style={{ background: STATUS[k].bg }} />
                    {STATUS[k].label}
                  </span>
                ))}
              </div>
            )}
          </header>

          <div className={`pv-cols pv-cols-${cols}`} style={{ columnCount: cols }}>
            {dates.map((date) => {
              const list = byDate.get(date) ?? [];
              const details = dayDetails(date);
              const n = dayNo(date);
              const stops = showMaps ? dayStops(map.data, date) : [];
              return (
                <section key={date} className="pv-day">
                  {/* The header travels with the day's details and first event, so it never sits alone at a column's foot. */}
                  <div className="pv-keep">
                    <h2>
                      {dayLabel(date)}
                      {n >= 1 && n <= tripDays && <span className="pv-faint"> · Day {n}</span>}
                    </h2>
                    {details}
                    {showMaps && map.data && stops.length > 0 && (
                      <div className="pv-map-wrap">
                        <DayMap data={map.data} date={date} />
                      </div>
                    )}
                    {list.length > 0 ? eventRow(list[0], stops) : !details && <div className="pv-faint pv-free">Nothing planned</div>}
                  </div>
                  {list.slice(1).map((e) => eventRow(e, stops))}
                </section>
              );
            })}

            {showIdeas && ideas.length > 0 && (
              <section className="pv-day">
                <div className="pv-keep">
                  <h2>Ideas</h2>
                </div>
                <ul className="pv-list">
                  {ideas.map((i) => (
                    <li key={i.id}>
                      <ShortLinks text={i.text} />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {showDoc && trip.doc.trim() && (
              <section className="pv-day">
                <div className="pv-keep">
                  <h2>Trip notes</h2>
                </div>
                <div className="pv-notes pv-doc">
                  <ShortLinks text={trip.doc.trim().replace(/\*\*([^*]+)\*\*/g, "$1")} />
                </div>
              </section>
            )}
          </div>
        </article>
      </div>
    </div>
  );
}
