// The once-a-day offline copy, kept in this browser's Cache Storage and served
// by public/sw.js when there's no connection.

const CACHE = "travel-offline"; // also in public/sw.js
const STAMP = "travel-offline-at";
const DAY = 86_400_000;
/** Window events: a trip's documents changed, so the copy is out of date / the copy has been brought up to date. */
export const OFFLINE_STALE = "travel-offline-stale";
export const OFFLINE_SAVED = "travel-offline-saved";
/** A trip's files are saved from this many days before it starts until it's over, to save space. */
export const FILES_DAYS_BEFORE = 3;
/** Marks a page served from the copy; its content is when it was saved. */
export const OFFLINE_META = "offline-copy";

const ASSET = /(?:\/_next\/)?static\/(?:chunks|media|css)\/[\w./~%-]+\.(?:js|css|woff2)/g;

/** Every script, style and font the pages need, following the ones scripts and styles load themselves. */
async function fetchAssets(html: string[]): Promise<Map<string, Response>> {
  const out = new Map<string, Response>();
  let queue = html;
  while (queue.length) {
    const paths = new Set<string>();
    for (const text of queue) for (const [m] of text.matchAll(ASSET)) paths.add(m.startsWith("/") ? m : `/_next/${m}`);
    const fresh = [...paths].filter((p) => !out.has(p));
    const texts = await Promise.all(
      fresh.map(async (p) => {
        const res = await fetch(p);
        if (!res.ok) return "";
        out.set(p, res.clone());
        return /\.(js|css)$/.test(p) ? res.text() : "";
      })
    );
    queue = texts.filter(Boolean);
  }
  return out;
}

let last: Promise<void> = Promise.resolve();

/**
 * Saves the copy if today's isn't there yet, or the trips' documents changed
 * since. Any failure leaves the previous copy as it was. One save at a time.
 */
export function saveOfflineCopy(user: string): Promise<void> {
  const next = last.then(() => save(user));
  last = next.catch(() => {});
  return next;
}

async function save(user: string): Promise<void> {
  const [who, at, had] = (localStorage.getItem(STAMP) ?? "").split("|");
  const list = await fetch("/api/offline");
  if (!list.ok) return;
  const { pages, documents, version } = (await list.json()) as { pages: string[]; documents: string[]; version: string };
  if (who === user && Date.now() - Number(at) < DAY && had === version) return;
  const now = Date.now();
  const html = await Promise.all(
    pages.map(async (path) => {
      const res = await fetch(path, { cache: "no-store" });
      // Redirected = signed out meanwhile: never save the login page over a trip.
      if (!res.ok || res.redirected) throw new Error(`${path}: ${res.status}`);
      return (await res.text()).replace("<head>", `<head><meta name="${OFFLINE_META}" content="${now}" data-path="${path}">`);
    })
  );
  const assets = await fetchAssets(html);

  const cache = await caches.open(CACHE);
  await Promise.all([...assets].map(([path, res]) => cache.put(path, res)));
  await Promise.all(pages.map((path, i) => cache.put(path, new Response(html[i], { headers: { "Content-Type": "text/html; charset=utf-8" } }))));
  const missing = await saveDocuments(cache, documents);
  // Drop what's no longer needed: past, deleted or hidden trips, and old builds' files.
  const keep = new Set([...pages, ...assets.keys(), ...documents]);
  for (const req of await cache.keys()) if (!keep.has(new URL(req.url).pathname)) await cache.delete(req);
  // A document that didn't make it is tried again on the next visit, not the next day.
  localStorage.setItem(STAMP, `${user}|${now}|${missing ? "" : version}`);
  window.dispatchEvent(new Event(OFFLINE_SAVED));
}

/** Saves the documents not in the copy yet (a document's file never changes); returns how many couldn't be. */
async function saveDocuments(cache: Cache, paths: string[]): Promise<number> {
  let missing = 0;
  for (const path of paths) {
    try {
      if (await cache.match(path, { ignoreVary: true })) continue;
      const res = await fetch(path, { cache: "no-store" });
      if (!res.ok) throw new Error(`${path}: ${res.status}`);
      await cache.put(path, res);
    } catch {
      missing++; // One bad file or a full disk shouldn't cost the pages their copy.
    }
  }
  return missing;
}

/** Which of these documents this device can open without a connection. */
export async function savedDocuments(ids: number[]): Promise<Set<number>> {
  try {
    if (!(await caches.has(CACHE))) return new Set();
    const cache = await caches.open(CACHE);
    const hits = await Promise.all(ids.map((id) => cache.match(`/api/documents/${id}`, { ignoreVary: true })));
    return new Set(ids.filter((_, i) => hits[i]));
  } catch {
    return new Set(); // No Cache Storage here.
  }
}

/** Forgets the copy: on sign-out, and when trips are hidden or unhidden. */
export async function clearOfflineCopy(): Promise<void> {
  try {
    localStorage.removeItem(STAMP);
    await caches.delete(CACHE);
  } catch {
    // No Cache Storage here, so no copy either.
  }
}
