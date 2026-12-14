import { NextRequest } from "next/server";
import { adminUnlocked, requireUser } from "@/lib/auth";
import { memoryRow, removePhotos } from "@/lib/atlas";
import { failure } from "@/lib/crud";
import { getTravelDb } from "@/lib/db";

type Ctx = { params: Promise<{ id: string }> };

async function target(request: NextRequest, ctx: Ctx) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  const id = Number((await ctx.params).id);
  const row = Number.isInteger(id) && id > 0 ? await memoryRow(id, adminUnlocked(request)) : null;
  return row ? { id, row } : Response.json({ error: "Memory not found" }, { status: 404 });
}

/** Edits a memory's caption, date or (for a link or photo URL) its link. */
export async function PUT(request: NextRequest, ctx: Ctx) {
  const t = await target(request, ctx);
  if (t instanceof Response) return t;
  const body = await request.json().catch(() => ({}));
  const sets: string[] = [];
  const args: string[] = [];
  if ("caption" in body) {
    sets.push("caption = ?");
    args.push(String(body.caption ?? "").trim().slice(0, 5000));
  }
  if ("taken" in body) {
    const taken = String(body.taken ?? "").trim();
    if (taken && !/^\d{4}-\d{2}-\d{2}$/.test(taken)) return Response.json({ error: "taken must be YYYY-MM-DD" }, { status: 400 });
    sets.push("taken = ?");
    args.push(taken);
  }
  if ("url" in body && !t.row.blob_path && t.row.kind !== "note") {
    const url = String(body.url ?? "").trim();
    if (!/^https?:\/\/\S+$/i.test(url)) return Response.json({ error: "Paste a link starting with http:// or https://" }, { status: 400 });
    sets.push("url = ?");
    args.push(url.slice(0, 2000));
  }
  if (!sets.length) return Response.json({ error: "Nothing to update" }, { status: 400 });
  try {
    const db = await getTravelDb();
    await db.execute({ sql: `UPDATE atlas_memories SET ${sets.join(", ")} WHERE id = ?`, args: [...args, t.id] });
    return Response.json({ ok: true });
  } catch (e) {
    return failure(`PUT atlas memory ${t.id}`, e);
  }
}

/** Removes a memory (and its uploaded photo). */
export async function DELETE(request: NextRequest, ctx: Ctx) {
  const t = await target(request, ctx);
  if (t instanceof Response) return t;
  try {
    const db = await getTravelDb();
    await db.execute({ sql: "DELETE FROM atlas_memories WHERE id = ?", args: [t.id] });
    await removePhotos([String(t.row.blob_path ?? "")]);
    return Response.json({ ok: true });
  } catch (e) {
    return failure(`DELETE atlas memory ${t.id}`, e);
  }
}
