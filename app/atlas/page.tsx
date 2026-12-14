export const dynamic = "force-dynamic";

import { listAtlas, uploadsEnabled } from "@/lib/atlas";
import { listTrips } from "@/lib/queries";
import Header from "../Header";
import { requireTravelSession } from "../session";
import AtlasClient from "./AtlasClient";

export default async function AtlasPage() {
  const { user, admin } = await requireTravelSession();
  const [places, trips] = await Promise.all([listAtlas(admin), listTrips(admin)]);
  return (
    <>
      <Header user={user} admin={admin} />
      <AtlasClient
        places={places}
        trips={trips.map((t) => ({ id: t.id, name: t.name, start_date: t.start_date, end_date: t.end_date }))}
        today={new Date().toISOString().slice(0, 10)}
        uploads={uploadsEnabled()}
      />
    </>
  );
}
