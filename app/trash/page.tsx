export const dynamic = "force-dynamic";

import { listBin } from "@/lib/trash";
import Header from "../Header";
import { requireTravelUser } from "../session";
import BinClient from "./BinClient";

// The bin: everything deleted, until it's restored or deleted from here.
export default async function BinPage() {
  const user = await requireTravelUser();
  const items = await listBin();
  return (
    <>
      <Header user={user} />
      <BinClient items={items} />
    </>
  );
}
