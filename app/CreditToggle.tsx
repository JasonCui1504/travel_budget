"use client";

// Credits — a refund, voucher, discount or cashback — are stored as expenses
// with a negative amount, so they come off every total they'd count toward:
// the trip, the person who got it, its expense type, and the budget.

export const CREDIT = "#17a06b";

/** Expense or credit, for an expense form. */
export function CreditToggle({ credit, onChange }: { credit: boolean; onChange: (credit: boolean) => void }) {
  const cls = (on: boolean) => `rounded px-2.5 py-1 text-sm transition-colors ${on ? "bg-lift text-prose" : "text-faint hover:text-subtle"}`;
  return (
    <div className="flex rounded border border-line p-0.5" role="group" aria-label="Expense or credit">
      <button type="button" aria-pressed={!credit} className={cls(!credit)} onClick={() => onChange(false)}>
        Expense
      </button>
      <button
        type="button"
        aria-pressed={credit}
        className={cls(credit)}
        style={credit ? { color: CREDIT } : undefined}
        onClick={() => onChange(true)}
        title="A refund, voucher, discount or cashback: comes off the totals"
      >
        Credit
      </button>
    </div>
  );
}

/** The amount to save: negative for a credit, whatever sign was typed. */
export function signedAmount(amount: string | number, credit: boolean): number {
  const n = Math.abs(Number(amount));
  return credit ? -n : n;
}

/** An amount as shown in a list: credits green, with a minus and a "credit" tag. */
export function Amount({ value, format }: { value: number; format: (v: number) => string }) {
  if (value >= 0) return <span className="tabular-nums text-prose">{format(value)}</span>;
  return (
    <span className="whitespace-nowrap tabular-nums" style={{ color: CREDIT }}>
      <span className="mr-1 rounded border px-1 text-[10px] uppercase tracking-wide" style={{ borderColor: CREDIT }}>
        credit
      </span>
      −{format(-value)}
    </span>
  );
}
