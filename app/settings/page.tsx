export const dynamic = "force-dynamic";

import { getBudgetSummary, listExpenses } from "@/lib/queries";
import Header from "../Header";
import { requireTravelUser } from "../session";
import SettingsClient from "./SettingsClient";

// How long the budget runs and what each person puts in.
export default async function SettingsPage() {
  const user = await requireTravelUser();
  const [summary, expenses] = await Promise.all([getBudgetSummary(), listExpenses()]);
  const spentIn = new Set(expenses.map((e) => e.month));
  return (
    <>
      <Header user={user} />
      <SettingsClient
        cycle={summary.cycle}
        people={summary.people}
        lastSpent={summary.months.filter((m) => spentIn.has(m)).at(-1) ?? ""}
      />
    </>
  );
}
