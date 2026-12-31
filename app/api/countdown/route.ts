import { NextRequest } from "next/server";
import { secretMatches } from "@/lib/auth";
import { listTrips, tripStarts } from "@/lib/queries";
import { validZone } from "@/lib/time";
import { zonedInstant } from "../../trips/plan";

export const dynamic = "force-dynamic";

// Read-only countdown to the next trip, for a small Wi-Fi lamp. Only the
// trip's name and when it starts. The lamp can't sign in, so it has a secret of
// its own (LAMP_TOKEN), sent as a bearer token, or as ?token= for a device that
// can only open a link. It opens nothing else, and changing it cuts the lamp off.
//
// Counts down to the same moment as the Trips page: the first flight's
// departure or first event on day one, else midnight. A trip with no time zone
// is read in ?tz= (the page uses the viewer's own; default UTC).

const HOUR = 3600;

export async function GET(request: NextRequest) {
  const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!secretMatches(bearer || request.nextUrl.searchParams.get("token"), process.env.LAMP_TOKEN)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const tz = request.nextUrl.searchParams.get("tz") || "UTC";
  if (!validZone(tz)) return Response.json({ error: "tz must be a time zone like America/New_York" }, { status: 400 });

  try {
    const now = Date.now();
    // listTrips leaves out hidden trips.
    const [trips, starts] = await Promise.all([listTrips(), tripStarts()]);
    const next = trips
      .filter((t) => !t.done)
      .map((t) => {
        const s = starts[t.id];
        const zone = s ? s.tz : t.time_zone;
        return { name: t.name, at: zonedInstant(s?.date ?? t.start_date, s?.hour ?? 0, validZone(zone) ? zone : tz) };
      })
      .filter((t) => t.at > now)
      .sort((a, b) => a.at - b.at)[0];

    const left = next ? Math.floor((next.at - now) / 1000) : null;
    const days = left == null ? null : Math.floor(left / (24 * HOUR));
    const hours = left == null ? null : Math.floor(left / HOUR) % 24;
    const minutes = left == null ? null : Math.floor(left / 60) % 60;
    return Response.json(
      {
        trip: next?.name ?? null,
        starts_at: next ? new Date(next.at).toISOString() : null,
        starts_at_unix: next ? Math.round(next.at / 1000) : null,
        seconds_left: left,
        days,
        hours,
        minutes,
        text: next ? (days ? `${days}d ${hours}h` : hours ? `${hours}h ${minutes}m` : `${minutes}m`) : "No trips planned",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (e) {
    console.error("Travel: GET countdown failed", e);
    return Response.json({ error: "Countdown is unavailable right now" }, { status: 500 });
  }
}
