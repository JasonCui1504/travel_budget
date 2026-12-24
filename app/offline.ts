// The once-a-day offline copy, kept in this browser's Cache Storage and served
// by public/sw.js when there's no connection.

const CACHE = "travel-offline"; // also in public/sw.js
const STAMP = "travel-offline-at";
const DAY = 86_400_000;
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

/** Saves the copy if today's isn't there yet. Any failure leaves the previous copy as it was. */
export async function saveOfflineCopy(user: string): Promise<void> {
  const [who, at] = (localStorage.getItem(STAMP) ?? "").split("|");
  if (who === user && Date.now() - Number(at) < DAY) return;

  const list = await fetch("/api/offline");
  if (!list.ok) return;
  const { pages } = (await list.json()) as { pages: string[] };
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
  // Drop what's no longer needed: past, deleted or hidden trips, and old builds' files.
  const keep = new Set([...pages, ...assets.keys()]);
  for (const req of await cache.keys()) if (!keep.has(new URL(req.url).pathname)) await cache.delete(req);
  localStorage.setItem(STAMP, `${user}|${now}`);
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
