"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, btnCls, inputCls } from "../api";
import { clearOfflineCopy } from "../offline";

type Row = { id: number; name: string; start_date: string };

export default function HideClient({ trips }: { trips: Row[] }) {
  const router = useRouter();
  const [tripId, setTripId] = useState("");
  const [word, setWord] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const r = await api<{ hidden?: number; unhidden?: number }>("hide", "POST", { word, trip_id: tripId ? Number(tripId) : undefined });
      await clearOfflineCopy();
      setMessage(r.unhidden != null ? `Unhid ${r.unhidden} trip${r.unhidden === 1 ? "" : "s"}.` : "Hidden.");
      setWord("");
      setTripId("");
      router.refresh();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mx-auto mt-10 flex max-w-xs flex-col gap-3">
      <select value={tripId} onChange={(e) => setTripId(e.target.value)} className={`${inputCls} w-full`}>
        <option value="">Trip…</option>
        {trips.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name} ({t.start_date})
          </option>
        ))}
      </select>
      <input
        type="password"
        autoComplete="off"
        value={word}
        onChange={(e) => setWord(e.target.value)}
        placeholder="Word"
        className={`${inputCls} w-full`}
      />
      {message && <p className="text-sm text-subtle">{message}</p>}
      <button disabled={busy || !word} className={btnCls}>
        OK
      </button>
    </form>
  );
}
