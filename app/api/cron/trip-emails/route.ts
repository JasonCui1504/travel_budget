import { timingSafeEqual } from "crypto";
import { NextRequest } from "next/server";
import { verifySessionToken, TRAVEL_COOKIE } from "@/lib/auth";
import { sendScheduled } from "@/lib/trip-emails";

// Called once a day by Vercel Cron (vercel.json), which sends
// "Authorization: Bearer <CRON_SECRET>" when CRON_SECRET is set in Vercel.
// Signed in, ?dry lists what today's run would send without sending.

export const maxDuration = 60;

function fromCron(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const got = Buffer.from(request.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function GET(request: NextRequest) {
  const today = new Date().toISOString().slice(0, 10);
  const signedIn = !!verifySessionToken(request.cookies.get(TRAVEL_COOKIE)?.value);
  if (signedIn && request.nextUrl.searchParams.has("dry")) {
    return Response.json({ today, ...(await sendScheduled(today, true)) });
  }
  if (!fromCron(request)) {
    const error = process.env.CRON_SECRET ? "Unauthorized" : "Set CRON_SECRET in Vercel's environment variables";
    return Response.json({ error }, { status: 401 });
  }
  const out = await sendScheduled(today);
  if (out.problem) console.error("Travel: scheduled emails skipped:", out.problem);
  return Response.json({ today, ...out });
}
