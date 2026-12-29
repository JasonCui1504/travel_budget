import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { suggestPins } from "@/lib/atlas-suggestions";
import { getTravelDb } from "@/lib/db";
import { listTrips } from "@/lib/queries";

/** Suggestions for one trip, picked in the "New place" form. */
const PER_TRIP = 4;

/**
 * Suggested Atlas pins: one per past (visible) trip with no pin yet, its
 * busiest town; or with ?trip=<id> the top few for that one trip (past or upcoming).
 * `pending` > 0 means some places still need looking up: ask again.
 */
export async function GET(request: NextRequest) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  const today = new Date().toISOString().slice(0, 10);
  const tripId = Number(request.nextUrl.searchParams.get("trip")) || null;
  const db = await getTravelDb();
  // A wishlist pin doesn't mean we've been, so it doesn't rule a town out.
  const [trips, pinned] = await Promise.all([
    listTrips(),
    db.execute("SELECT lat, lng, trip_id FROM atlas_places WHERE trip_id IS NOT NULL OR wishlist = 0"),
  ]);
  // listTrips leaves out hidden trips, so a hidden trip's id finds nothing.
  const chosen = tripId ? trips.filter((t) => t.id === tripId) : trips.filter((t) => t.start_date <= today);
  try {
    const out = await suggestPins(
      db,
      chosen,
      pinned.rows.map((r) => ({ lat: Number(r.lat), lng: Number(r.lng), trip_id: r.trip_id == null ? null : Number(r.trip_id) })),
      tripId ? { budget: { places: 4, towns: 4 }, max: PER_TRIP, oneEach: false } : {}
    );
    return Response.json(out);
  } catch (e) {
    console.error("Travel: atlas suggestions failed", e);
    return Response.json({ suggestions: [], pending: 0, error: "Couldn't work out suggestions right now" });
  }
}
