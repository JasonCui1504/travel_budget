"use client";

import { useState } from "react";
import type { PersonSummary } from "@/lib/queries";
import { api, btnCls, ghostCls, inputCls, usd } from "../api";

type Run = (fn: () => Promise<unknown>) => Promise<void>;
type Stretch = PersonSummary["contributions"][number];

/** "2027-01" → "Jan 2027", or "January 2027" when long. */
export function monthLabel(m: string, month: "short" | "long" = "short") {
  const [y, mo] = m.split("-").map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString("en-US", { month, year: "numeric" });
}

function AmountInput({ person, stretch, run }: { person: PersonSummary["person"]; stretch: Stretch; run: Run }) {
  return (
    <input
      type="number"
      step="1"
      min="0"
      aria-label={`${person.name}'s monthly contribution from ${monthLabel(stretch.from)}`}
      defaultValue={stretch.amount}
      key={stretch.amount}
      onBlur={(e) => {
        const v = Number(e.target.value);
        if (e.target.value === "" || !(v >= 0) || v === stretch.amount) return;
        run(() =>
          stretch.id == null
            ? api(`people/${person.id}`, "PUT", { contribution: v })
            : api(`contributions/${stretch.id}`, "PUT", { amount: v })
        );
      }}
      className={`${inputCls} w-20 py-0.5 text-xs tabular-nums`}
    />
  );
}

/**
 * What one person puts in each month: one amount, or a line per stretch of
 * months once it changes along the way. Each amount can be edited in place.
 */
export default function Contributions({ summary, run, busy }: { summary: PersonSummary; run: Run; busy: boolean }) {
  const { person, contributions, months } = summary;
  // The change being added; null while the form is closed.
  const [draft, setDraft] = useState<{ month: string; amount: string } | null>(null);
  // A month can start one change, and the first month is the starting amount.
  const free = months.slice(1).filter((m) => !contributions.some((c) => c.from === m.month));
  const single = contributions.length === 1;

  function open() {
    const now = new Date();
    const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const next = free.find((m) => m.month > thisMonth) ?? free[free.length - 1];
    setDraft({ month: next.month, amount: "" });
  }

  function add(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    run(async () => {
      await api("contributions", "POST", { person_id: person.id, month: draft.month, amount: draft.amount });
      setDraft(null);
    });
  }

  return (
    <div className="text-xs text-faint">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-base text-prose">{person.name}</span>
        <span className="flex items-center gap-1.5">
          {single ? (
            <>
              contributes <AmountInput person={person} stretch={contributions[0]} run={run} /> / month
            </>
          ) : (
            "contributes per month"
          )}
        </span>
      </div>
      {!single && (
        <ul className="mt-2 flex flex-col gap-1">
          {contributions.map((c, i) => (
            <li key={c.from} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 tabular-nums">
                {c.from === c.to ? monthLabel(c.from) : `${monthLabel(c.from)} – ${monthLabel(c.to)}`}
              </span>
              <AmountInput person={person} stretch={c} run={run} />
              {/* The first stretch is where the budget starts, so there's nothing to fall back to. */}
              <button
                type="button"
                disabled={busy}
                onClick={() => run(() => api(`contributions/${c.id}`, "DELETE"))}
                className={`${ghostCls} w-4 disabled:opacity-50 ${i === 0 ? "invisible" : ""}`}
                aria-label={`Remove the change from ${monthLabel(c.from)}`}
                title={`Remove: stays at ${usd(contributions[i - 1]?.amount ?? 0, 0)} instead`}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      {draft ? (
        <form onSubmit={add} className="mt-2 flex flex-wrap items-center gap-1.5">
          from
          <select
            value={draft.month}
            onChange={(e) => setDraft({ ...draft, month: e.target.value })}
            className={`${inputCls} py-0.5 text-xs`}
            aria-label="Month the new amount starts"
          >
            {free.map((m) => (
              <option key={m.month} value={m.month}>
                {monthLabel(m.month)}
              </option>
            ))}
          </select>
          contribute
          <input
            type="number"
            step="1"
            min="0"
            required
            autoFocus
            value={draft.amount}
            onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
            className={`${inputCls} w-20 py-0.5 text-xs tabular-nums`}
            aria-label="New monthly amount"
          />
          / month
          <button type="submit" disabled={busy} className={`${btnCls} px-2 py-0.5 text-xs`}>
            Save
          </button>
          <button type="button" onClick={() => setDraft(null)} className={ghostCls}>
            Cancel
          </button>
        </form>
      ) : (
        free.length > 0 && (
          <button type="button" onClick={open} className={`${ghostCls} mt-2`}>
            + Change the amount from a month
          </button>
        )
      )}
    </div>
  );
}
