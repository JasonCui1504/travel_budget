import { NextRequest } from "next/server";
import {
  adminCookieHeader,
  adminUnlocked,
  clearAdminCookieHeader,
  createAdminToken,
  requireUser,
  validateAdminPassphrase,
} from "@/lib/auth";
import { getTravelDb } from "@/lib/db";

// Admin unlock for hidden trips (see lib/auth.ts). POST { passphrase } unlocks
// for an hour (or, with remember: true, permanently on this browser), PATCH keeps
// an existing unlock permanently, DELETE locks again, PUT { trip_id, hidden }
// hides or shows a trip.

// Per-user throttle on passphrase attempts (best effort: in-memory, per instance).
const attempts = new Map<string, { count: number; resetAt: number }>();
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;

function limited(key: string): boolean {
  const now = Date.now();
  const e = attempts.get(key);
  if (!e || now > e.resetAt) {
    attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  e.count++;
  return e.count > MAX_ATTEMPTS;
}

export async function POST(request: NextRequest) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  const key = `${auth.user}|${ip}`;
  if (limited(key)) return Response.json({ error: "Too many attempts. Try again in 15 minutes." }, { status: 429 });
  const { passphrase, remember } = await request.json().catch(() => ({}));
  if (typeof passphrase !== "string" || !(await validateAdminPassphrase(passphrase))) {
    console.warn(`Travel admin: wrong passphrase from "${auth.user}"`);
    return Response.json({ error: "Wrong passphrase" }, { status: 403 });
  }
  attempts.delete(key);
  const res = Response.json({ ok: true });
  res.headers.set("Set-Cookie", adminCookieHeader(createAdminToken(auth.user, !!remember), !!remember));
  return res;
}

/** Turns the current (hour-long) unlock into a permanent one, without asking for the passphrase again. */
export async function PATCH(request: NextRequest) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  if (!adminUnlocked(request)) return Response.json({ error: "Locked — enter the passphrase again" }, { status: 403 });
  const res = Response.json({ ok: true, permanent: true });
  res.headers.set("Set-Cookie", adminCookieHeader(createAdminToken(auth.user, true), true));
  return res;
}

export async function DELETE() {
  const res = Response.json({ ok: true });
  res.headers.set("Set-Cookie", clearAdminCookieHeader());
  return res;
}

export async function PUT(request: NextRequest) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  if (!adminUnlocked(request)) return Response.json({ error: "Locked — enter the passphrase again" }, { status: 403 });
  const b = await request.json().catch(() => ({}));
  const tripId = Number(b.trip_id);
  if (!Number.isInteger(tripId) || tripId <= 0) return Response.json({ error: "trip_id is required" }, { status: 400 });
  const db = await getTravelDb();
  const rs = await db.execute({ sql: "UPDATE trips SET hidden = ? WHERE id = ?", args: [b.hidden ? 1 : 0, tripId] });
  if (!rs.rowsAffected) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ ok: true });
}
