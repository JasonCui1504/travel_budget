"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { BinItem } from "@/lib/trash";
import { api, ghostCls } from "../api";

/** "2026-12-09 14:03:00" (UTC, from SQLite) → local "Dec 9, 2026, 2:03 PM". */
function when(s: string): string {
  const d = new Date(s.replace(" ", "T") + "Z");
  return Number.isNaN(d.getTime()) ? s : d.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

export default function BinClient({ items }: { items: BinItem[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<number | null>(null);
  const [message, setMessage] = useState("");

  async function act(item: BinItem, restore: boolean) {
    if (!restore && !confirm(`Delete "${item.label}" for good? This can't be undone.`)) return;
    setBusy(item.id);
    setMessage("");
    try {
      await api(`trash/${item.id}`, restore ? "POST" : "DELETE");
      setMessage(restore ? `Restored "${item.label}".` : `Deleted "${item.label}" for good.`);
      router.refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-lg font-medium text-prose">Bin</h1>
      <p className="mt-1 text-sm text-subtle">
        Everything deleted lands here — a trip comes back with its whole calendar. Nothing is removed until you delete it from here.
      </p>
      {message && <p className="mt-3 text-sm text-prose">{message}</p>}
      {items.length === 0 ? (
        <p className="mt-6 text-sm text-faint">The bin is empty.</p>
      ) : (
        <ul className="mt-4 divide-y divide-line border-y border-line">
          {items.map((x) => (
            <li key={x.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 py-3">
              <div className="min-w-0 flex-1">
                <div className="text-sm text-prose">
                  <span className="mr-2 rounded bg-lift px-1.5 py-0.5 text-xs text-subtle">{x.noun}</span>
                  {x.label}
                </div>
                <div className="mt-1 text-xs text-faint">
                  {x.kind !== "trips" && x.trip_name && (
                    <>
                      from{" "}
                      {x.trip_id ? (
                        <Link href={`/trips/${x.trip_id}`} className="hover:text-prose">
                          {x.trip_name}
                        </Link>
                      ) : (
                        x.trip_name
                      )}{" "}
                      ·{" "}
                    </>
                  )}
                  {x.contents && <>with {x.contents} · </>}
                  deleted {when(x.deleted_at)}
                  {x.deleted_by && <> by {x.deleted_by}</>}
                </div>
              </div>
              <div className="flex gap-3">
                <button disabled={busy !== null} onClick={() => act(x, true)} className={`${ghostCls} text-accent disabled:opacity-50`}>
                  Restore
                </button>
                <button disabled={busy !== null} onClick={() => act(x, false)} className={`${ghostCls} hover:text-red-400 disabled:opacity-50`}>
                  Delete forever
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
