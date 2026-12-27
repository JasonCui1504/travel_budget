import { NextRequest } from "next/server";
import { removeUploads, uploadsEnabled } from "@/lib/atlas";
import { requireUser } from "@/lib/auth";
import { failure } from "@/lib/crud";
import { getTravelDb } from "@/lib/db";
import { documentType, eventOnTrip, storeDocument } from "@/lib/documents";
import { tripVisible } from "@/lib/queries";

const bad = (error: string) => Response.json({ error }, { status: 400 });

/** Uploads a document to a trip: multipart form data with `file`, `trip_id` and optionally the `event_id` it's for. */
export async function POST(request: NextRequest) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File) || !file.size) return bad("Pick a file to upload");

  const tripId = Number(form.get("trip_id"));
  if (!Number.isInteger(tripId) || tripId <= 0 || !(await tripVisible(tripId))) return bad("That trip doesn't exist");
  const eventId = form.get("event_id") ? Number(form.get("event_id")) : null;
  if (eventId != null && (!Number.isInteger(eventId) || !(await eventOnTrip(eventId, tripId)))) {
    return bad("That event isn't on this trip");
  }
  const type = documentType(file);
  if (!type) return bad("Only PDFs and images can be uploaded");
  // Vercel refuses request bodies over 4.5 MB.
  if (file.size > 4_000_000) return bad("That file is too large (4 MB max)");
  if (!uploadsEnabled()) return bad("Uploads aren't set up yet: connect a Vercel Blob store to the project");

  let blobPath = "";
  try {
    blobPath = await storeDocument(file, type);
    const db = await getTravelDb();
    const rs = await db.execute({
      sql: "INSERT INTO trip_documents (trip_id, event_id, name, content_type, size, blob_path) VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
      args: [tripId, eventId, file.name.trim().slice(0, 200) || "Document", type, file.size, blobPath],
    });
    return Response.json({ id: Number(rs.rows[0].id) }, { status: 201 });
  } catch (e) {
    await removeUploads([blobPath]);
    return failure("POST document", e);
  }
}
