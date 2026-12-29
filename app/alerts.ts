// Switching trip alerts on and off for this phone. The server side is lib/alerts.ts.

import { api } from "./api";

export type AlertState = "on" | "off" | "blocked" | "unsupported";

/** False in an ordinary iPhone browser tab: there, alerts only work in the app opened from the Home Screen. */
const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const subscription = async () => (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription() ?? null;

const register = (sub: PushSubscription, hello: boolean) =>
  api("alerts", "POST", { subscription: sub.toJSON(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone, hello });

export async function alertState(): Promise<AlertState> {
  if (!supported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const sub = Notification.permission === "granted" ? await subscription() : null;
  if (!sub) return "off";
  // Keep the server's copy current (who's signed in, the phone's time zone). Offline, the old one will do.
  register(sub, false).catch(() => {});
  return "on";
}

/** The current service worker, waiting out an update so the one that shows notifications is in charge. */
async function worker(): Promise<ServiceWorkerRegistration> {
  const reg = await navigator.serviceWorker.register("/sw.js");
  await reg.update();
  const next = reg.installing ?? reg.waiting;
  if (next && next.state !== "activated") {
    await new Promise<void>((done) => {
      next.addEventListener("statechange", () => (next.state === "activated" || next.state === "redundant") && done());
    });
  }
  return navigator.serviceWorker.ready;
}

/** Call straight from a tap: iPhones only show the permission question then. */
export async function startAlerts(): Promise<AlertState> {
  const answer = await Notification.requestPermission();
  if (answer !== "granted") return answer === "denied" ? "blocked" : "off";
  const reg = await worker();
  const { key } = await api<{ key: string }>("alerts", "GET");
  // One left over from another key would make subscribing fail.
  await (await reg.pushManager.getSubscription())?.unsubscribe();
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  try {
    await register(sub, true);
  } catch (e) {
    await sub.unsubscribe();
    throw e;
  }
  return "on";
}

/** Off on the phone first, so it works offline too; the server drops the phone at its next failed send if it can't be told now. */
export async function stopAlerts(): Promise<void> {
  try {
    if (!supported()) return;
    const sub = await subscription();
    if (!sub) return;
    await sub.unsubscribe();
    await api("alerts", "DELETE", { endpoint: sub.endpoint });
  } catch {
    // Signing out shouldn't fail over this.
  }
}
