import { del, put } from "@vercel/blob";
import { getTravelDb } from "./db";

// The Atlas page: places we've been, pinned on a world map, each optionally
// tied to a trip and holding memories (photos, links, notes).
//
// Photos aren't stored in the app or its database: they go to a private
// Vercel Blob store (BLOB_READ_WRITE_TOKEN or BLOB_STORE_ID, set when a Blob store is connected
// to the Vercel project) and are only served back through
// /api/atlas/photo/<id>, behind the sign-in. A photo can also just be an image
// URL hosted anywhere else.

export type AtlasMemory = {
  id: number;
  place_id: number;
  kind: "photo" | "link" | "note";
  /** For a photo: where to load it (our photo route for uploads). For a link: the link. */
  url: string;
  caption: string;
  /** YYYY-MM-DD or "", when the photo was taken / the thing happened. */
  taken: string;
};

export type AtlasPlace = {
  id: number;
  name: string;
  lat: number;
  lng: number;
  trip_id: number | null;
  trip_name: string | null;
  trip_start: string | null;
  trip_end: string | null;
  notes: string;
  /** Somewhere we'd like to go. Only counts while the place is on no trip: a trip decides planned or been. */
  wishlist: boolean;
  memories: AtlasMemory[];
};

export const MEMORY_KINDS = ["photo", "link", "note"] as const;

/** Whether photo uploads are set up (a Vercel Blob store is connected). */
export function uploadsEnabled(): boolean {
  // Connecting a store sets either a read-write token, or just the store's id (the SDK then signs in with Vercel's own OIDC token).
  return !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
}

/** Places on hidden trips (and their memories) are left out everywhere. */
const VISIBLE = "(p.trip_id IS NULL OR t.hidden = 0)";

/** Every place (minus those on hidden trips) with its memories. */
export async function listAtlas(): Promise<AtlasPlace[]> {
  const db = await getTravelDb();
  const [places, memories] = await Promise.all([
    db.execute(
      `SELECT p.*, t.name AS trip_name, t.start_date AS trip_start, t.end_date AS trip_end
       FROM atlas_places p LEFT JOIN trips t ON t.id = p.trip_id
       WHERE ${VISIBLE}
       ORDER BY COALESCE(t.start_date, p.created_at) DESC, p.id DESC`
    ),
    db.execute(
      `SELECT m.* FROM atlas_memories m JOIN atlas_places p ON p.id = m.place_id LEFT JOIN trips t ON t.id = p.trip_id
       WHERE ${VISIBLE}
       ORDER BY CASE WHEN m.taken = '' THEN 1 ELSE 0 END, m.taken, m.id`
    ),
  ]);
  const byPlace = new Map<number, AtlasMemory[]>();
  for (const r of memories.rows) {
    const m = rowToMemory(r);
    byPlace.set(m.place_id, [...(byPlace.get(m.place_id) ?? []), m]);
  }
  return places.rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    lat: Number(r.lat),
    lng: Number(r.lng),
    trip_id: r.trip_id == null ? null : Number(r.trip_id),
    trip_name: r.trip_name == null ? null : String(r.trip_name),
    trip_start: r.trip_start == null ? null : String(r.trip_start),
    trip_end: r.trip_end == null ? null : String(r.trip_end),
    notes: String(r.notes ?? ""),
    wishlist: Number(r.wishlist) === 1,
    memories: byPlace.get(Number(r.id)) ?? [],
  }));
}

function rowToMemory(r: Record<string, unknown>): AtlasMemory {
  const id = Number(r.id);
  return {
    id,
    place_id: Number(r.place_id),
    kind: String(r.kind) as AtlasMemory["kind"],
    url: r.blob_path ? `/api/atlas/photo/${id}` : String(r.url ?? ""),
    caption: String(r.caption ?? ""),
    taken: String(r.taken ?? ""),
  };
}

/** Whether a place exists and may be seen (false when its trip is hidden). */
export async function placeVisible(id: number): Promise<boolean> {
  const db = await getTravelDb();
  const rs = await db.execute({
    sql: `SELECT 1 FROM atlas_places p LEFT JOIN trips t ON t.id = p.trip_id WHERE p.id = ? AND ${VISIBLE}`,
    args: [id],
  });
  return rs.rows.length > 0;
}

/** A memory's place, if the memory exists and may be seen. */
export async function memoryRow(id: number) {
  const db = await getTravelDb();
  const rs = await db.execute({
    sql: `SELECT m.* FROM atlas_memories m JOIN atlas_places p ON p.id = m.place_id LEFT JOIN trips t ON t.id = p.trip_id
          WHERE m.id = ? AND ${VISIBLE}`,
    args: [id],
  });
  return rs.rows[0] ?? null;
}

const IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/avif": "avif",
};

/** Uploads a photo to the private Blob store; returns its pathname. */
export async function storePhoto(file: File): Promise<string> {
  const ext = IMAGE_TYPES[file.type];
  if (!ext) throw new Error("Only JPEG, PNG, WebP, GIF, HEIC or AVIF images can be uploaded");
  const blob = await put(`atlas/${crypto.randomUUID()}.${ext}`, file, {
    access: "private",
    contentType: file.type,
  });
  return blob.pathname;
}

/** Removes uploaded files (Atlas photos, trip documents) from the Blob store (best effort: a leftover file is harmless). */
export async function removeUploads(paths: string[]): Promise<void> {
  const list = paths.filter(Boolean);
  if (!list.length || !uploadsEnabled()) return;
  try {
    await del(list);
  } catch (e) {
    console.error("Travel: removing uploaded files failed", e);
  }
}
