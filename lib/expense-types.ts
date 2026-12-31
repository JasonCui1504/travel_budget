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

// Expense-type colours, assigned in order of the budget year's spending; types past the palette share OTHER_COLOR.
export const TYPE_COLORS = ["#3987e5", "#e87ba4", "#17a06b", "#e0a63a", "#9a7be8", "#3fb8c4", "#e5794a", "#b04a8c"];
export const OTHER_COLOR = "#6b7a72";

export function typeColors(categories: string[]): Map<string, string> {
  return new Map(categories.map((c, i) => [c, TYPE_COLORS[i] ?? OTHER_COLOR]));
}
