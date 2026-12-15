import type { Flight, Person, Trip, TripDay, TripEvent } from "./queries";

// A trip's itinerary as an email: day by day, with flights, stays, car
// rentals, events (times, places, links) and meals. Built only from the trip's
// own data on the server: nothing typed into the page goes into it.
//
// Email clients ignore most CSS, so this is old-school: tables and inline
// styles, light background (dark-mode clients invert it themselves), and a
// plain-text version alongside.

export const SITE = "https://travel.jascui.com";

const STATUS: Record<string, { label: string; bg: string; fg: string }> = {
  not_booked: { label: "Not booked", bg: "#FCE5CD", fg: "#4A1B0C" },
  booked: { label: "Booked", bg: "#D9EAD3", fg: "#173404" },
  unnecessary: { label: "No booking needed", bg: "#E9E5F3", fg: "#26215C" },
  transit: { label: "Transit", bg: "#D6E3F9", fg: "#042C53" },
};

const ACCENT = "#2d6a4a";
const INK = "#1d2722";
const MUTED = "#6b7a71";
const LINE = "#e3e9e5";
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const safeUrl = (u: string) => (/^https?:\/\//i.test(u.trim()) ? u.trim() : "");
const mapsUrl = (q: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;

function longDate(d: string, opts: Intl.DateTimeFormatOptions = { weekday: "long", month: "long", day: "numeric" }) {
  return new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
}

/** 9.5 → "9:30 AM"; 24 → "midnight". */
function hourLabel(h: number) {
  if (h >= 24) return "midnight";
  const min = Math.round(h * 60);
  const hh = Math.floor(min / 60);
  const mm = min % 60;
  return `${hh % 12 === 0 ? 12 : hh % 12}${mm ? `:${String(mm).padStart(2, "0")}` : ""} ${hh < 12 ? "AM" : "PM"}`;
}

/** "2026-10-14T08:05" → "8:05 AM" (plus the date when it isn't `day`). */
function flightTime(local: string, day: string) {
  const [d, hm = "00:00"] = local.split("T");
  const [h, m] = hm.split(":").map(Number);
  const t = `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  return d === day ? t : `${t} (${longDate(d, { weekday: "short", month: "short", day: "numeric" })})`;
}

function addDays(d: string, n: number) {
  return new Date(Date.parse(d + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
}

type Data = { trip: Trip; events: TripEvent[]; days: TripDay[] };

export function buildItineraryEmail({ trip, events, days }: Data, people: Person[]) {
  const who = (id: number) => people.find((p) => p.id === id)?.name ?? "";
  const dayInfo = new Map(days.map((d) => [d.date, d]));
  const dates: string[] = [];
  for (let d = trip.start_date; d <= trip.end_date; d = addDays(d, 1)) dates.push(d);
  const nDays = dates.length;
  const range =
    trip.start_date === trip.end_date
      ? longDate(trip.start_date, { weekday: "short", month: "long", day: "numeric", year: "numeric" })
      : `${longDate(trip.start_date, { weekday: "short", month: "short", day: "numeric" })} – ${longDate(trip.end_date, {
          weekday: "short",
          month: "short",
          day: "numeric",
          year: "numeric",
        })}`;
  const subject = `Itinerary: ${trip.name} (${range})`;
  const tripUrl = `${SITE}/trips/${trip.id}`;

  const html: string[] = [];
  const text: string[] = [`${trip.name.toUpperCase()}`, `${range} · ${nDays} ${nDays === 1 ? "day" : "days"}`, ""];

  const link = (href: string, label: string) =>
    `<a href="${esc(href)}" style="color:${ACCENT};text-decoration:underline;">${esc(label)}</a>`;
  const badge = (label: string, bg: string, fg: string) =>
    `<span style="display:inline-block;padding:1px 8px;border-radius:10px;background:${bg};color:${fg};font-size:11px;font-weight:600;white-space:nowrap;">${esc(label)}</span>`;
  const small = (s: string) => `<div style="font-size:13px;color:${MUTED};margin-top:2px;">${s}</div>`;

  // Flights up top: the thing everyone looks for first.
  const flights = events.flatMap((e) => e.flights.map((f) => ({ f, date: e.date })));
  if (flights.length) {
    html.push(sectionTitle("✈️ Flights"));
    text.push("FLIGHTS");
    const byFlight = new Map<string, { f: Flight; date: string; names: string[] }>();
    for (const { f, date } of flights) {
      const k = `${f.flight_no}|${f.from_code}|${f.to_code}|${f.depart}`;
      const cur = byFlight.get(k) ?? { f, date, names: [] };
      const n = who(f.person_id);
      if (n && !cur.names.includes(n)) cur.names.push(n);
      byFlight.set(k, cur);
    }
    html.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">`);
    for (const { f, names } of [...byFlight.values()].sort((a, b) => a.f.depart.localeCompare(b.f.depart))) {
      const day = f.depart.slice(0, 10);
      const route = `${f.from_code} → ${f.to_code}`;
      const cities = [f.from_city, f.to_city].every(Boolean) ? `${f.from_city} → ${f.to_city}` : "";
      html.push(
        `<tr><td style="padding:10px 0;border-bottom:1px solid ${LINE};font-family:${FONT};">` +
          `<div style="font-size:15px;color:${INK};"><strong>${esc(route)}</strong>${f.flight_no ? ` &nbsp;<span style="color:${MUTED};">${esc(f.flight_no)}</span>` : ""}</div>` +
          small(
            [
              esc(longDate(day, { weekday: "short", month: "short", day: "numeric" })),
              `departs ${esc(flightTime(f.depart, day))}`,
              `arrives ${esc(flightTime(f.arrive, day))}`,
            ].join(" · ")
          ) +
          (cities || names.length ? small([cities, names.join(" & ")].filter(Boolean).map(esc).join(" · ")) : "") +
          `</td></tr>`
      );
      text.push(
        `- ${route}${f.flight_no ? ` ${f.flight_no}` : ""}, ${longDate(day, { weekday: "short", month: "short", day: "numeric" })}: ` +
          `departs ${flightTime(f.depart, day)}, arrives ${flightTime(f.arrive, day)}${names.length ? ` (${names.join(" & ")})` : ""}`
      );
    }
    html.push(`</table>`);
    text.push("");
  }

  html.push(sectionTitle("🗓 Day by day"));
  dates.forEach((date, i) => {
    const info = dayInfo.get(date);
    const todays = events.filter((e) => e.date === date).sort((a, b) => a.start_hour - b.start_hour || a.id - b.id);
    const meals = info ? (["breakfast", "lunch", "dinner"] as const).filter((m) => info[m].trim()) : [];
    const label = `Day ${i + 1} · ${longDate(date)}`;
    text.push(label.toUpperCase());

    html.push(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;margin:0 0 14px;border:1px solid ${LINE};border-radius:8px;">` +
        `<tr><td style="padding:10px 14px;background:#f3f7f4;border-bottom:1px solid ${LINE};border-radius:8px 8px 0 0;font-family:${FONT};">` +
        `<span style="font-size:12px;font-weight:700;letter-spacing:.06em;color:${ACCENT};text-transform:uppercase;">Day ${i + 1}</span>` +
        `<span style="font-size:15px;color:${INK};font-weight:600;"> &nbsp;${esc(longDate(date))}</span>` +
        `</td></tr><tr><td style="padding:4px 14px 10px;font-family:${FONT};">`
    );

    if (!todays.length && !info?.accommodation && !info?.car && !meals.length && !info?.notes) {
      html.push(`<p style="margin:8px 0;font-size:14px;color:${MUTED};">Nothing planned yet — free day.</p>`);
      text.push("  Nothing planned yet.");
    }

    // Events
    if (todays.length) {
      html.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">`);
      for (const e of todays) {
        const time = `${hourLabel(e.start_hour)}${e.end_hour > e.start_hour ? ` – ${hourLabel(e.end_hour)}` : ""}`;
        const st = STATUS[e.status];
        const extras: string[] = [];
        if (e.location) extras.push(`📍 ${link(safeUrl(e.map_link) || mapsUrl(e.location), e.location)}`);
        else if (safeUrl(e.map_link)) extras.push(`📍 ${link(safeUrl(e.map_link), "Map")}`);
        if (safeUrl(e.reservation_link)) extras.push(link(safeUrl(e.reservation_link), "Reservation"));
        if (safeUrl(e.other_link)) extras.push(link(safeUrl(e.other_link), "Link"));
        // One line per flight, with everyone on it (not one per traveller).
        const shared = new Map<string, { f: Flight; names: string[] }>();
        for (const f of e.flights) {
          const k = `${f.flight_no}|${f.from_code}|${f.to_code}|${f.depart}`;
          const cur = shared.get(k) ?? shared.set(k, { f, names: [] }).get(k)!;
          if (who(f.person_id) && !cur.names.includes(who(f.person_id))) cur.names.push(who(f.person_id));
        }
        const flightLines = [...shared.values()].map(
          ({ f, names }) =>
            `✈️ ${esc(`${f.flight_no ? `${f.flight_no} ` : ""}${f.from_code} → ${f.to_code}, ${flightTime(f.depart, date)} – ${flightTime(f.arrive, date)}`)}${
              names.length ? ` <span style="color:${MUTED};">(${esc(names.join(" & "))})</span>` : ""
            }`
        );
        html.push(
          `<tr>` +
            `<td valign="top" style="width:86px;padding:9px 10px 9px 0;border-bottom:1px solid ${LINE};font-family:${FONT};font-size:13px;color:${MUTED};white-space:nowrap;">${esc(time)}</td>` +
            `<td valign="top" style="padding:9px 0;border-bottom:1px solid ${LINE};font-family:${FONT};">` +
            `<div style="font-size:15px;color:${INK};">${esc(e.title)}${st ? ` &nbsp;${badge(st.label, st.bg, st.fg)}` : ""}</div>` +
            (extras.length ? small(extras.join(" &nbsp;·&nbsp; ")) : "") +
            flightLines.map((l) => small(l)).join("") +
            (e.notes.trim() ? small(esc(e.notes.trim()).replace(/\n/g, "<br>")) : "") +
            `</td></tr>`
        );
        text.push(
          `  ${time}  ${e.title}${st ? ` [${st.label}]` : ""}${e.location ? ` — ${e.location}` : ""}` +
            [...shared.values()].map(({ f }) => `\n      ${f.flight_no} ${f.from_code}→${f.to_code} ${flightTime(f.depart, date)}–${flightTime(f.arrive, date)}`).join("") +
            (e.notes.trim() ? `\n      ${e.notes.trim().replace(/\n/g, "\n      ")}` : "")
        );
      }
      html.push(`</table>`);
    }

    // Meals, the night's stay, the car
    const rows: [string, string, string][] = [];
    for (const m of meals) rows.push([m[0].toUpperCase() + m.slice(1), esc(info![m]), `${m}: ${info![m]}`]);
    if (info?.accommodation) {
      const ok = info.accommodation_status === "CONFIRMED";
      const where = info.stay_address || info.accommodation;
      const parts = [
        `<strong>${esc(info.accommodation)}</strong> ${ok ? badge("Confirmed", "#D9EAD3", "#173404") : badge("Not confirmed", "#FCE5CD", "#4A1B0C")}`,
        [
          link(mapsUrl(where), info.stay_address ? info.stay_address : "Map"),
          safeUrl(info.stay_link) ? link(safeUrl(info.stay_link), "Booking") : "",
          info.non_refundable ? "non-refundable" : info.cancel_by ? `free cancellation until ${esc(longDate(info.cancel_by, { month: "short", day: "numeric" }))}` : "",
        ]
          .filter(Boolean)
          .join(" · "),
      ];
      rows.push(["Tonight", parts.join(`<br><span style="font-size:13px;color:${MUTED};">`) + "</span>", `Stay: ${info.accommodation}${ok ? " (confirmed)" : ""}${info.stay_address ? `, ${info.stay_address}` : ""}`]);
    }
    if (info?.car) {
      const ok = info.car_status === "CONFIRMED";
      rows.push([
        "Car",
        `<strong>${esc(info.car)}</strong> ${ok ? badge("Confirmed", "#D9EAD3", "#173404") : ""}` +
          (safeUrl(info.car_link) || info.car_notes ? `<br><span style="font-size:13px;color:${MUTED};">${[safeUrl(info.car_link) ? link(safeUrl(info.car_link), "Booking") : "", esc(info.car_notes)].filter(Boolean).join(" · ")}</span>` : ""),
        `Car: ${info.car}${ok ? " (confirmed)" : ""}`,
      ]);
    }
    if (info?.notes.trim()) rows.push(["Notes", esc(info.notes.trim()).replace(/\n/g, "<br>"), `Notes: ${info.notes.trim()}`]);
    if (rows.length) {
      html.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:6px;">`);
      for (const [k, v] of rows) {
        html.push(
          `<tr><td valign="top" style="width:86px;padding:6px 10px 6px 0;font-family:${FONT};font-size:12px;font-weight:600;letter-spacing:.04em;color:${MUTED};text-transform:uppercase;">${esc(k)}</td>` +
            `<td valign="top" style="padding:6px 0;font-family:${FONT};font-size:14px;color:${INK};">${v}</td></tr>`
        );
      }
      html.push(`</table>`);
      for (const [, , t] of rows) text.push(`  ${t}`);
    }
    html.push(`</td></tr></table>`);
    text.push("");
  });

  text.push(`Full trip, with the map and live updates: ${tripUrl}`);

  const body = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#eef2ef;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2ef;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#ffffff;border-radius:12px;overflow:hidden;">
<tr><td style="background:#0d1110;padding:24px 22px;font-family:${FONT};">
<div style="font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:#8aa498;">Llama + Shrimp Travels · Itinerary</div>
<div style="font-size:26px;line-height:1.25;color:#deeade;font-weight:600;margin-top:6px;">${esc(trip.name)}</div>
<div style="font-size:15px;color:#b0c8b8;margin-top:6px;">${esc(range)} · ${nDays} ${nDays === 1 ? "day" : "days"}</div>
</td></tr>
<tr><td style="padding:8px 20px 4px;font-family:${FONT};">
${html.join("\n")}
</td></tr>
<tr><td align="center" style="padding:10px 28px 28px;font-family:${FONT};">
<a href="${esc(tripUrl)}" style="display:inline-block;background:${ACCENT};color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:11px 22px;border-radius:6px;">Open the trip →</a>
<div style="font-size:12px;color:${MUTED};margin-top:12px;">Plans change — the trip page always has the latest.</div>
</td></tr>
</table>
</td></tr></table>
</body></html>`;

  return { subject, html: body, text: text.join("\n") };
}

function sectionTitle(t: string) {
  return `<div style="font-family:${FONT};font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${INK};margin:20px 0 8px;">${esc(t)}</div>`;
}
