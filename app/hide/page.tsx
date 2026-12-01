export const dynamic = "force-dynamic";

import { listTrips } from "@/lib/queries";
import Header from "../Header";
import { requireTravelUser } from "../session";
import HideClient from "./HideClient";

// Not linked from anywhere: hide a trip with one secret word, unhide with another.
export default async function HidePage() {
  const user = await requireTravelUser();
  const trips = await listTrips();
  return (
    <>
      <Header user={user} />
      <HideClient trips={trips.map((t) => ({ id: t.id, name: t.name, start_date: t.start_date }))} />
    </>
  );
}
