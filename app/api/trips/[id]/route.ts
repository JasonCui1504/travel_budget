import { NextRequest } from "next/server";
import { adminUnlocked, requireUser } from "@/lib/auth";
import { makeCrud } from "@/lib/crud";
import { tripVisible } from "@/lib/queries";

// `hidden` isn't writable here: only /api/admin (behind the passphrase) sets it.
const crud = makeCrud("trips", [
  { name: "name", type: "string", required: true },
  { name: "start_date", type: "date", required: true },
  { name: "end_date", type: "date", required: true },
  { name: "done", type: "bool" },
  { name: "notes", type: "string" },
  { name: "doc", type: "string" },
  { name: "view_start_hour", type: "number", nullable: true },
  { name: "view_end_hour", type: "number", nullable: true },
  { name: "time_zone", type: "string" },
  { name: "show_route", type: "bool" },
  { name: "hide_map", type: "bool" },
]);

type Ctx = { params: Promise<{ id: string }> };

/** A hidden trip can't be changed or deleted (it looks missing) until admin is unlocked. */
async function guard(request: NextRequest, ctx: Ctx): Promise<Response | null> {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  const id = Number((await ctx.params).id);
  if (Number.isInteger(id) && id > 0 && !(await tripVisible(id, adminUnlocked(request)))) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  return null;
}

export async function PUT(request: NextRequest, ctx: Ctx) {
  return (await guard(request, ctx)) ?? crud.PUT(request, ctx);
}

export async function DELETE(request: NextRequest, ctx: Ctx) {
  return (await guard(request, ctx)) ?? crud.DELETE(request, ctx);
}
