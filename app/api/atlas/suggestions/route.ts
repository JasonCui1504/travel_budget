import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { suggestPins } from "@/lib/atlas-suggestions";
import { getTravelDb } from "@/lib/db";
import { listTrips } from "@/lib/queries";

/**
 * Suggested Atlas pins: towns past (visible) trips went to that aren't pinned
 * yet. `pending` > 0 means some places still need looking up: ask again.
 */
export async function GET(request: NextRequest) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  const today = new Date().toISOString().slice(0, 10);
  const db = await getTravelDb();
  const [trips, pinned] = await Promise.all([
    listTrips(),
    db.execute("SELECT lat, lng, trip_id FROM atlas_places"),
  ]);
  try {
    return Response.json(
      await suggestPins(
        db,
        trips.filter((t) => t.start_date <= today),
        pinned.rows.map((r) => ({ lat: Number(r.lat), lng: Number(r.lng), trip_id: r.trip_id == null ? null : Number(r.trip_id) }))
      )
    );
  } catch (e) {
    console.error("Travel: atlas suggestions failed", e);
    return Response.json({ suggestions: [], pending: 0, error: "Couldn't work out suggestions right now" });
  }
}
