"use client";

import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { OFFLINE_META, saveOfflineCopy } from "./offline";

const never = () => () => {};
const savedAt = (path: string) => {
  const meta = document.querySelector<HTMLMetaElement>(`meta[name="${OFFLINE_META}"]`);
  return meta?.dataset.path === path ? Number(meta.content) : 0;
};

/** Keeps the daily offline copy up to date, and says so when that copy is what's on screen. */
export default function OfflineCopy({ user }: { user: string }) {
  const path = usePathname();
  const at = useSyncExternalStore(never, () => savedAt(path), () => 0);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator) || !navigator.onLine) return;
    // After the page has settled, so it never slows it down.
    const t = setTimeout(async () => {
      try {
        await navigator.serviceWorker.register("/sw.js");
        await saveOfflineCopy(user);
      } catch {
        // No connection or no space: the previous copy stays, and the next visit tries again.
      }
    }, 3000);
    return () => clearTimeout(t);
  }, [user]);

  if (!at) return null;
  return (
    <p role="status" className="mb-4 rounded border border-line bg-lift px-3 py-2 text-xs text-subtle">
      No connection: this is the copy saved{" "}
      {new Date(at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}. Changes won&rsquo;t save.{" "}
      <button className="underline underline-offset-2 hover:text-prose" onClick={() => window.location.reload()}>
        Try again
      </button>
    </p>
  );
}
