"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { TripDocument } from "@/lib/documents";
import type { TripEvent } from "@/lib/queries";
import { api, ghostCls, inputCls } from "../../api";
import { FILES_DAYS_BEFORE, OFFLINE_SAVED, OFFLINE_STALE, savedDocuments } from "../../offline";
import { shrink } from "../../shrink";
import { shortDate } from "../plan";

const MAX = 4_000_000; // also in /api/documents

const icon = (d: TripDocument) => (d.content_type === "application/pdf" ? "📄" : "🖼");
const sizeLabel = (n: number) => (n < 1_000_000 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1_000_000).toFixed(1)} MB`);

/** Uploads one file; throws with the reason when it can't. */
async function upload(file: File, tripId: number, eventId: number | null) {
  // Images go up untouched (a QR code should stay crisp) unless they're too big or a format most browsers can't show.
  const heic = /\.hei[cf]$/i.test(file.name) || /hei[cf]/.test(file.type);
  const send = heic || (file.type.startsWith("image/") && file.size > MAX) ? await shrink(file) : file;
  if (send.size > MAX) throw new Error("too large (4 MB max)");
  const form = new FormData();
  form.set("file", send);
  form.set("trip_id", String(tripId));
  if (eventId != null) form.set("event_id", String(eventId));
  const res = await fetch("/api/documents", { method: "POST", body: form });
  if (res.status === 401) window.location.assign("/login");
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `upload failed (${res.status})`);
}

/** Picks PDFs or images and uploads them to the trip, linked to `eventId` when given. */
function AttachButton({ tripId, eventId, label }: { tripId: number; eventId: number | null; label: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");

  async function send(files: File[]) {
    setError("");
    const failed: string[] = [];
    for (const [i, f] of files.entries()) {
      setProgress(files.length > 1 ? `Uploading ${i + 1} of ${files.length}…` : "Uploading…");
      try {
        await upload(f, tripId, eventId);
      } catch (e) {
        failed.push(`${f.name}: ${e instanceof Error ? e.message : "upload failed"}`);
      }
    }
    setProgress("");
    setError(failed.join("\n"));
    window.dispatchEvent(new Event(OFFLINE_STALE));
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-1">
      <input
        ref={input}
        type="file"
        multiple
        accept="application/pdf,image/*"
        className="hidden"
        aria-label={label}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = ""; // so the same file can be picked again
          if (files.length) send(files);
        }}
      />
      <button
        type="button"
        disabled={!!progress}
        onClick={() => input.current?.click()}
        className="self-start rounded border border-dashed border-line px-3 py-1.5 text-sm text-subtle transition-colors hover:border-accent hover:text-prose disabled:opacity-60"
      >
        {progress || `📎 ${label}`}
      </button>
      {error && (
        <p role="alert" className="whitespace-pre-line text-xs text-red-400 [overflow-wrap:anywhere]">
          {error}
        </p>
      )}
    </div>
  );
}

function DocumentLink({ doc, className }: { doc: TripDocument; className: string }) {
  return (
    <a href={`/api/documents/${doc.id}`} target="_blank" rel="noopener noreferrer" className={className}>
      <span className="shrink-0">{icon(doc)}</span>
      <span className="min-w-0 [overflow-wrap:anywhere]">{doc.name}</span>
    </a>
  );
}

/** One event's documents, to open or add to (in the event's details and its editor). */
export function EventDocuments({ tripId, eventId, documents }: { tripId: number; eventId: number; documents: TripDocument[] }) {
  return (
    <div className="flex flex-col gap-2">
      {documents
        .filter((d) => d.event_id === eventId)
        .map((d) => (
          <DocumentLink
            key={d.id}
            doc={d}
            className="flex gap-2 rounded-lg border border-line bg-lift px-3 py-2.5 text-sm text-prose transition-colors hover:border-accent sm:py-1.5"
          />
        ))}
      <AttachButton tripId={tripId} eventId={eventId} label="Attach a PDF or image" />
    </div>
  );
}

/** A document in the drawer: open it, rename it, link it to an event or delete it. */
function DocumentRow({ doc, events, offline }: { doc: TripDocument; events: TripEvent[]; offline: boolean }) {
  const router = useRouter();
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(method: "PUT" | "DELETE", body?: unknown) {
    setBusy(true);
    setError("");
    try {
      await api(`documents/${doc.id}`, method, body);
      setName(null);
      window.dispatchEvent(new Event(OFFLINE_STALE));
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-col gap-2 py-3">
      {name == null ? (
        <div className="flex items-start gap-3">
          <DocumentLink doc={doc} className="flex min-w-0 flex-1 gap-2 text-sm text-prose hover:text-accent" />
          <span className="shrink-0 text-xs leading-5 text-faint">
            {offline && <span title="Saved on this device: opens without a connection">✓ offline · </span>}
            {sizeLabel(doc.size)}
          </span>
        </div>
      ) : (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run("PUT", { name });
          }}
        >
          <input autoFocus required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} aria-label="Document name" className={`${inputCls} min-w-0 flex-1`} />
          <button disabled={busy} className={ghostCls}>
            save
          </button>
          <button type="button" className={ghostCls} onClick={() => setName(null)}>
            cancel
          </button>
        </form>
      )}
      <div className="flex items-center gap-3">
        <select
          value={doc.event_id ?? ""}
          disabled={busy}
          onChange={(e) => run("PUT", { event_id: e.target.value ? Number(e.target.value) : null })}
          aria-label={`Event for ${doc.name}`}
          className={`${inputCls} min-w-0 flex-1 text-xs`}
        >
          <option value="">Whole trip (no event)</option>
          {events.map((e) => (
            <option key={e.id} value={e.id}>
              {shortDate(e.date)} · {e.title}
            </option>
          ))}
        </select>
        {name == null && (
          <button className={ghostCls} disabled={busy} onClick={() => setName(doc.name)}>
            rename
          </button>
        )}
        <button className={`${ghostCls} hover:text-red-400`} disabled={busy} onClick={() => run("DELETE")} title="Moves it to the Bin">
          delete
        </button>
      </div>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </li>
  );
}

/** The trip page's 📎 button and its slide-out drawer: every document on the trip, and which event each is for. */
export default function TripDocuments({ tripId, documents, events }: { tripId: number; documents: TripDocument[]; events: TripEvent[] }) {
  const [open, setOpen] = useState(false);
  const [offline, setOffline] = useState<Set<number>>(new Set());

  // Which ones are in this device's offline copy, kept current while the drawer is open.
  useEffect(() => {
    if (!open) return;
    let live = true;
    const check = () => savedDocuments(documents.map((d) => d.id)).then((s) => live && setOffline(s));
    check();
    window.addEventListener(OFFLINE_SAVED, check);
    return () => {
      live = false;
      window.removeEventListener(OFFLINE_SAVED, check);
    };
  }, [open, documents]);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open]);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label="Trip documents"
        title="Trip documents"
        className="rounded border border-line px-2.5 py-1 text-sm leading-none text-subtle transition-colors hover:text-prose"
      >
        📎{documents.length > 0 && <span className="ml-1 text-xs tabular-nums">{documents.length}</span>}
      </button>

      {open && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/50" onClick={() => setOpen(false)}>
          <aside
            className="flex h-full w-full max-w-md flex-col gap-4 overflow-y-auto border-l border-line bg-canvas p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
            aria-label="Trip documents"
          >
            <div className="flex items-center gap-3">
              <h2 className="text-base font-medium text-prose">Documents</h2>
              <button className="ml-auto text-lg text-faint hover:text-prose" onClick={() => setOpen(false)} aria-label="Close">
                ✕
              </button>
            </div>
            <AttachButton tripId={tripId} eventId={null} label="Upload PDFs or images" />
            <p className="-mt-2 text-xs text-faint">
              Saved on this device for offline use from {FILES_DAYS_BEFORE} days before the trip until it ends, when you open the site.
            </p>
            {documents.length > 0 ? (
              <ul className="divide-y divide-line border-y border-line">
                {documents.map((d) => (
                  <DocumentRow key={d.id} doc={d} events={events} offline={offline.has(d.id)} />
                ))}
              </ul>
            ) : (
              <p className="text-sm text-faint">
                No documents yet. Upload any PDF or image here and pick the event it&apos;s for, or attach it from the event itself.
              </p>
            )}
          </aside>
        </div>
      )}
    </>
  );
}
