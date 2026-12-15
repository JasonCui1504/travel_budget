import nodemailer from "nodemailer";
import { getTravelDb } from "./db";

// Sends trip itineraries from the site's own Gmail account (an account made
// just for this, so its app password unlocks nothing else). Settings, all in
// Vercel's environment variables, never in the browser:
//   GMAIL_USER          the sending address, e.g. trips.site@gmail.com
//   GMAIL_APP_PASSWORD  a Google "app password" for it (needs 2-Step Verification)
//   ITINERARY_EMAILS    who gets itineraries: comma-separated addresses
// Recipients come only from ITINERARY_EMAILS, never from a request, so a
// signed-in browser can't point the site's mail at anyone else.

/** At most this many itinerary emails in any hour, across all trips. */
export const SENDS_PER_HOUR = 5;

const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;

export function recipients(): string[] {
  return (process.env.ITINERARY_EMAILS ?? "")
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter((s) => EMAIL.test(s))
    .slice(0, 5);
}

/** What's missing before mail can go out ("" when ready). */
export function mailSetupProblem(): string {
  const missing = [
    !process.env.GMAIL_USER && "GMAIL_USER",
    !process.env.GMAIL_APP_PASSWORD && "GMAIL_APP_PASSWORD",
    !recipients().length && "ITINERARY_EMAILS",
  ].filter(Boolean);
  return missing.length ? `Email isn't set up yet: add ${missing.join(", ")} in Vercel's environment variables.` : "";
}

export async function sendMail(msg: { subject: string; html: string; text: string }) {
  const user = process.env.GMAIL_USER!;
  const transport = nodemailer.createTransport({
    service: "gmail",
    auth: { user, pass: (process.env.GMAIL_APP_PASSWORD ?? "").replace(/\s+/g, "") },
  });
  await transport.sendMail({
    from: { name: "Llama + Shrimp Travels", address: user },
    to: recipients(),
    subject: msg.subject,
    html: msg.html,
    text: msg.text,
  });
}

/** Sends with the Send button in the last hour (scheduled ones don't count), and the trip's last send. */
export async function sendLog(tripId: number) {
  const db = await getTravelDb();
  const [recent, last] = await Promise.all([
    db.execute("SELECT COUNT(*) AS n FROM itinerary_sends WHERE kind = 'manual' AND sent_at > datetime('now', '-1 hour')"),
    db.execute({ sql: "SELECT sent_at, sent_by FROM itinerary_sends WHERE trip_id = ? ORDER BY id DESC LIMIT 1", args: [tripId] }),
  ]);
  const l = last.rows[0];
  return {
    lastHour: Number(recent.rows[0].n),
    last: l ? { at: String(l.sent_at).replace(" ", "T") + "Z", by: String(l.sent_by) } : null,
  };
}

/** kind: 'manual' (the Send button), 'progress' or 'countdown' (scheduled, lib/trip-emails.ts). */
export async function logSend(tripId: number, user: string, kind = "manual") {
  const db = await getTravelDb();
  await db.execute({ sql: "INSERT INTO itinerary_sends (trip_id, sent_by, kind) VALUES (?, ?, ?)", args: [tripId, user, kind] });
}
