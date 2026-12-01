"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, btnCls, ghostCls, inputCls, usd } from "../api";

type Row = { id: number; name: string; start_date: string; end_date: string; spent: number; hidden: boolean };

export default function AdminClient({ unlocked, permanent, trips }: { unlocked: boolean; permanent: boolean; trips: Row[] }) {
  const router = useRouter();
  const [passphrase, setPassphrase] = useState("");
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!unlocked) {
    return (
      <form
        className="mx-auto mt-10 max-w-xs space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => api("admin", "POST", { passphrase, remember })).then(() => setPassphrase(""));
        }}
      >
        <h1 className="text-lg font-medium text-prose">Admin</h1>
        <input
          type="password"
          autoFocus
          autoComplete="off"
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
          placeholder="Passphrase"
          className={`${inputCls} w-full`}
        />
        <label className="flex items-center gap-2 text-sm text-subtle">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          Keep unlocked on this browser
        </label>
        {error && <p className="text-sm text-red-400">{error}</p>}
        <button disabled={busy || !passphrase} className={`${btnCls} w-full`}>
          {busy ? "Checking…" : "Unlock"}
        </button>
      </form>
    );
  }

  return (
    <div className="max-w-2xl">
      <div className="mb-1 flex items-baseline gap-3">
        <h1 className="text-lg font-medium text-prose">Hidden trips</h1>
        <button className={ghostCls} disabled={busy} onClick={() => run(() => api("admin", "DELETE"))}>
          lock now
        </button>
      </div>
      <p className="mb-4 text-sm text-faint">
        A hidden trip — its calendar, expenses, estimated costs and to-dos — is left out of every page, total, map and
        calendar feed until this passphrase is entered again.{" "}
        {permanent ? (
          "Unlocked permanently on this browser (for your login only) until you lock it."
        ) : (
          <>
            Unlocked for an hour on this browser.{" "}
            <button className="text-accent hover:text-prose" disabled={busy} onClick={() => run(() => api("admin", "PATCH"))}>
              Keep unlocked
            </button>
          </>
        )}
      </p>
      {error && <p className="mb-3 text-sm text-red-400">{error}</p>}
      <ul className="divide-y divide-line border-y border-line">
        {trips.map((t) => (
          <li key={t.id} className="flex items-center gap-3 py-2 text-sm">
            <Link href={`/trips/${t.id}`} className={t.hidden ? "text-faint line-through" : "text-prose hover:underline"}>
              {t.name}
            </Link>
            <span className="text-xs text-faint">
              {t.start_date} → {t.end_date} · {usd(t.spent, 0)}
            </span>
            <button
              disabled={busy}
              onClick={() => run(() => api("admin", "PUT", { trip_id: t.id, hidden: !t.hidden }))}
              className={`ml-auto rounded border px-2 py-0.5 text-xs transition-colors disabled:opacity-50 ${
                t.hidden ? "border-accent text-prose hover:bg-accent-dim" : "border-line text-faint hover:text-prose"
              }`}
            >
              {t.hidden ? "Hidden — show" : "Hide"}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
