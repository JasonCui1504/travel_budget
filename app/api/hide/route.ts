import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { getTravelDb } from "@/lib/db";
import { HIDE_WORD, sameWord, UNHIDE_WORD } from "@/lib/secret-words";

/**
 * POST { word, trip_id }: with the hide word, hides that trip (and with it its
 * expenses, estimates, to-dos, calendar, map and feeds). With the unhide word,
 * brings every hidden trip back (trip_id isn't needed).
 */
export async function POST(request: NextRequest) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  const b = await request.json().catch(() => ({}));
  const db = await getTravelDb();
  if (sameWord(b.word, UNHIDE_WORD)) {
    const rs = await db.execute("UPDATE trips SET hidden = 0 WHERE hidden = 1");
    return Response.json({ ok: true, unhidden: rs.rowsAffected });
  }
  if (sameWord(b.word, HIDE_WORD)) {
    const tripId = Number(b.trip_id);
    if (!Number.isInteger(tripId) || tripId <= 0) return Response.json({ error: "Pick a trip" }, { status: 400 });
    const rs = await db.execute({ sql: "UPDATE trips SET hidden = 1 WHERE id = ?", args: [tripId] });
    if (!rs.rowsAffected) return Response.json({ error: "Not found" }, { status: 404 });
    return Response.json({ ok: true, hidden: 1 });
  }
  return Response.json({ error: "That's not the word" }, { status: 403 });
}
