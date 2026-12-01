export const dynamic = "force-dynamic";

import { listTrips } from "@/lib/queries";
import Header from "../Header";
import { requireTravelSession } from "../session";
import AdminClient from "./AdminClient";

// Not linked from anywhere: hide or show trips, behind the admin passphrase.
export default async function AdminPage() {
  const { user, admin, permanent } = await requireTravelSession();
  const trips = admin ? await listTrips(true) : [];
  return (
    <>
      <Header user={user} admin={admin} />
      <AdminClient
        unlocked={admin}
        permanent={permanent}
        trips={trips.map((t) => ({ id: t.id, name: t.name, start_date: t.start_date, end_date: t.end_date, spent: t.spent, hidden: t.hidden }))}
      />
    </>
  );
}
