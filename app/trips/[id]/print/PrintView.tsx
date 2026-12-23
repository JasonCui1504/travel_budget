"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { EventStatus } from "@/lib/db";
import type { Flight, Person, Trip, TripDay, TripEvent, TripIdea } from "@/lib/queries";
import type { DayWeather } from "@/lib/weather";
import { clock, deadline, shortDate, STATUS, tzLabel, weatherLook } from "../../plan";
import { inputCls } from "../../../api";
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

// The print options, kept per device so the next trip prints the same way.
const SETTINGS_KEY = "travel-print-settings";
const DEFAULTS = {
  cols: 2,
  size: "M" as Size,
  landscape: false,
  details: true,
  notes: true,
  ideas: false,
  doc: false,
  checklist: true,
  weather: true,
  pageNumbers: true,
  dayPerPage: false,
};
type Settings = typeof DEFAULTS;

function usePrintSettings(): [Settings, (patch: Partial<Settings>) => void] {
  const raw = useSyncExternalStore(
    (cb) => {
      window.addEventListener("storage", cb);
      window.addEventListener(SETTINGS_KEY, cb);
      return () => {
        window.removeEventListener("storage", cb);
        window.removeEventListener(SETTINGS_KEY, cb);
      };
    },
    () => {
      try {
        return localStorage.getItem(SETTINGS_KEY) ?? "";
      } catch {
        return "";
      }
    },
    () => ""
  );
  const settings = useMemo(() => {
    try {
      return { ...DEFAULTS, ...(raw ? (JSON.parse(raw) as Partial<Settings>) : {}) };
    } catch {
      return DEFAULTS;
    }
  }, [raw]);
  const update = (patch: Partial<Settings>) => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...settings, ...patch }));
    } catch {
      // Private mode: nothing is kept, and the page can't follow the change either.
    }
    window.dispatchEvent(new Event(SETTINGS_KEY));
  };
  return [settings, update];
}

type WeatherDays = Record<string, { place: string; weather?: DayWeather; later?: string } | null>;

/** The trip's forecast per day (only days within the next ten or so have one). */
function useWeather(tripId: number, enabled: boolean) {
  const [days, setDays] = useState<WeatherDays | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let stop = false;
    let tries = 0;
    async function load() {
      try {
        const res = await fetch(`/api/trips/${tripId}/weather`);
        const d = res.ok ? ((await res.json()) as { days: WeatherDays; pending: number }) : null;
        if (stop || !d) return;
        setDays(d.days);
        if (d.pending > 0 && ++tries < 10) setTimeout(load, 2000);
      } catch {
        // No forecast: the itinerary prints without it.
      }
    }
    load();
    return () => {
      stop = true;
    };
  }, [tripId, enabled]);
  return days;
}

/** Text safe inside a CSS string: anything but plain letters, digits and spaces as a \hex escape. */
function cssString(text: string) {
  return `"${[...text].map((c) => (/[\w .,:;!?&'()\-–—]/.test(c) ? c : `\\${c.codePointAt(0)!.toString(16)} `)).join("")}"`;
}

const norm = (t: string) => t.trim().replace(/\s+/g, " ").toLowerCase();

type Run = { name: string; from: string; to: string; nights: number; confirmed: boolean; cancelBy: string; nonRefundable: boolean };

/** Consecutive nights at the same stay (or days with the same car) as one booking. */
function runs(days: TripDay[], car: boolean): Run[] {
  const out: Run[] = [];
  for (const d of [...days].sort((a, b) => a.date.localeCompare(b.date))) {
    const name = (car ? d.car : d.accommodation).trim();
    if (!name) continue;
    const confirmed = /confirm/i.test(car ? d.car_status : d.accommodation_status);
    const cancelBy = car ? d.car_cancel_by : d.cancel_by;
    const nonRefundable = car ? d.car_non_refundable : d.non_refundable;
    const last = out[out.length - 1];
    const next = last && new Date(Date.parse(last.to) + 86_400_000).toISOString().slice(0, 10);
    if (last && norm(last.name) === norm(name) && next === d.date) {
      last.to = d.date;
      last.nights++;
      last.confirmed &&= confirmed;
      if (cancelBy && (!last.cancelBy || cancelBy < last.cancelBy)) last.cancelBy = cancelBy;
      last.nonRefundable ||= nonRefundable;
    } else {
      out.push({ name, from: d.date, to: d.date, nights: 1, confirmed, cancelBy, nonRefundable });
    }
  }
  return out;
}

export default function PrintView({ trip, events, days, ideas, people }: Props) {
  const [settings, set] = usePrintSettings();
  const { cols, size, landscape } = settings;
  const showDetails = settings.details;
  const showNotes = settings.notes;
  const showIdeas = settings.ideas;
  const showDoc = settings.doc;
  // Maps follow the trip's own map switch rather than a saved setting.
  const [showMaps, setShowMaps] = useState(!trip.hide_map);
  const map = useTripMap(trip.id, showMaps);
  const weather = useWeather(trip.id, settings.weather);
  const today = new Date().toISOString().slice(0, 10);

  // Every trip day, plus any day an event sits on outside the trip's dates.
  const allDates = [...new Set([...datesBetween(trip.start_date, trip.end_date), ...events.map((e) => e.date)])].sort();
  // Which days to print: the whole trip unless narrowed.
  const [range, setRange] = useState<[string, string]>([allDates[0], allDates[allDates.length - 1]]);
  const [from, to] = range[0] <= range[1] ? range : [range[1], range[0]];
  const dates = allDates.filter((d) => d >= from && d <= to);
  const partial = dates.length < allDates.length;
  const inRange = (d: string) => d >= from && d <= to;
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

  /** "🌦️ Drizzle 61°/44° · 30% rain · ↑6:58 AM ↓6:05 PM", when there's a forecast for the day. */
  function weatherLine(date: string) {
    const x = settings.weather ? weather?.[date]?.weather : undefined;
    if (!x) return null;
    const look = weatherLook(x.code);
    return (
      <span className="pv-weather">
        {look.icon} {look.label} {x.max}°/{x.min}°{x.rain != null && x.rain >= 20 ? ` · ${x.rain}% rain` : ""}
        {x.sunrise && x.sunset && ` · ↑${clock(x.sunrise)} ↓${clock(x.sunset)}`}
      </span>
    );
  }

  // What still needs doing before the trip, for the days being printed.
  const toBook = events
    .filter((e) => e.status === "not_booked" && inRange(e.date))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start_hour - b.start_hour);
  const shownDays = days.filter((d) => inRange(d.date));
  const bookings = [...runs(shownDays, false).map((r) => ({ ...r, car: false })), ...runs(shownDays, true).map((r) => ({ ...r, car: true }))];
  const unconfirmed = bookings.filter((b) => !b.confirmed).sort((a, b) => a.from.localeCompare(b.from));
  const deadlines = bookings
    .filter((b) => b.nonRefundable || (b.cancelBy && b.cancelBy >= today))
    .sort((a, b) => (a.nonRefundable ? "9" : a.cancelBy).localeCompare(b.nonRefundable ? "9" : b.cancelBy));
  const hasChecklist = toBook.length + unconfirmed.length + deadlines.length > 0;
  const span = (b: Run) => (b.nights > 1 ? `${shortDate(b.from)}–${shortDate(b.to)}` : shortDate(b.from));

  function checklist() {
    return (
      <section className="pv-check">
        <h2>Before you go</h2>
        <div className="pv-check-cols">
          {toBook.length > 0 && (
            <div>
              <h3>Not booked yet ({toBook.length})</h3>
              <ul>
                {toBook.map((e) => (
                  <li key={e.id}>
                    <span className="pv-box" />
                    <span>
                      <span className="pv-faint">{shortDate(e.date, true)}, {hm(e.start_hour, true)}</span> {e.title || "Untitled"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {unconfirmed.length > 0 && (
            <div>
              <h3>Not confirmed</h3>
              <ul>
                {unconfirmed.map((b) => (
                  <li key={`${b.car}${b.from}`}>
                    <span className="pv-box" />
                    <span>
                      {b.car ? "🚗" : "🛏"} {b.name} <span className="pv-faint">· {span(b)}{!b.car && b.nights > 1 ? ` (${b.nights} nights)` : ""}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {deadlines.length > 0 && (
            <div>
              <h3>Free cancellation</h3>
              <ul>
                {deadlines.map((b) => {
                  const d = b.nonRefundable ? null : deadline(b.cancelBy, today);
                  return (
                    <li key={`${b.car}${b.from}`}>
                      <span className="pv-dot">•</span>
                      <span>
                        {b.car ? "🚗" : "🛏"} {b.name} <span className="pv-faint">({span(b)})</span> ·{" "}
                        {d ? (
                          <b>
                            by {shortDate(b.cancelBy, true)} <span className="pv-faint">({d.text})</span>
                          </b>
                        ) : (
                          <span className="pv-warn">non-refundable</span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </section>
    );
  }

  function daySection(date: string) {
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
            {weatherLine(date)}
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
  }

  const firstDay = trip.start_date;
  const dayNo = (date: string) => Math.round((Date.parse(date) - Date.parse(firstDay)) / 86_400_000) + 1;
  const tripDays = datesBetween(trip.start_date, trip.end_date).length;

  const btn = (on: boolean) =>
    `rounded px-2.5 py-1 text-xs transition-colors ${on ? "bg-lift text-prose" : "text-faint hover:text-subtle"}`;
  const check = "flex items-center gap-1.5 text-xs text-subtle";
  const sel = `${inputCls} py-0.5 text-xs`;

  return (
    <div className="flex flex-col gap-4">
      <style>
        {`@page { size: ${landscape ? "landscape" : "portrait"}; margin: 9mm 9mm ${settings.pageNumbers ? "12mm" : "9mm"}; ${
          settings.pageNumbers
            ? `@bottom-left { content: ${cssString(trip.name)}; font: 7pt system-ui, sans-serif; color: #777; }
               @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 7pt system-ui, sans-serif; color: #777; }`
            : ""
        } }`}
      </style>

      {/* Options: on screen only. */}
      <div className="no-print flex flex-wrap items-center gap-x-5 gap-y-2">
        <Link href={`/trips/${trip.id}`} className="text-sm text-faint hover:text-prose">
          ← Back to trip
        </Link>
        <div className="flex items-center gap-1.5 text-xs text-faint">
          Columns
          <div className="flex rounded border border-line p-0.5">
            {[1, 2, 3].map((n) => (
              <button key={n} className={btn(cols === n)} onClick={() => set({ cols: n })}>
                {n}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-faint">
          Text
          <div className="flex rounded border border-line p-0.5">
            {(Object.keys(SIZES) as Size[]).map((s) => (
              <button key={s} className={btn(size === s)} onClick={() => set({ size: s })}>
                {s}
              </button>
            ))}
          </div>
        </div>
        <div className="flex rounded border border-line p-0.5">
          <button className={btn(!landscape)} onClick={() => set({ landscape: false })}>
            Portrait
          </button>
          <button className={btn(landscape)} onClick={() => set({ landscape: true })}>
            Landscape
          </button>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-faint">
          Days
          <select value={from} onChange={(e) => setRange([e.target.value, to < e.target.value ? e.target.value : to])} className={sel} aria-label="First day to print">
            {allDates.map((d) => (
              <option key={d} value={d}>
                {dayLabel(d)}
              </option>
            ))}
          </select>
          to
          <select value={to} onChange={(e) => setRange([from > e.target.value ? e.target.value : from, e.target.value])} className={sel} aria-label="Last day to print">
            {allDates.map((d) => (
              <option key={d} value={d}>
                {dayLabel(d)}
              </option>
            ))}
          </select>
          {partial && (
            <button className="text-faint underline hover:text-prose" onClick={() => setRange([allDates[0], allDates[allDates.length - 1]])}>
              all
            </button>
          )}
        </div>
        <label className={check}>
          <input type="checkbox" checked={settings.dayPerPage} onChange={(e) => set({ dayPerPage: e.target.checked })} />
          Each day on its own page
        </label>
        <label className={check}>
          <input type="checkbox" checked={showDetails} onChange={(e) => set({ details: e.target.checked })} />
          Stays, cars & meals
        </label>
        <label className={check}>
          <input type="checkbox" checked={showMaps} onChange={(e) => setShowMaps(e.target.checked)} />
          Day maps
        </label>
        <label className={check}>
          <input type="checkbox" checked={showNotes} onChange={(e) => set({ notes: e.target.checked })} />
          Event notes
        </label>
        <label className={check}>
          <input type="checkbox" checked={settings.checklist} onChange={(e) => set({ checklist: e.target.checked })} />
          Booking checklist
        </label>
        <label className={check}>
          <input type="checkbox" checked={settings.weather} onChange={(e) => set({ weather: e.target.checked })} />
          Weather
        </label>
        <label className={check}>
          <input type="checkbox" checked={settings.pageNumbers} onChange={(e) => set({ pageNumbers: e.target.checked })} />
          Page numbers
        </label>
        {ideas.length > 0 && (
          <label className={check}>
            <input type="checkbox" checked={showIdeas} onChange={(e) => set({ ideas: e.target.checked })} />
            Ideas
          </label>
        )}
        {trip.doc.trim() && (
          <label className={check}>
            <input type="checkbox" checked={showDoc} onChange={(e) => set({ doc: e.target.checked })} />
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
        {settings.checklist && !hasChecklist && "Nothing left to book or confirm for these days. "}
        In the print dialog choose “Save as PDF” as the destination and turn off “Headers and footers”
        {settings.pageNumbers ? " (this page adds its own page numbers)." : " for the cleanest page."}
      </p>

      <div className="pv-scroll">
        <article className={`pv-sheet ${landscape ? "pv-landscape" : ""}`} style={{ fontSize: SIZES[size] }}>
          <header className="pv-head">
            <h1>{trip.name}</h1>
            <div className="pv-faint">
              {dayLabel(trip.start_date)} – {dayLabel(trip.end_date, { weekday: "short", month: "short", day: "numeric", year: "numeric" })} ·{" "}
              {tripDays} days{trip.time_zone && <> · times in {tzLabel(trip.time_zone)}</>}
              {partial && (
                <b className="pv-range">
                  {" "}
                  · this printout: {dayLabel(from)}
                  {from !== to && <> – {dayLabel(to)}</>}
                </b>
              )}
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

          {settings.checklist && hasChecklist && checklist()}

          {settings.dayPerPage ? (
            // A page break inside one multi-column block only moves to the next column, so each day gets its own block.
            dates.map((date, i) => (
              <div key={date} className={`pv-cols pv-cols-${cols}${i > 0 ? " pv-new-page" : ""}`} style={{ columnCount: cols }}>
                {daySection(date)}
              </div>
            ))
          ) : (
            <div className={`pv-cols pv-cols-${cols}`} style={{ columnCount: cols }}>
              {dates.map(daySection)}
            </div>
          )}
          {((showIdeas && ideas.length > 0) || (showDoc && trip.doc.trim())) && (
            <div className={`pv-cols pv-cols-${cols}${settings.dayPerPage ? " pv-new-page" : ""}`} style={{ columnCount: cols }}>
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
          )}
        </article>
      </div>
    </div>
  );
}
