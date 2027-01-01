import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { getTravelDb } from "@/lib/db";
import { getCycle, listExpenses, MAX_BUDGET_MONTHS, monthsBetween } from "@/lib/queries";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Starts a new budget year. Expenses keep their months, so old ones stay visible by filter. */
export async function POST(request: NextRequest) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  const b = await request.json();
  if (!MONTH.test(b.start_month) || !MONTH.test(b.end_month) || b.end_month <= b.start_month) {
    return Response.json({ error: "start_month and end_month (YYYY-MM) are required" }, { status: 400 });
  }
  const db = await getTravelDb();
  const rs = await db.execute({
    sql: "INSERT INTO cycles (start_month, end_month) VALUES (?, ?) RETURNING id",
    args: [b.start_month, b.end_month],
  });
  return Response.json({ id: Number(rs.rows[0].id) }, { status: 201 });
}

/** Moves the end of the current budget. New months start locked; it can't end before a month with spending in it. */
export async function PUT(request: NextRequest) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  const { end_month: end } = await request.json();
  const [cycle, expenses] = await Promise.all([getCycle(), listExpenses()]);
  if (typeof end !== "string" || !MONTH.test(end) || end <= cycle.start_month) {
    return Response.json({ error: "end_month must be YYYY-MM, after the budget starts" }, { status: 400 });
  }
  if (monthsBetween(cycle.start_month, end).at(-1) !== end) {
    return Response.json({ error: `A budget can run ${MAX_BUDGET_MONTHS / 12} years at most` }, { status: 400 });
  }
  if (expenses.some((e) => e.month > end && e.month <= cycle.end_month)) {
    return Response.json({ error: "There are expenses after that month" }, { status: 400 });
  }
  const db = await getTravelDb();
  await db.execute({ sql: "UPDATE cycles SET end_month = ? WHERE id = ?", args: [end, cycle.id] });
  return Response.json({ ok: true });
}
