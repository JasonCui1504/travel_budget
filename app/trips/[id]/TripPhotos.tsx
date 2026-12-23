"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { AtlasMemory, AtlasPlace } from "@/lib/atlas";
import { Lightbox, PhotoCaption, dates } from "../../atlas/Photos";

/**
 * The trip page's "Photos" button and its slide-out drawer: the photos, links
 * and notes from this trip's places on the Atlas, each photo captioned with
 * its place. Adding happens on the Atlas page.
 */
export default function TripPhotos({ tripId, places }: { tripId: number; places: AtlasPlace[] }) {
  const [open, setOpen] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const photos = places.flatMap((p) => p.memories.filter((m) => m.kind === "photo"));
  const placeOf = (m: AtlasMemory) => places.find((p) => p.id === m.place_id);

  useEffect(() => {
    if (!open || viewing != null) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open, viewing]);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="rounded border border-line px-2.5 py-1 text-sm leading-none text-subtle transition-colors hover:text-prose"
        title="Photos from this trip"
      >
        📷{photos.length > 0 && <span className="ml-1 text-xs tabular-nums">{photos.length}</span>}
      </button>

      {open && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/50" onClick={() => setOpen(false)}>
          <aside
            className="flex h-full w-full max-w-md flex-col gap-4 overflow-y-auto border-l border-line bg-canvas p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
            aria-label="Photos from this trip"
          >
            <div className="flex items-center gap-3">
              <h2 className="text-base font-medium text-prose">Photos from this trip</h2>
              <button className="ml-auto text-lg text-faint hover:text-prose" onClick={() => setOpen(false)} aria-label="Close">
                ✕
              </button>
            </div>

            {photos.length > 0 ? (
              <div className="grid grid-cols-2 gap-1.5">
                {photos.map((m, i) => (
                  <button key={m.id} onClick={() => setViewing(i)} className="group relative aspect-[4/3] overflow-hidden rounded bg-lift">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={m.url} alt={m.caption} loading="lazy" className="h-full w-full object-cover transition-transform group-hover:scale-105" />
                    <PhotoCaption title={placeOf(m)?.name ?? ""} sub={m.caption || (m.taken ? dates(m.taken, null) : undefined)} />
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-sm text-faint">
                {places.length ? "No photos yet." : "This trip isn't on the Atlas yet."} Pin it and add photos on the Atlas page.
              </p>
            )}

            {places.some((p) => p.notes || p.memories.some((m) => m.kind !== "photo")) && (
              <div className="flex flex-col gap-3">
                {places.map((p) => {
                  const others = p.memories.filter((m) => m.kind !== "photo");
                  if (!p.notes && !others.length) return null;
                  return (
                    <div key={p.id} className="flex flex-col gap-1 text-sm">
                      <p className="text-xs text-faint">📍 {p.name}</p>
                      {p.notes && <p className="whitespace-pre-wrap text-subtle">{p.notes}</p>}
                      {others.map((m) =>
                        m.kind === "link" ? (
                          <a key={m.id} href={m.url} target="_blank" rel="noreferrer" className="text-subtle hover:text-accent">
                            ↗ {m.caption || m.url}
                          </a>
                        ) : (
                          <p key={m.id} className="whitespace-pre-wrap text-subtle">
                            ✎ {m.caption}
                          </p>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <Link href={`/atlas?trip=${tripId}`} className="mt-auto text-sm text-accent hover:text-prose">
              {places.length ? "Add photos on the Atlas →" : "Pin this trip on the Atlas →"}
            </Link>
          </aside>
        </div>
      )}

      {viewing != null && photos[viewing] && <Lightbox photos={photos} places={places} index={viewing} onIndex={setViewing} />}
    </>
  );
}
