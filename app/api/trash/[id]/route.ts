import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { purgeFromBin, restoreFromBin } from "@/lib/trash";

type Ctx = { params: Promise<{ id: string }> };

async function entryId(ctx: Ctx): Promise<number | null> {
  const id = Number((await ctx.params).id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** POST: restore this bin entry. */
export async function POST(request: NextRequest, ctx: Ctx) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  const id = await entryId(ctx);
  if (!id) return Response.json({ error: "Invalid id" }, { status: 400 });
  const r = await restoreFromBin(id);
  return "error" in r ? Response.json(r, { status: 409 }) : Response.json(r);
}

/** DELETE: delete this bin entry for good. */
export async function DELETE(request: NextRequest, ctx: Ctx) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  const id = await entryId(ctx);
  if (!id) return Response.json({ error: "Invalid id" }, { status: 400 });
  if (!(await purgeFromBin(id))) return Response.json({ error: "Not in the bin" }, { status: 404 });
  return Response.json({ ok: true });
}
