import { get } from "@vercel/blob";
import { NextRequest } from "next/server";
import { adminUnlocked, requireUser } from "@/lib/auth";
import { memoryRow, uploadsEnabled } from "@/lib/atlas";

type Ctx = { params: Promise<{ id: string }> };

/** An uploaded Atlas photo, streamed from the private Blob store to signed-in users only. */
export async function GET(request: NextRequest, ctx: Ctx) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  const id = Number((await ctx.params).id);
  const row = Number.isInteger(id) && id > 0 ? await memoryRow(id, adminUnlocked(request)) : null;
  if (!row?.blob_path || !uploadsEnabled()) return new Response("Not found", { status: 404 });
  const etag = request.headers.get("if-none-match") ?? undefined;
  const blob = await get(String(row.blob_path), { access: "private", ifNoneMatch: etag });
  if (!blob) return new Response("Not found", { status: 404 });
  // Photos never change (a new upload gets a new path), so the browser may keep them.
  const headers = { "Cache-Control": "private, max-age=31536000, immutable", ETag: blob.blob.etag };
  if (blob.statusCode === 304) return new Response(null, { status: 304, headers });
  return new Response(blob.stream, { headers: { ...headers, "Content-Type": blob.blob.contentType } });
}
