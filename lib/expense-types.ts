/** count: expenses; credits: credits (negative amounts), which are netted into total. */
export type ExpenseTypeTotal = { category: string; total: number; count: number; credits: number };

/** Expenses added up by type, biggest first. A blank type counts as "Other". */
export function totalsByType(expenses: { category: string; amount: number }[]): ExpenseTypeTotal[] {
  const totals = new Map<string, ExpenseTypeTotal>();
  for (const e of expenses) {
    const category = e.category.trim() || "Other";
    const t = totals.get(category) ?? { category, total: 0, count: 0, credits: 0 };
    t.total += e.amount;
    if (e.amount < 0) t.credits += 1;
    else t.count += 1;
    totals.set(category, t);
  }
  return [...totals.values()].sort((a, b) => b.total - a.total);
}
