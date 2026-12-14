export const dynamic = "force-dynamic";

import { listAtlas, uploadsEnabled } from "@/lib/atlas";
import { listTrips } from "@/lib/queries";
import Header from "../Header";
import { requireTravelSession } from "../session";
import AtlasClient from "./AtlasClient";

/** ?place=<id> opens on a place; ?trip=<id> opens on that trip's first place, or starts pinning it. */
export default async function AtlasPage({ searchParams }: { searchParams: Promise<{ place?: string; trip?: string }> }) {
  const { user, admin } = await requireTravelSession();
  const [places, allTrips, query] = await Promise.all([listAtlas(admin), listTrips(admin), searchParams]);
  const trips = allTrips.map((t) => ({ id: t.id, name: t.name, start_date: t.start_date, end_date: t.end_date }));
  const tripId = Number(query.trip) || null;
  const tripPlace = tripId ? places.find((p) => p.trip_id === tripId) : undefined;
  return (
    <>
      <Header user={user} admin={admin} />
      <AtlasClient
        places={places}
        trips={trips}
        today={new Date().toISOString().slice(0, 10)}
        uploads={uploadsEnabled()}
        initialPlace={Number(query.place) || tripPlace?.id || null}
        initialTrip={tripId && !tripPlace ? (trips.find((t) => t.id === tripId) ?? null) : null}
      />
    </>
  );
}
