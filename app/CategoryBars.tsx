import type { ExpenseTypeTotal } from "@/lib/expense-types";
import { usd } from "./api";

/** Spending by expense type, one bar per type (net of credits), biggest first: the legend of the budget page's donut. */
export default function CategoryBars({ rows, total, colors }: { rows: ExpenseTypeTotal[]; total: number; colors: Map<string, string> }) {
  const max = Math.max(...rows.map((r) => r.total), 1);
  return (
    <div className="grid gap-x-8 gap-y-2.5 md:grid-cols-2">
      {rows.map((r) => (
        <div key={r.category}>
          <div className="flex items-baseline gap-2 text-sm">
            <span className="text-subtle">{r.category}</span>
            <span className="text-xs text-faint">
              {[
                r.count > 0 && `${r.count} ${r.count === 1 ? "expense" : "expenses"}`,
                r.credits > 0 && `${r.credits} ${r.credits === 1 ? "credit" : "credits"}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            <span className="ml-auto tabular-nums text-prose">{usd(r.total)}</span>
            <span className="w-10 text-right text-xs tabular-nums text-faint">
              {total > 0 ? `${((r.total / total) * 100).toFixed(0)}%` : ""}
            </span>
          </div>
          <div className="mt-1 h-2 w-full rounded-sm bg-line">
            <div className="h-full rounded-sm" style={{ width: `${Math.max(0, r.total / max) * 100}%`, background: colors.get(r.category) }} />
          </div>
        </div>
      ))}
      {rows.length === 0 && <p className="text-sm text-faint">No spending logged yet.</p>}
    </div>
  );
}
