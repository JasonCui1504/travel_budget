import { getTravelDb } from "./db";
import { buildItineraryEmail, type EmailKind } from "./itinerary-email";
import { logSend, mailSetupProblem, sendMail } from "./mail";
import { getTrip, listPeople, listTrips, type Trip } from "./queries";

// Scheduled trip emails, sent by the daily Vercel cron (vercel.json →
// /api/cron/trip-emails) to the same ITINERARY_EMAILS list as the Send button:
//   - countdown: every day in the 7 days before a trip starts ("3 days to go")
//   - progress:  every Monday for trips further out than that (weekly progress update)
// Only trips that aren't done, hidden or switched off (trips.auto_email = 0).
// Each trip gets at most one scheduled email a day, even if the cron runs twice.

/** Days before the start that get a daily email. */
export const COUNTDOWN_DAYS = 7;
/** Progress updates go out on this weekday (0 = Sunday, 1 = Monday…). */
export const PROGRESS_WEEKDAY = 1;
export const PROGRESS_DAY_NAME = "Monday";

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86_400_000);

/** The scheduled email due for a trip on `today` (YYYY-MM-DD), if any. */
export function dueKind(trip: Pick<Trip, "start_date" | "done" | "hidden" | "auto_email">, today: string): Exclude<EmailKind, "itinerary"> | null {
  if (trip.done || trip.hidden || !trip.auto_email) return null;
  const until = daysBetween(today, trip.start_date);
  if (until >= 1 && until <= COUNTDOWN_DAYS) return "countdown";
  if (until > COUNTDOWN_DAYS && new Date(today + "T12:00:00Z").getUTCDay() === PROGRESS_WEEKDAY) return "progress";
  return null;
}

/** When this trip's next scheduled email goes out, for the email window ("" = none coming). */
export function nextScheduled(trip: Pick<Trip, "start_date" | "done" | "hidden" | "auto_email">, today: string): { date: string; kind: EmailKind } | null {
  for (let i = 0; i <= 7 + COUNTDOWN_DAYS; i++) {
    const d = new Date(Date.parse(today + "T00:00:00Z") + i * 86_400_000).toISOString().slice(0, 10);
    const kind = dueKind(trip, d);
    if (kind) return { date: d, kind };
  }
  return null;
}

export type CronResult = { trip_id: number; trip: string; kind: string; status: "sent" | "already sent" | "would send" | "failed"; error?: string };

/** Sends today's scheduled emails (or, with dryRun, lists what would go). */
export async function sendScheduled(today: string, dryRun = false): Promise<{ problem: string; results: CronResult[] }> {
  const problem = mailSetupProblem();
  const db = await getTravelDb();
  const [trips, people, sentToday] = await Promise.all([
    listTrips(),
    listPeople(),
    db.execute({
      sql: "SELECT trip_id, kind FROM itinerary_sends WHERE kind != 'manual' AND date(sent_at) = ?",
      args: [today],
    }),
  ]);
  const already = new Set(sentToday.rows.map((r) => `${r.trip_id}|${r.kind}`));
  const results: CronResult[] = [];
  for (const t of trips) {
    const kind = dueKind(t, today);
    if (!kind) continue;
    const base = { trip_id: t.id, trip: t.name, kind };
    if (already.has(`${t.id}|${kind}`)) {
      results.push({ ...base, status: "already sent" });
      continue;
    }
    if (dryRun || problem) {
      results.push({ ...base, status: "would send" });
      continue;
    }
    try {
      const data = await getTrip(t.id);
      if (!data) continue;
      await sendMail(buildItineraryEmail(data, people, { kind, today }));
      await logSend(t.id, "schedule", kind);
      results.push({ ...base, status: "sent" });
    } catch (e) {
      console.error(`Travel: scheduled ${kind} email for trip ${t.id} failed`, e);
      results.push({ ...base, status: "failed", error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { problem, results };
}
