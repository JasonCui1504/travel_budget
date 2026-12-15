"use client";

import { useEffect, useState } from "react";
import { btnCls, ghostCls } from "../../api";

type Preview = { subject: string; html: string; to: string[]; problem: string; last: { at: string; by: string } | null };

/**
 * "Email itinerary": a preview of the email the server builds from the trip,
 * and a Send button. Who it goes to is fixed in Vercel (ITINERARY_EMAILS).
 */
export default function EmailItinerary({ tripId, onClose }: { tripId: number; onClose: () => void }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [state, setState] = useState<{ busy?: boolean; error?: string; sent?: string[] }>({});

  useEffect(() => {
    let live = true;
    fetch(`/api/trips/${tripId}/itinerary-email`)
      .then(async (r) => {
        const d = await r.json();
        if (!live) return;
        if (r.ok) setPreview(d);
        else setState({ error: d.error ?? "Couldn't build the email" });
      })
      .catch(() => live && setState({ error: "Couldn't build the email" }));
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => {
      live = false;
      window.removeEventListener("keydown", key);
    };
  }, [tripId, onClose]);

  async function send() {
    setState({ busy: true });
    try {
      const r = await fetch(`/api/trips/${tripId}/itinerary-email`, { method: "POST" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error ?? `Sending failed (${r.status})`);
      setState({ sent: d.to });
    } catch (e) {
      setState({ error: (e as Error).message });
    }
  }

  const last = preview?.last
    ? new Date(preview.last.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    : "";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6" onClick={onClose}>
      <div
        className="flex h-full max-h-[900px] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-line bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Email itinerary"
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-3">
          <h2 className="text-base font-medium text-prose">Email itinerary</h2>
          {preview && <span className="min-w-0 truncate text-xs text-faint">{preview.subject}</span>}
          <button className="ml-auto text-lg text-faint hover:text-prose" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="min-h-0 flex-1 bg-[#eef2ef]">
          {preview ? (
            // sandbox: the preview can't run scripts or reach the page.
            <iframe title="Email preview" srcDoc={preview.html} sandbox="allow-popups allow-popups-to-escape-sandbox" className="h-full w-full border-0" />
          ) : (
            !state.error && <p className="p-6 text-sm text-[#6b7a71]">Building the email…</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-3 text-sm">
          {state.sent ? (
            <span className="text-[#7fd3a0]">✓ Sent to {state.sent.join(" and ")}</span>
          ) : preview?.problem ? (
            <span className="text-[#e0a63a]">{preview.problem}</span>
          ) : preview ? (
            <span className="min-w-0 text-subtle">
              To <span className="text-prose">{preview.to.join(", ")}</span>
              {last && <span className="block text-xs text-faint">Last sent {last} by {preview.last!.by}</span>}
            </span>
          ) : null}
          {state.error && <span className="text-[#e07a6a]">{state.error}</span>}
          <span className="ml-auto flex items-center gap-3">
            <button className={ghostCls} onClick={onClose}>
              {state.sent ? "Done" : "Cancel"}
            </button>
            {!state.sent && (
              <button className={btnCls} disabled={!preview || !!preview.problem || state.busy} onClick={send}>
                {state.busy ? "Sending…" : "Send email"}
              </button>
            )}
          </span>
        </div>
      </div>
    </div>
  );
}
