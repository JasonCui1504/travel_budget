import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { listBin } from "@/lib/trash";

/** GET: everything in the bin, newest first. */
export async function GET(request: NextRequest) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  return Response.json({ items: await listBin() });
}
