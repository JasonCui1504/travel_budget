import { put } from "@vercel/blob";
import { getTravelDb } from "./db";

// A trip's documents: vouchers, tickets and confirmations, as PDFs or images.
// Like Atlas photos, the files sit in the private Vercel Blob store and are
// only served back through /api/documents/<id>, behind the sign-in.

export type TripDocument = {
  id: number;
  trip_id: number;
  /** The calendar event it belongs to; null = the trip as a whole. */
  event_id: number | null;
  name: string;
  content_type: string;
  size: number;
};

/** What can be uploaded. Nothing a browser would run (HTML, SVG), since files open on this site's own address. */
const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  avif: "image/avif",
};

/** The file's type, from what the browser says or else its extension; null when it isn't a PDF or image. */
export function documentType(file: File): string | null {
  if (Object.values(TYPES).includes(file.type)) return file.type;
  // Some phones' file pickers leave the type blank.
  if (file.type && file.type !== "application/octet-stream") return null;
  return TYPES[file.name.split(".").pop()?.toLowerCase() ?? ""] ?? null;
}

/** Uploads a document to the private Blob store; returns its pathname. */
export async function storeDocument(file: File, type: string): Promise<string> {
  const ext = Object.keys(TYPES).find((k) => TYPES[k] === type);
  const blob = await put(`documents/${crypto.randomUUID()}.${ext}`, file, { access: "private", contentType: type });
  return blob.pathname;
}

/** A trip's documents, oldest first (none when the trip is hidden). */
export async function listDocuments(tripId: number): Promise<TripDocument[]> {
  const db = await getTravelDb();
  const rs = await db.execute({
    sql: `SELECT d.* FROM trip_documents d JOIN trips t ON t.id = d.trip_id
          WHERE d.trip_id = ? AND t.hidden = 0 ORDER BY d.id`,
    args: [tripId],
  });
  return rs.rows.map((r) => ({
    id: Number(r.id),
    trip_id: Number(r.trip_id),
    event_id: r.event_id == null ? null : Number(r.event_id),
    name: String(r.name),
    content_type: String(r.content_type),
    size: Number(r.size),
  }));
}

/** One document's row, if it exists and its trip isn't hidden. */
export async function documentRow(id: number) {
  const db = await getTravelDb();
  const rs = await db.execute({
    sql: "SELECT d.* FROM trip_documents d JOIN trips t ON t.id = d.trip_id WHERE d.id = ? AND t.hidden = 0",
    args: [id],
  });
  return rs.rows[0] ?? null;
}

/** Whether an event is on the trip (a document only links to its own trip's events). */
export async function eventOnTrip(eventId: number, tripId: number): Promise<boolean> {
  const db = await getTravelDb();
  const rs = await db.execute({ sql: "SELECT 1 FROM trip_events WHERE id = ? AND trip_id = ?", args: [eventId, tripId] });
  return rs.rows.length > 0;
}
