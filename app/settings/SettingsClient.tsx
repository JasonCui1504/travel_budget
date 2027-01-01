"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Cycle, PersonSummary } from "@/lib/queries";
import { api, inputCls } from "../api";
import Contributions, { monthLabel } from "./Contributions";

/** The month `by` months after one: ("2026-11", 3) → "2027-02". */
function addMonths(m: string, by: number): string {
  const [y, mo] = m.split("-").map(Number);
  const n = y * 12 + mo - 1 + by;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
}

export default function SettingsClient({
  cycle,
  people,
  lastSpent,
}: {
  cycle: Cycle;
  people: PersonSummary[];
  /** The budget's last month with spending in it, or "". */
  lastSpent: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  // Where the budget can end: not before its last month with spending, and up to two years past its current end.
  const { start_month: start, end_month: end } = cycle;
  const second = addMonths(start, 1);
  const endMonths: string[] = [];
  for (let m = lastSpent > second ? lastSpent : second; m <= addMonths(end, 24) && m < addMonths(start, 120); m = addMonths(m, 1)) {
    endMonths.push(m);
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-lg font-medium text-prose">Settings</h1>
        {error && <p className="text-sm text-red-400">{error}</p>}
      </div>

      <section className="rounded-lg border border-line bg-surface p-4">
        <h2 className="text-sm font-medium text-subtle">Budget period</h2>
        <label className="mt-3 flex flex-wrap items-center gap-2 text-sm text-prose">
          {monthLabel(start, "long")} to
          <select
            value={end}
            disabled={busy}
            onChange={(e) => run(() => api("cycle", "PUT", { end_month: e.target.value }))}
            className={inputCls}
            aria-label="Last month of the budget"
          >
            {endMonths.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m, "long")}
              </option>
            ))}
          </select>
        </label>
        <p className="mt-2 text-xs text-faint">Months you add start locked. It can&rsquo;t end before a month with spending in it.</p>
      </section>

      <section className="rounded-lg border border-line bg-surface p-4">
        <h2 className="text-sm font-medium text-subtle">Monthly contributions</h2>
        <div className="mt-3 flex flex-col gap-4">
          {people.map((p) => (
            <div key={p.person.id} className="border-t border-line pt-4">
              <Contributions summary={p} run={run} busy={busy} />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
