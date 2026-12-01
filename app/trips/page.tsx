export const dynamic = "force-dynamic";

import { getPlanning, listTrips } from "@/lib/queries";
import Header from "../Header";
import { requireTravelSession } from "../session";
import TripsClient from "./TripsClient";

export default async function TripsPage() {
  const { user, admin } = await requireTravelSession();
  const today = new Date().toISOString().slice(0, 10);
  const [trips, planning] = await Promise.all([listTrips(admin), getPlanning(today, admin)]);
  return (
    <>
      <Header user={user} admin={admin} />
      <TripsClient trips={trips} today={today} planning={planning} />
    </>
  );
}
