import { createHmac, scryptSync, timingSafeEqual } from "crypto";
import type { NextRequest } from "next/server";
import { getTravelDb } from "./db";

// Username + password login for the travel app. Logins live in the travel
// database (table travel_users, scrypt "salt:hash" per user), set with
//   node scripts/set-password.mjs <user> [--env .env.travel-prod]
// so no password data has to be pasted into the hosting dashboard. A user not
// in the table falls back to TRAVEL_USERS (JSON of the same hashes).
// Sessions are HMAC-signed with TRAVEL_SESSION_SECRET and expire after 30 days.

export const TRAVEL_COOKIE = "travel_session";
const MAX_AGE_S = 60 * 60 * 24 * 30;

/** TRAVEL_USERS, forgiving wrapping quotes, escaped quotes or a KEY= prefix. */
function envUsers(): Record<string, string> {
  let raw = (process.env.TRAVEL_USERS ?? "").trim().replace(/^TRAVEL_USERS\s*=\s*/, "");
  for (let i = 0; i < 3 && raw; i++) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === "string") {
        raw = parsed.trim();
        continue;
      }
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, string>) : {};
    } catch {
      const unwrapped = raw.replace(/^['"]|['"]$/g, "").replace(/\\"/g, '"');
      if (unwrapped === raw) break;
      raw = unwrapped;
    }
  }
  return {};
}

/** The stored "salt:hash" for a user: the database first, TRAVEL_USERS for anyone not in it. */
async function storedHash(username: string): Promise<string | null> {
  try {
    const db = await getTravelDb();
    const rs = await db.execute({ sql: "SELECT hash FROM travel_users WHERE username = ?", args: [username] });
    if (rs.rows.length) return String(rs.rows[0].hash);
  } catch (err) {
    console.warn("travel_users lookup failed; falling back to TRAVEL_USERS", err);
  }
  const fromEnv = envUsers()[username] ?? null;
  // Says which store had (or lacked) the user, never the hash, so a failed sign-in can be diagnosed from the logs.
  if (!fromEnv) console.warn(`Travel sign-in: no login stored for "${username}" in travel_users or TRAVEL_USERS`);
  return fromEnv;
}

function secret(): string | null {
  return process.env.TRAVEL_SESSION_SECRET || null;
}

function sign(payload: string): string {
  return createHmac("sha256", secret() ?? "").update(payload).digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export function configured(): boolean {
  return secret() != null;
}

export async function validateCredentials(username: string, password: string): Promise<boolean> {
  const stored = await storedHash(username);
  if (!stored) return false;
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) {
    console.warn(`Travel sign-in: stored login for "${username}" isn't in salt:hash form`);
    return false;
  }
  try {
    const ok = safeEqual(scryptSync(password, salt, 64).toString("hex"), hash);
    if (!ok) console.warn(`Travel sign-in: wrong password for "${username}"`);
    return ok;
  } catch {
    return false;
  }
}

export function createSessionToken(username: string): string {
  const expires = Math.floor(Date.now() / 1000) + MAX_AGE_S;
  const payload = `${username}:${expires}`;
  return `${payload}:${sign(payload)}`;
}

/** The signed-in username, or null for a missing, forged or expired session. */
export function verifySessionToken(token: string | undefined): string | null {
  if (!token || !secret()) return null;
  const parts = token.split(":");
  if (parts.length !== 3) return null;
  const [username, expires, sig] = parts;
  if (!/^[0-9a-f]+$/.test(sig) || !safeEqual(sign(`${username}:${expires}`), sig)) return null;
  if (Number(expires) < Math.floor(Date.now() / 1000)) return null;
  return username;
}

export function sessionCookieHeader(token: string): string {
  return `${TRAVEL_COOKIE}=${token}; HttpOnly; Path=/; Max-Age=${MAX_AGE_S}; SameSite=Lax${
    process.env.VERCEL ? "; Secure" : ""
  }`;
}

export function clearCookieHeader(): string {
  return `${TRAVEL_COOKIE}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`;
}

/** For API routes: the username, or a 401 response to return as-is. */
export function requireUser(request: NextRequest): { user: string } | { response: Response } {
  const user = verifySessionToken(request.cookies.get(TRAVEL_COOKIE)?.value);
  if (!user) return { response: Response.json({ error: "Unauthorized" }, { status: 401 }) };
  return { user };
}

/**
 * The secret in a trip's calendar-feed link. Calendar apps (Google, Apple)
 * fetch the feed from their own servers and can't sign in, so the link itself
 * is the key: anyone holding it can read that one trip's itinerary.
 */
export function calendarToken(tripId: number): string {
  return sign(`calendar:${tripId}`).slice(0, 32);
}

export function validCalendarToken(tripId: number, token: string | null): boolean {
  return !!token && !!secret() && /^[0-9a-f]{32}$/.test(token) && safeEqual(calendarToken(tripId), token);
}

// ---- Admin unlock -----------------------------------------------------------
// Hidden trips (trips.hidden = 1) and everything tied to them stay out of every
// page, total and feed until the admin passphrase is entered on /admin. The
// passphrase is an scrypt hash in travel_settings (key "admin_passphrase"), set
// with   node scripts/set-admin-passphrase.mjs [--env .env.travel-prod]
// Unlocking sets a cookie tied to the signed-in user, so it doesn't carry over
// if someone else signs in on the same browser. It lasts an hour, or with
// "keep unlocked" 400 days (the longest browsers keep a cookie) and survives sign-out.

export const ADMIN_COOKIE = "travel_admin";
const ADMIN_MAX_AGE_S = 60 * 60;
const ADMIN_PERMANENT_S = 60 * 60 * 24 * 400;

export async function validateAdminPassphrase(passphrase: string): Promise<boolean> {
  let stored: string | null = null;
  try {
    const db = await getTravelDb();
    const rs = await db.execute({ sql: "SELECT value FROM travel_settings WHERE key = 'admin_passphrase'" });
    if (rs.rows.length) stored = String(rs.rows[0].value);
  } catch (err) {
    console.warn("travel_settings lookup failed", err);
  }
  if (!stored) {
    console.warn("Travel admin: no passphrase set (scripts/set-admin-passphrase.mjs)");
    return false;
  }
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  try {
    return safeEqual(scryptSync(passphrase, salt, 64).toString("hex"), hash);
  } catch {
    return false;
  }
}

export function createAdminToken(username: string, permanent = false): string {
  const expires = Math.floor(Date.now() / 1000) + (permanent ? ADMIN_PERMANENT_S : ADMIN_MAX_AGE_S);
  return `${expires}:${sign(`admin:${username}:${expires}`)}`;
}

/** True when the admin cookie is valid, unexpired and was issued to this signed-in user. */
export function verifyAdminToken(username: string | null, token: string | undefined): boolean {
  if (!username || !token || !secret()) return false;
  const [expires, sig] = token.split(":");
  if (!expires || !sig || !/^[0-9a-f]+$/.test(sig)) return false;
  if (!safeEqual(sign(`admin:${username}:${expires}`), sig)) return false;
  return Number(expires) >= Math.floor(Date.now() / 1000);
}

/** A "keep unlocked" token: one that outlasts the hour a plain unlock gets. */
export function isPermanentAdminToken(token: string | undefined): boolean {
  const expires = Number(token?.split(":")[0]);
  return Number.isFinite(expires) && expires - Math.floor(Date.now() / 1000) > ADMIN_MAX_AGE_S;
}

export function adminCookieHeader(token: string, permanent = false): string {
  return `${ADMIN_COOKIE}=${token}; HttpOnly; Path=/; Max-Age=${permanent ? ADMIN_PERMANENT_S : ADMIN_MAX_AGE_S}; SameSite=Strict${
    process.env.VERCEL ? "; Secure" : ""
  }`;
}

export function clearAdminCookieHeader(): string {
  return `${ADMIN_COOKIE}=; HttpOnly; Path=/; Max-Age=0; SameSite=Strict`;
}

/** For API routes: whether hidden trips should be visible to this request. */
export function adminUnlocked(request: NextRequest): boolean {
  const user = verifySessionToken(request.cookies.get(TRAVEL_COOKIE)?.value);
  return verifyAdminToken(user, request.cookies.get(ADMIN_COOKIE)?.value);
}
