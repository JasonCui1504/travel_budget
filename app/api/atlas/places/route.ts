import { NextRequest } from "next/server";
import { adminUnlocked, requireUser } from "@/lib/auth";
import { failure } from "@/lib/crud";
import { getTravelDb } from "@/lib/db";
import { tripVisible } from "@/lib/queries";
import { placeFields } from "./fields";

/** Pins a new place on the Atlas map: { name, lat, lng, trip_id?, notes? }. */
export async function POST(request: NextRequest) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  const f = placeFields(await request.json().catch(() => ({})), false);
  if (typeof f === "string") return Response.json({ error: f }, { status: 400 });
  if (f.trip_id != null && !(await tripVisible(Number(f.trip_id), adminUnlocked(request)))) {
    return Response.json({ error: "That trip doesn't exist" }, { status: 400 });
  }
  try {
    const db = await getTravelDb();
    const rs = await db.execute({
      sql: "INSERT INTO atlas_places (name, lat, lng, trip_id, notes) VALUES (?, ?, ?, ?, ?) RETURNING id",
      args: [f.name, f.lat, f.lng, f.trip_id, f.notes],
    });
    return Response.json({ id: Number(rs.rows[0].id) }, { status: 201 });
  } catch (e) {
    return failure("POST atlas place", e);
  }
}
