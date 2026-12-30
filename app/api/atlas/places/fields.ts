/** Checks a place's fields; returns the values to write or an error message. Partial = only fields present. */
export function placeFields(body: Record<string, unknown>, partial: boolean): Record<string, string | number | null> | string {
  const out: Record<string, string | number | null> = {};
  if (!partial || "name" in body) {
    const name = String(body.name ?? "").trim().slice(0, 200);
    if (!name) return "Give the place a name";
    out.name = name;
  }
  for (const [k, lim] of [["lat", 90], ["lng", 180]] as const) {
    if (!partial || k in body) {
      const v = Number(body[k]);
      if (body[k] === null || body[k] === "" || !Number.isFinite(v) || Math.abs(v) > lim) return `${k} must be a number within ±${lim}`;
      out[k] = +v.toFixed(5);
    }
  }
  if (!partial || "trip_id" in body) {
    const t = body.trip_id;
    if (t == null || t === "") out.trip_id = null;
    else if (Number.isInteger(Number(t)) && Number(t) > 0) out.trip_id = Number(t);
    else return "trip_id must be a trip's id";
  }
  if (!partial || "notes" in body) out.notes = String(body.notes ?? "").trim().slice(0, 5000);
  if (!partial || "wishlist" in body) out.wishlist = body.wishlist ? 1 : 0;
  return out;
}
