import { NextRequest } from "next/server";
import { adminUnlocked, requireUser } from "@/lib/auth";
import { placeVisible, removePhotos } from "@/lib/atlas";
import { failure } from "@/lib/crud";
import { getTravelDb } from "@/lib/db";
import { tripVisible } from "@/lib/queries";
import { placeFields } from "../fields";

type Ctx = { params: Promise<{ id: string }> };

async function target(request: NextRequest, ctx: Ctx): Promise<number | Response> {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0 || !(await placeVisible(id, adminUnlocked(request)))) {
    return Response.json({ error: "Place not found" }, { status: 404 });
  }
  return id;
}

/** Renames, moves or re-links a place. */
export async function PUT(request: NextRequest, ctx: Ctx) {
  const id = await target(request, ctx);
  if (id instanceof Response) return id;
  const f = placeFields(await request.json().catch(() => ({})), true);
  if (typeof f === "string") return Response.json({ error: f }, { status: 400 });
  const cols = Object.keys(f);
  if (!cols.length) return Response.json({ error: "Nothing to update" }, { status: 400 });
  if (f.trip_id != null && !(await tripVisible(Number(f.trip_id), adminUnlocked(request)))) {
    return Response.json({ error: "That trip doesn't exist" }, { status: 400 });
  }
  try {
    const db = await getTravelDb();
    await db.execute({
      sql: `UPDATE atlas_places SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`,
      args: [...Object.values(f), id],
    });
    return Response.json({ ok: true });
  } catch (e) {
    return failure(`PUT atlas place ${id}`, e);
  }
}

/** Removes a place, its memories and their uploaded photos. */
export async function DELETE(request: NextRequest, ctx: Ctx) {
  const id = await target(request, ctx);
  if (id instanceof Response) return id;
  try {
    const db = await getTravelDb();
    const photos = await db.execute({ sql: "SELECT blob_path FROM atlas_memories WHERE place_id = ? AND blob_path != ''", args: [id] });
    await db.batch(
      [
        { sql: "DELETE FROM atlas_memories WHERE place_id = ?", args: [id] },
        { sql: "DELETE FROM atlas_places WHERE id = ?", args: [id] },
      ],
      "write"
    );
    await removePhotos(photos.rows.map((r) => String(r.blob_path)));
    return Response.json({ ok: true });
  } catch (e) {
    return failure(`DELETE atlas place ${id}`, e);
  }
}
