import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { failure } from "@/lib/crud";
import { getTravelDb } from "@/lib/db";
import { tripVisible } from "@/lib/queries";

type Ctx = { params: Promise<{ id: string }> };
type Move = { id: number; start_hour: number; end_hour: number };

/**
 * Moves several of a trip's events at once (the phone's "running late / early" buttons, and
 * their undo): body { moves: [{ id, start_hour, end_hour }] }. Only this trip's events, never
 * ones with flights (their tickets set the times), and only within their own day.
 */
export async function POST(request: NextRequest, ctx: Ctx) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  const tripId = Number((await ctx.params).id);
  if (!Number.isInteger(tripId) || tripId <= 0 || !(await tripVisible(tripId))) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  const body = await request.json().catch(() => null);
  const moves: Move[] = Array.isArray(body?.moves) ? body.moves : [];
  if (moves.length === 0 || moves.length > 200) return Response.json({ error: "Nothing to move" }, { status: 400 });
  for (const m of moves) {
    const ok =
      Number.isInteger(m?.id) &&
      Number.isFinite(m.start_hour) &&
      Number.isFinite(m.end_hour) &&
      m.start_hour >= 0 &&
      m.end_hour <= 24 &&
      m.end_hour > m.start_hour;
    if (!ok) return Response.json({ error: "Each move needs an id and a start before its end, within the day" }, { status: 400 });
  }
  try {
    const db = await getTravelDb();
    const ids = moves.map((m) => m.id);
    const rs = await db.execute({
      sql: `SELECT e.id FROM trip_events e WHERE e.trip_id = ? AND e.id IN (${ids.map(() => "?").join(",")})
            AND NOT EXISTS (SELECT 1 FROM trip_flights f WHERE f.event_id = e.id)`,
      args: [tripId, ...ids],
    });
    const allowed = new Set(rs.rows.map((r) => Number(r.id)));
    if (moves.some((m) => !allowed.has(m.id))) return Response.json({ error: "Some of those events can't be moved" }, { status: 400 });
    await db.batch(
      moves.map((m) => ({ sql: "UPDATE trip_events SET start_hour = ?, end_hour = ? WHERE id = ?", args: [m.start_hour, m.end_hour, m.id] })),
      "write"
    );
    return Response.json({ ok: true, moved: moves.length });
  } catch (e) {
    return failure(`POST trips/${tripId}/reschedule`, e);
  }
}
