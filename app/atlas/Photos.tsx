"use client";

import { useEffect } from "react";
import type { AtlasMemory, AtlasPlace } from "@/lib/atlas";

// Photo pieces shared by the Atlas page and the trip page's photo drawer.

export function dates(a: string | null, b: string | null) {
  if (!a) return "";
  const f = (d: string, y: boolean) =>
    new Date(d + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", ...(y ? { year: "numeric" } : {}) });
  return !b || a === b ? f(a, true) : `${f(a, false)} – ${f(b, true)}`;
}

/** A caption over the bottom of a photo thumbnail. */
export function PhotoCaption({ title, sub }: { title: string; sub?: string }) {
  return (
    <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/50 to-transparent px-2 pt-6 pb-1.5 text-left">
      <span className="block truncate text-xs text-white">{title}</span>
      {sub && <span className="block truncate text-[11px] text-white/70">{sub}</span>}
    </span>
  );
}

export function Lightbox({
  photos,
  places,
  index,
  onIndex,
  onDelete,
}: {
  photos: AtlasMemory[];
  /** To caption each photo with where it was taken. */
  places: AtlasPlace[];
  index: number;
  onIndex: (i: number | null) => void;
  /** Omit to hide the delete button. */
  onDelete?: (m: AtlasMemory) => void;
}) {
  const m = photos[index];
  const where = places.find((p) => p.id === m.place_id);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") onIndex(null);
      if (e.key === "ArrowRight") onIndex((index + 1) % photos.length);
      if (e.key === "ArrowLeft") onIndex((index - 1 + photos.length) % photos.length);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [index, photos.length, onIndex]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/90 p-4" onClick={() => onIndex(null)}>
      <div className="flex items-center gap-4 text-sm text-subtle" onClick={(e) => e.stopPropagation()}>
        <span className="tabular-nums">
          {index + 1} / {photos.length}
        </span>
        <a href={m.url} target="_blank" rel="noreferrer" className="hover:text-prose">
          open original
        </a>
        {onDelete && (
          <button className="hover:text-[#e07a6a]" onClick={() => onDelete(m)}>
            delete
          </button>
        )}
        <button className="ml-auto text-lg hover:text-prose" onClick={() => onIndex(null)} aria-label="Close">
          ✕
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center py-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={m.url} alt={m.caption} className="max-h-full max-w-full rounded object-contain" onClick={(e) => e.stopPropagation()} />
        {photos.length > 1 && (
          <>
            <button
              className="absolute left-0 h-full w-1/5 text-3xl text-white/40 hover:text-white"
              onClick={(e) => (e.stopPropagation(), onIndex((index - 1 + photos.length) % photos.length))}
              aria-label="Previous"
            >
              ‹
            </button>
            <button
              className="absolute right-0 h-full w-1/5 text-3xl text-white/40 hover:text-white"
              onClick={(e) => (e.stopPropagation(), onIndex((index + 1) % photos.length))}
              aria-label="Next"
            >
              ›
            </button>
          </>
        )}
      </div>
      <div className="text-center text-sm" onClick={(e) => e.stopPropagation()}>
        {where && (
          <p className="text-prose">
            📍 {where.name}
            {where.trip_name && where.trip_name !== where.name && <span className="text-faint"> · {where.trip_name}</span>}
          </p>
        )}
        {(m.caption || m.taken) && (
          <p className="text-subtle">
            {m.caption}
            {m.taken && <span className="ml-2 text-faint">{dates(m.taken, null)}</span>}
          </p>
        )}
      </div>
    </div>
  );
}
