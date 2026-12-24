import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { listTrips } from "@/lib/queries";

export const dynamic = "force-dynamic";

/** The pages worth keeping for offline (app/OfflineCopy.tsx): budget, trip list, and the next few trips. */
export async function GET(request: NextRequest) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  // A day's slack, so a trip's last day still counts west of UTC.
  const since = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const trips = (await listTrips())
    .filter((t) => t.end_date >= since)
    .sort((a, b) => a.start_date.localeCompare(b.start_date))
    .slice(0, 6);
  return Response.json({ pages: ["/", "/trips", ...trips.map((t) => `/trips/${t.id}`)] }, { headers: { "Cache-Control": "no-store" } });
}
