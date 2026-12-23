"use client";

import { useState } from "react";
import { isFlight } from "@/lib/flight";
import type { Expense, Person } from "@/lib/queries";
import { api, btnCls, ghostCls, inputCls } from "../../api";
import { CategorySelect } from "../../CategorySelect";
import { CreditToggle, signedAmount } from "../../CreditToggle";
import FlightFields, { flightPayload, type FlightValue } from "../../FlightFields";

/** One of the trip's expenses (or credits) opened for editing, in place of its row. */
export default function ExpenseEditor({
  expense: x,
  people,
  categories,
  busy,
  run,
  onClose,
}: {
  expense: Expense;
  people: Person[];
  categories: readonly string[];
  busy: boolean;
  /** Runs a save and refreshes the page; resolves false if it failed. */
  run: (fn: () => Promise<unknown>) => Promise<boolean>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState({
    person_id: x.person_id,
    month: x.month,
    category: x.category,
    amount: String(Math.abs(x.amount)),
    notes: x.notes,
  });
  const [credit, setCredit] = useState(x.amount < 0);
  const [flight, setFlight] = useState<FlightValue>({
    flight_from: x.flight_from,
    flight_to: x.flight_to,
    round_trip: x.round_trip == null ? "" : String(x.round_trip),
  });
  const flying = isFlight(draft.category) && !credit;
  return (
    <form
      aria-label="Edit expense"
      className="flex w-full flex-wrap items-center gap-2"
      onKeyDown={(e) => e.key === "Escape" && onClose()}
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await run(() =>
          api(`expenses/${x.id}`, "PUT", {
            ...draft,
            amount: signedAmount(draft.amount, credit),
            ...flightPayload(flying, flight),
            category: draft.category.trim() || "Other",
          })
        );
        if (ok) onClose();
      }}
    >
      <select value={draft.person_id} onChange={(e) => setDraft({ ...draft, person_id: Number(e.target.value) })} className={inputCls} aria-label="Who paid">
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <input required type="month" value={draft.month} onChange={(e) => setDraft({ ...draft, month: e.target.value })} className={inputCls} aria-label="Month" />
      <CategorySelect
        categories={categories}
        placeholder="Other"
        value={draft.category}
        onChange={(category) => setDraft({ ...draft, category })}
        className={`${inputCls} w-36`}
      />
      <CreditToggle credit={credit} onChange={setCredit} />
      <input
        required
        type="number"
        step="0.01"
        placeholder={credit ? "Credit" : "Amount"}
        value={draft.amount}
        onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
        className={`${inputCls} w-24`}
        aria-label="Amount"
      />
      <input
        placeholder="Notes"
        value={draft.notes}
        onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
        className={`${inputCls} min-w-[160px] flex-1`}
        aria-label="Notes"
      />
      {/* Older flights may have no route recorded, so it isn't required here. */}
      {flying && <FlightFields name={`edit-flight-${x.id}`} value={flight} onChange={setFlight} required={false} />}
      <button disabled={busy} className={btnCls}>
        Save
      </button>
      <button type="button" className={ghostCls} onClick={onClose}>
        cancel
      </button>
    </form>
  );
}
