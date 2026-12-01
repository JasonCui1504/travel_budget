import { NextRequest } from "next/server";
import { adminUnlocked, requireUser } from "@/lib/auth";
import { getTravelDb } from "@/lib/db";
import { tripVisible } from "@/lib/queries";
import { buildMap } from "@/lib/geo";

/** One trip's stops and legs; `pending` > 0 means ask again for the rest. */
export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id <= 0) return Response.json({ error: "Invalid id" }, { status: 400 });
  if (!(await tripVisible(id, adminUnlocked(request)))) return Response.json({ error: "Not found" }, { status: 404 });
  const db = await getTravelDb();
  return Response.json(await buildMap(db, [id], { places: 4, routes: 8 }));
}
