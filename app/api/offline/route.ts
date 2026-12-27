import { createHash } from "crypto";
import { NextRequest } from "next/server";
import { FILES_DAYS_BEFORE } from "@/app/offline";
import { requireUser } from "@/lib/auth";
import { listDocuments } from "@/lib/documents";
import { listTrips } from "@/lib/queries";

export const dynamic = "force-dynamic";

/**
 * What's worth keeping for offline (app/OfflineCopy.tsx): the budget, the trip
 * list and the next few trips, plus the documents of trips about to start or
 * under way (files take far more space than pages). `version` changes when that
 * set does, or a document is renamed or linked elsewhere, so the copy is saved
 * again without waiting for the next day.
 */
export async function GET(request: NextRequest) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  // A day's slack, so a trip's last day still counts west of UTC.
  const since = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const trips = (await listTrips())
    .filter((t) => t.end_date >= since)
    .sort((a, b) => a.start_date.localeCompare(b.start_date))
    .slice(0, 6);
  const soon = new Date(Date.now() + FILES_DAYS_BEFORE * 86_400_000).toISOString().slice(0, 10);
  const documents = (await Promise.all(trips.filter((t) => t.start_date <= soon).map((t) => listDocuments(t.id)))).flat();
  const version = createHash("sha256")
    .update(JSON.stringify(documents.map((d) => [d.id, d.trip_id, d.event_id, d.name])))
    .digest("hex")
    .slice(0, 16);
  return Response.json(
    {
      pages: ["/", "/trips", ...trips.map((t) => `/trips/${t.id}`)],
      documents: documents.map((d) => `/api/documents/${d.id}`),
      version,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
