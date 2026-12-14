import { NextRequest } from "next/server";
import { adminUnlocked, requireUser } from "@/lib/auth";
import { MEMORY_KINDS, placeVisible, removePhotos, storePhoto, uploadsEnabled } from "@/lib/atlas";
import { failure } from "@/lib/crud";
import { getTravelDb } from "@/lib/db";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const bad = (error: string) => Response.json({ error }, { status: 400 });

/**
 * Adds a memory to a place. JSON { place_id, kind, url?, caption?, taken? } for
 * a link, a note or a photo by URL; multipart form data with a `file` (plus
 * the same fields) to upload a photo.
 */
export async function POST(request: NextRequest) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  const multipart = (request.headers.get("content-type") ?? "").startsWith("multipart/form-data");
  let body: Record<string, unknown>;
  let file: File | null = null;
  if (multipart) {
    const form = await request.formData();
    const f = form.get("file");
    file = f instanceof File ? f : null;
    body = Object.fromEntries([...form.entries()].filter(([k]) => k !== "file"));
    body.kind = "photo";
  } else {
    body = await request.json().catch(() => ({}));
  }

  const placeId = Number(body.place_id);
  if (!Number.isInteger(placeId) || placeId <= 0 || !(await placeVisible(placeId, adminUnlocked(request)))) {
    return bad("That place doesn't exist");
  }
  const kind = String(body.kind ?? "");
  if (!(MEMORY_KINDS as readonly string[]).includes(kind)) return bad("kind must be photo, link or note");
  const caption = String(body.caption ?? "").trim().slice(0, 5000);
  const taken = String(body.taken ?? "").trim();
  if (taken && !DATE.test(taken)) return bad("taken must be YYYY-MM-DD");
  let url = String(body.url ?? "").trim();

  if (file) {
    if (!uploadsEnabled()) return bad("Photo uploads aren't set up yet: connect a Vercel Blob store to the project");
    if (file.size > 4_000_000) return bad("That photo is too large (4 MB max after resizing)");
  } else if (kind === "note") {
    if (!caption) return bad("Write something for the note");
    url = "";
  } else {
    if (!/^https?:\/\/\S+$/i.test(url)) return bad("Paste a link starting with http:// or https://");
  }

  let blobPath = "";
  try {
    if (file) blobPath = await storePhoto(file);
    const db = await getTravelDb();
    const rs = await db.execute({
      sql: "INSERT INTO atlas_memories (place_id, kind, url, blob_path, caption, taken) VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
      args: [placeId, kind, url.slice(0, 2000), blobPath, caption, taken],
    });
    return Response.json({ id: Number(rs.rows[0].id) }, { status: 201 });
  } catch (e) {
    await removePhotos([blobPath]);
    if (e instanceof Error && /Only JPEG/.test(e.message)) return bad(e.message);
    return failure("POST atlas memory", e);
  }
}
