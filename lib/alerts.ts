import * as webpush from "web-push"; // v4 has no default export, though its types claim one
import { timeLabel, tzLabel } from "@/app/trips/plan";
import { getTravelDb } from "./db";
import { getTrip, listPeople, listTrips, type Person, type Trip, type TripEvent } from "./queries";
import { instantOf, validZone } from "./time";

// Phone alerts during a trip, as web push notifications. Each phone switches
// them on for itself (app/trips/[id]/TripAlerts.tsx); a GitHub Actions timer
// (.github/workflows/trip-alerts.yml) calls /api/cron/trip-alerts every ten
// minutes or so, which sends whatever is due:
//   - each event on the calendar, up to 45 minutes before it starts
//   - your own flights, up to 3 hours before departure
// Not for trips that are hidden or marked done, nor events already ticked off.

/** How long before the start an alert becomes due. The timer can run late, so the text gives the time, not "in 45 min". */
const EVENT_LEAD = 45 * 60_000;
const FLIGHT_LEAD = 3 * 3_600_000;

export type Device = { endpoint: string; p256dh: string; auth: string; username: string; tz: string };
type Message = { title: string; body: string; url: string };
type Alert = Message & { key: string; at: number };

/** Only the browsers' own push services: the server posts to this address, so it can't be just any URL. */
export function validEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string" || endpoint.length > 1000) return false;
  try {
    const u = new URL(endpoint);
    return (
      u.protocol === "https:" &&
      !u.port &&
      /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)+notify\.windows\.com)$/.test(u.hostname)
    );
  } catch {
    return false;
  }
}

/** The key pair that signs our alerts, made on first use. Replacing it means every phone has to switch alerts on again. */
export async function pushKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const db = await getTravelDb();
  const read = async () => (await db.execute("SELECT value FROM travel_settings WHERE key = 'push_keys'")).rows[0]?.value;
  let saved = await read();
  if (!saved) {
    // OR IGNORE, then read back: two first requests at once must end up with the same pair.
    await db.execute({
      sql: "INSERT OR IGNORE INTO travel_settings (key, value) VALUES ('push_keys', ?)",
      args: [JSON.stringify(webpush.generateVAPIDKeys())],
    });
    saved = await read();
  }
  return JSON.parse(String(saved));
}

export async function saveDevice(d: Device): Promise<void> {
  const db = await getTravelDb();
  await db.execute({
    sql: `INSERT INTO alert_devices (endpoint, p256dh, auth, username, tz) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, username = excluded.username, tz = excluded.tz`,
    args: [d.endpoint, d.p256dh, d.auth, d.username, d.tz],
  });
}

export async function removeDevice(endpoint: string): Promise<void> {
  const db = await getTravelDb();
  await db.batch(
    [
      { sql: "DELETE FROM alert_sends WHERE endpoint = ?", args: [endpoint] },
      { sql: "DELETE FROM alert_devices WHERE endpoint = ?", args: [endpoint] },
    ],
    "write"
  );
}

/** Sends one notification; `ttl` is how many seconds it's still worth delivering to a phone that's offline. */
export async function push(d: Device, msg: Message, ttl: number): Promise<void> {
  const keys = await pushKeys();
  await webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, JSON.stringify(msg), {
    vapidDetails: { subject: "https://travel.jascui.com", ...keys },
    TTL: Math.max(60, Math.round(ttl)),
    urgency: "high",
    timeout: 10_000,
  });
}

const hhmm = (hour: number) => {
  const min = Math.round(hour * 60);
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
};

/** The alerts due at `now` on one trip, for one phone. */
export function dueAlerts(trip: Trip, events: TripEvent[], people: Person[], device: Pick<Device, "username" | "tz">, now: number): Alert[] {
  const tz = [trip.time_zone, device.tz].find(validZone) ?? "UTC";
  const me = people.find((p) => p.slug === device.username);
  const url = `/trips/${trip.id}`;
  const out: Alert[] = [];
  for (const e of events) {
    if (e.done) continue;
    if (e.flights.length) {
      for (const f of e.flights) {
        // Your own flight; a login that isn't one of the travellers gets everyone's.
        if (!f.from_tz || (me && f.person_id !== me.id)) continue;
        const at = instantOf(f.depart, f.from_tz);
        if (now < at - FLIGHT_LEAD || now >= at) continue;
        const [h, m] = f.depart.slice(11, 16).split(":").map(Number);
        out.push({
          key: `flight-${f.id}-${at}`,
          at,
          title: `✈ ${f.from_code} → ${f.to_code}${f.flight_no ? ` (${f.flight_no})` : ""}`,
          body: `Departs at ${timeLabel(h + m / 60)}, ${tzLabel(f.from_tz)}`,
          url,
        });
      }
      continue;
    }
    if (e.date < trip.start_date || e.date > trip.end_date) continue;
    // A whole-day block (12 AM to midnight) has no start worth an alert at 11 PM the night before.
    if (e.start_hour === 0 && e.end_hour === 24) continue;
    const at = instantOf(`${e.date}T${hhmm(e.start_hour)}`, tz);
    if (now < at - EVENT_LEAD || now >= at) continue;
    out.push({
      key: `event-${e.id}-${at}`,
      at,
      title: e.title,
      body: `Starts at ${timeLabel(e.start_hour)}${e.location ? ` · ${e.location}` : ""}`,
      url,
    });
  }
  return out;
}

const day = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Sends every alert that's due and not sent yet. Safe to run as often as you like. */
export async function sendDueAlerts(now = Date.now()): Promise<{ devices: number; sent: number; failed: number }> {
  const db = await getTravelDb();
  const rs = await db.execute("SELECT * FROM alert_devices");
  const devices: Device[] = rs.rows.map((r) => ({
    endpoint: String(r.endpoint),
    p256dh: String(r.p256dh),
    auth: String(r.auth),
    username: String(r.username),
    tz: String(r.tz),
  }));
  const out = { devices: devices.length, sent: 0, failed: 0 };
  if (!devices.length) return out;

  // Two days' slack around "under way": time zones, and a flight out the night before.
  const live = (await listTrips()).filter((t) => !t.done && t.start_date <= day(now + 2 * 86_400_000) && t.end_date >= day(now - 2 * 86_400_000));
  if (!live.length) return out;
  const [people, ...trips] = await Promise.all([listPeople(), ...live.map((t) => getTrip(t.id))]);

  await Promise.all(
    devices.map(async (d) => {
      const due = trips.flatMap((t) => (t ? dueAlerts(t.trip, t.events, people, d, now) : []));
      for (const a of due) {
        // Claimed before sending, so overlapping runs can't both send it.
        const claim = await db.execute({ sql: "INSERT OR IGNORE INTO alert_sends (endpoint, key) VALUES (?, ?)", args: [d.endpoint, a.key] });
        if (!claim.rowsAffected) continue;
        try {
          await push(d, { title: a.title, body: a.body, url: a.url }, (a.at - now) / 1000);
          out.sent++;
        } catch (e) {
          out.failed++;
          // 404/410: alerts were switched off, or the app was removed from that phone.
          if (e instanceof webpush.WebPushError && (e.statusCode === 404 || e.statusCode === 410)) {
            await removeDevice(d.endpoint);
            return;
          }
          console.error("Travel: trip alert failed", e instanceof webpush.WebPushError ? `${e.statusCode} ${e.body}` : e);
          await db.execute({ sql: "DELETE FROM alert_sends WHERE endpoint = ? AND key = ?", args: [d.endpoint, a.key] }); // try again next run
        }
      }
    })
  );
  await db.execute("DELETE FROM alert_sends WHERE sent_at < datetime('now', '-30 days')");
  return out;
}
