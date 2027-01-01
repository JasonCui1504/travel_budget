import type { Client, InStatement } from "@libsql/client";
import { removeUploads } from "./atlas";
import { getTravelDb } from "./db";

/**
 * The bin: nothing deleted in the app is gone for good. Deleting a row copies
 * it (and, for a trip or calendar event, everything that would go with it) into
 * the `trash` table as JSON, in the same transaction as the delete. It stays
 * there until it's restored or deleted from the bin (/trash) — nothing ever
 * empties the bin on its own.
 */

type Row = Record<string, unknown>;

/** What a bin entry holds: the rows to put back, parents before children. */
type Snapshot = {
  rows: { table: string; rows: Row[] }[];
  /** Rows that pointed at it and lost the link (`col`, trip_id unless given, set to NULL) rather than being deleted. */
  relink?: { table: string; ids: number[]; col?: "event_id" }[];
};

/** Tables that can be deleted from the app, and how each is described in the bin. */
const KINDS: Record<string, { noun: string; label: (r: Row) => string; tripCol?: string }> = {
  trips: { noun: "Trip", label: (r) => `${r.name} (${r.start_date} – ${r.end_date})`, tripCol: "id" },
  trip_events: { noun: "Calendar event", label: (r) => `${r.title} (${r.date})`, tripCol: "trip_id" },
  expenses: {
    noun: "Expense",
    // A negative amount is a credit (refund, voucher, discount).
    label: (r) =>
      `${String(r.notes || r.category)} — ${Number(r.amount) < 0 ? "credit " : ""}$${Math.abs(Number(r.amount)).toLocaleString("en-US", { minimumFractionDigits: 2 })} (${r.month})`,
    tripCol: "trip_id",
  },
  trip_estimated_expenses: {
    noun: "Estimated cost",
    label: (r) => `${r.item} — $${Number(r.amount).toLocaleString("en-US", { minimumFractionDigits: 2 })}`,
    tripCol: "trip_id",
  },
  trip_idea_items: { noun: "Idea", label: (r) => String(r.text), tripCol: "trip_id" },
  travel_todos: { noun: "To-do", label: (r) => String(r.text), tripCol: "trip_id" },
  contribution_changes: {
    noun: "Contribution change",
    label: (r) => `$${Number(r.amount).toLocaleString("en-US")} a month from ${r.month}`,
  },
  estimates: { noun: "Monthly estimate", label: (r) => String(r.category) },
  trip_documents: { noun: "Document", label: (r) => String(r.name), tripCol: "trip_id" },
  atlas_places: { noun: "Atlas place", label: (r) => String(r.name), tripCol: "trip_id" },
  atlas_memories: {
    noun: "Atlas memory",
    label: (r) => `${r.kind === "photo" ? "Photo" : r.kind === "link" ? "Link" : "Note"}${r.caption ? `: ${r.caption}` : ""}`,
  },
};

/** Rows deleted along with a trip (ON DELETE CASCADE), parents before children. */
const TRIP_CASCADE = ["trip_events", "trip_days", "trip_bookings", "trip_ideas", "trip_idea_items", "trip_estimated_expenses", "trip_documents"];
/** Rows that keep existing when their trip is deleted, but lose the link (ON DELETE SET NULL). */
const TRIP_SET_NULL = ["expenses", "travel_todos", "atlas_places"];

async function select(db: Client, sql: string, args: (string | number)[]): Promise<Row[]> {
  const rs = await db.execute({ sql, args });
  return rs.rows.map((r) => Object.fromEntries(rs.columns.map((c, i) => [c, r[i]])));
}

async function snapshot(db: Client, table: string, row: Row): Promise<Snapshot> {
  const id = Number(row.id);
  const snap: Snapshot = { rows: [{ table, rows: [row] }] };
  if (table === "trips") {
    for (const child of TRIP_CASCADE) {
      snap.rows.push({ table: child, rows: await select(db, `SELECT * FROM ${child} WHERE trip_id = ?`, [id]) });
    }
    snap.rows.push({
      table: "trip_flights",
      rows: await select(db, "SELECT * FROM trip_flights WHERE event_id IN (SELECT id FROM trip_events WHERE trip_id = ?)", [id]),
    });
    snap.relink = [];
    for (const t of TRIP_SET_NULL) {
      const ids = (await select(db, `SELECT id FROM ${t} WHERE trip_id = ?`, [id])).map((r) => Number(r.id));
      snap.relink.push({ table: t, ids });
    }
  } else if (table === "trip_events") {
    snap.rows.push({ table: "trip_flights", rows: await select(db, "SELECT * FROM trip_flights WHERE event_id = ?", [id]) });
    // Its documents stay on the trip, unlinked.
    const docs = await select(db, "SELECT id FROM trip_documents WHERE event_id = ?", [id]);
    snap.relink = [{ table: "trip_documents", ids: docs.map((r) => Number(r.id)), col: "event_id" }];
  } else if (table === "atlas_places") {
    snap.rows.push({ table: "atlas_memories", rows: await select(db, "SELECT * FROM atlas_memories WHERE place_id = ?", [id]) });
  }
  return snap;
}

/**
 * Moves one row (with everything that goes with it) to the bin and deletes it,
 * in one transaction. Tables the bin doesn't know are deleted outright.
 */
export async function deleteToBin(table: string, id: number, user: string): Promise<void> {
  const db = await getTravelDb();
  const kind = KINDS[table];
  if (!kind) {
    await db.execute({ sql: `DELETE FROM ${table} WHERE id = ?`, args: [id] });
    return;
  }
  const [row] = await select(db, `SELECT * FROM ${table} WHERE id = ?`, [id]);
  if (!row) return;
  let tripId = kind.tripCol && row[kind.tripCol] != null ? Number(row[kind.tripCol]) : null;
  // An Atlas memory belongs to its place's trip (so the bin hides it with a hidden trip).
  if (table === "atlas_memories") {
    const [place] = await select(db, "SELECT trip_id FROM atlas_places WHERE id = ?", [Number(row.place_id)]);
    tripId = place?.trip_id != null ? Number(place.trip_id) : null;
  }
  let tripName = "";
  if (table === "trips") tripName = String(row.name);
  else if (tripId != null) tripName = String((await select(db, "SELECT name FROM trips WHERE id = ?", [tripId]))[0]?.name ?? "");
  const snap = await snapshot(db, table, row);
  await db.batch(
    [
      {
        sql: "INSERT INTO trash (kind, item_id, label, trip_id, trip_name, data, deleted_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
        args: [table, id, kind.label(row), tripId, tripName, JSON.stringify(snap), user],
      },
      { sql: `DELETE FROM ${table} WHERE id = ?`, args: [id] },
    ],
    "write"
  );
}

export type BinItem = {
  id: number;
  kind: string;
  noun: string;
  label: string;
  trip_id: number | null;
  trip_name: string;
  /** For a trip: how many calendar events, days and other items come back with it. */
  contents: string;
  deleted_by: string;
  deleted_at: string;
};

/** Hidden trips' entries (and the trips' own bits) stay out of the bin's list, like everywhere else. */
const NOT_HIDDEN = "(trip_id IS NULL OR trip_id NOT IN (SELECT id FROM trips WHERE hidden = 1))";

export async function listBin(): Promise<BinItem[]> {
  const db = await getTravelDb();
  const rows = await select(db, `SELECT * FROM trash WHERE ${NOT_HIDDEN} ORDER BY deleted_at DESC, id DESC`, []);
  return rows.map((r) => {
    let contents = "";
    if (r.kind === "trips") {
      const snap = JSON.parse(String(r.data)) as Snapshot;
      const count = (t: string) => snap.rows.find((x) => x.table === t)?.rows.length ?? 0;
      const linked = (snap.relink ?? []).reduce((n, x) => n + x.ids.length, 0);
      contents = [
        [count("trip_events"), "calendar event"],
        [count("trip_days"), "day of stays/notes"],
        [count("trip_idea_items"), "idea"],
        [count("trip_estimated_expenses"), "estimated cost"],
        [count("trip_documents"), "document"],
        [linked, "linked expense/to-do"],
      ]
        .filter(([n]) => Number(n) > 0)
        .map(([n, w]) => `${n} ${w}${Number(n) === 1 ? "" : "s"}`)
        .join(", ");
    }
    return {
      id: Number(r.id),
      kind: String(r.kind),
      noun: KINDS[String(r.kind)]?.noun ?? String(r.kind),
      label: String(r.label),
      trip_id: r.trip_id == null ? null : Number(r.trip_id),
      trip_name: String(r.trip_name ?? ""),
      contents,
      deleted_by: String(r.deleted_by ?? ""),
      deleted_at: String(r.deleted_at),
    };
  });
}

async function binEntry(db: Client, id: number): Promise<Row | null> {
  const [row] = await select(db, `SELECT * FROM trash WHERE id = ? AND ${NOT_HIDDEN}`, [id]);
  return row ?? null;
}

/** Puts a bin entry back exactly as it was (same ids, so links and calendar subscriptions keep working). */
export async function restoreFromBin(id: number): Promise<{ ok: true } | { error: string }> {
  const db = await getTravelDb();
  const entry = await binEntry(db, id);
  if (!entry) return { error: "Not in the bin" };
  const snap = JSON.parse(String(entry.data)) as Snapshot;
  const [main] = snap.rows[0].rows;
  const table = snap.rows[0].table;

  // Something it belonged to is gone (e.g. an event whose trip was deleted too): say what to restore first.
  if (main.trip_id != null && table !== "trips") {
    const trip = await select(db, "SELECT id FROM trips WHERE id = ?", [Number(main.trip_id)]);
    if (!trip.length) {
      if (table === "expenses" || table === "travel_todos" || table === "atlas_places") main.trip_id = null; // these can live without a trip
      else return { error: `Its trip "${entry.trip_name || main.trip_id}" was deleted too — restore the trip first` };
    }
  }
  if (main.person_id != null) {
    const person = await select(db, "SELECT id FROM people WHERE id = ?", [Number(main.person_id)]);
    if (!person.length) return { error: "The person it belonged to no longer exists" };
  }
  if (table === "contribution_changes") {
    const taken = await select(db, "SELECT id FROM contribution_changes WHERE person_id = ? AND month = ?", [Number(main.person_id), String(main.month)]);
    if (taken.length) return { error: `There's already another change from ${main.month} — remove that one first` };
  }
  // A document outlives its event: if that's gone, it comes back on the trip alone.
  if (table === "trip_documents" && main.event_id != null) {
    const event = await select(db, "SELECT id FROM trip_events WHERE id = ?", [Number(main.event_id)]);
    if (!event.length) main.event_id = null;
  }
  if (table === "atlas_memories" && !(await select(db, "SELECT id FROM atlas_places WHERE id = ?", [Number(main.place_id)])).length) {
    return { error: "Its Atlas place was deleted too — restore the place first" };
  }
  if ((await select(db, `SELECT id FROM ${table} WHERE id = ?`, [Number(main.id)])).length) {
    return { error: "It's already back" };
  }

  const stmts: InStatement[] = [];
  for (const { table: t, rows } of snap.rows) {
    for (const r of rows) {
      const cols = Object.keys(r);
      stmts.push({
        sql: `INSERT INTO ${t} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
        args: cols.map((c) => r[c] as string | number | null),
      });
    }
  }
  for (const { table: t, ids, col = "trip_id" } of snap.relink ?? []) {
    for (const rid of ids) {
      // Only re-link rows that still exist and weren't linked to something else meanwhile.
      stmts.push({ sql: `UPDATE ${t} SET ${col} = ? WHERE id = ? AND ${col} IS NULL`, args: [Number(main.id), rid] });
    }
  }
  stmts.push({ sql: "DELETE FROM trash WHERE id = ?", args: [id] });
  try {
    await db.batch(stmts, "write");
  } catch (e) {
    console.error("Travel: restore from bin failed", e);
    return { error: `Couldn't restore: ${e instanceof Error ? e.message : String(e)}` };
  }
  return { ok: true };
}

/** Deletes a bin entry for good — the only way anything is permanently deleted. */
export async function purgeFromBin(id: number): Promise<boolean> {
  const db = await getTravelDb();
  const entry = await binEntry(db, id);
  if (!entry) return false;
  await db.execute({ sql: "DELETE FROM trash WHERE id = ?", args: [id] });
  // Uploaded files (Atlas photos, trip documents) stay in the Blob store while in the bin (so they can come back); now they go too.
  const snap = JSON.parse(String(entry.data)) as Snapshot;
  const files = snap.rows
    .filter((r) => r.table === "atlas_memories" || r.table === "trip_documents")
    .flatMap((r) => r.rows.map((m) => String(m.blob_path ?? "")));
  await removeUploads(files);
  return true;
}
