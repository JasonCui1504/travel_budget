import { NextRequest } from "next/server";
import { push, pushKeys, removeDevice, saveDevice, validEndpoint, type Device } from "@/lib/alerts";
import { requireUser } from "@/lib/auth";
import { failure } from "@/lib/crud";
import { validZone } from "@/lib/time";

export const dynamic = "force-dynamic";

/** The public key a phone needs to switch alerts on. */
export async function GET(request: NextRequest) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  return Response.json({ key: (await pushKeys()).publicKey });
}

/** Switches alerts on for a phone (or refreshes its details). With `hello`, sends it a first notification to prove they arrive. */
export async function POST(request: NextRequest) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  const { subscription, tz, hello } = await request.json();
  const { p256dh, auth: secret } = subscription?.keys ?? {};
  if (!validEndpoint(subscription?.endpoint) || typeof p256dh !== "string" || typeof secret !== "string") {
    return Response.json({ error: "This browser's alerts aren't supported" }, { status: 400 });
  }
  const device: Device = {
    endpoint: subscription.endpoint,
    p256dh,
    auth: secret,
    username: auth.user,
    tz: typeof tz === "string" && validZone(tz) ? tz : "",
  };
  try {
    if (hello) await push(device, { title: "Trip alerts are on", body: "You'll hear from us before each event and flight.", url: "/trips" }, 600);
    await saveDevice(device);
  } catch (e) {
    return failure("switching alerts on", e);
  }
  return Response.json({ ok: true });
}

/** Switches alerts off for a phone. */
export async function DELETE(request: NextRequest) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  const { endpoint } = await request.json();
  if (typeof endpoint === "string") await removeDevice(endpoint);
  return Response.json({ ok: true });
}
