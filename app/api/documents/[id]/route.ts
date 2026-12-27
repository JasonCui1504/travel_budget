import { get } from "@vercel/blob";
import { NextRequest } from "next/server";
import { uploadsEnabled } from "@/lib/atlas";
import { requireUser } from "@/lib/auth";
import { failure } from "@/lib/crud";
import { getTravelDb } from "@/lib/db";
import { documentRow, eventOnTrip } from "@/lib/documents";
import { deleteToBin } from "@/lib/trash";

type Ctx = { params: Promise<{ id: string }> };

async function target(request: NextRequest, ctx: Ctx) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  const id = Number((await ctx.params).id);
  const row = Number.isInteger(id) && id > 0 ? await documentRow(id) : null;
  return row ? { id, row, user: auth.user } : Response.json({ error: "Document not found" }, { status: 404 });
}

/** The file itself, streamed from the private Blob store to signed-in users only. */
export async function GET(request: NextRequest, ctx: Ctx) {
  const t = await target(request, ctx);
  if (t instanceof Response) return t;
  if (!uploadsEnabled()) return new Response("Not found", { status: 404 });
  const blob = await get(String(t.row.blob_path), {
    access: "private",
    ifNoneMatch: request.headers.get("if-none-match") ?? undefined,
  });
  if (!blob) return new Response("Not found", { status: 404 });
  // Rechecked every time, so a deleted or hidden trip's documents stop opening.
  const headers = { "Cache-Control": "private, no-cache", ETag: blob.blob.etag };
  if (blob.statusCode === 304) return new Response(null, { status: 304, headers });
  return new Response(blob.stream, {
    headers: {
      ...headers,
      "Content-Type": String(t.row.content_type),
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(String(t.row.name)).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
    },
  });
}

/** Renames a document, or links it to another event ({ event_id: null } = just the trip). */
export async function PUT(request: NextRequest, ctx: Ctx) {
  const t = await target(request, ctx);
  if (t instanceof Response) return t;
  const body = await request.json().catch(() => ({}));
  const sets: string[] = [];
  const args: (string | number | null)[] = [];
  if ("name" in body) {
    const name = String(body.name ?? "").trim().slice(0, 200);
    if (!name) return Response.json({ error: "Give the document a name" }, { status: 400 });
    sets.push("name = ?");
    args.push(name);
  }
  if ("event_id" in body) {
    const eventId = body.event_id == null ? null : Number(body.event_id);
    if (eventId != null && (!Number.isInteger(eventId) || !(await eventOnTrip(eventId, Number(t.row.trip_id))))) {
      return Response.json({ error: "That event isn't on this trip" }, { status: 400 });
    }
    sets.push("event_id = ?");
    args.push(eventId);
  }
  if (!sets.length) return Response.json({ error: "Nothing to update" }, { status: 400 });
  try {
    const db = await getTravelDb();
    await db.execute({ sql: `UPDATE trip_documents SET ${sets.join(", ")} WHERE id = ?`, args: [...args, t.id] });
    return Response.json({ ok: true });
  } catch (e) {
    return failure(`PUT document ${t.id}`, e);
  }
}

/** Moves a document to the bin (its file is kept until it's deleted from the bin). */
export async function DELETE(request: NextRequest, ctx: Ctx) {
  const t = await target(request, ctx);
  if (t instanceof Response) return t;
  try {
    await deleteToBin("trip_documents", t.id, t.user);
    return Response.json({ ok: true });
  } catch (e) {
    return failure(`DELETE document ${t.id}`, e);
  }
}
