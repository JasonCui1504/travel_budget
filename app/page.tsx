export const dynamic = "force-dynamic";

import {
  CATEGORIES,
  getBudgetSummary,
  listExpenses,
  listTodos,
  listTrips,
} from "@/lib/queries";
import BudgetClient from "./BudgetClient";
import Header from "./Header";
import { requireTravelSession } from "./session";

export default async function TravelBudgetPage() {
  const { user, admin } = await requireTravelSession();
  const [summary, expenses, trips, todos] = await Promise.all([
    getBudgetSummary(admin),
    listExpenses(admin),
    listTrips(admin),
    listTodos(admin),
  ]);
  return (
    <>
      <Header user={user} admin={admin} />
      <BudgetClient
        user={user}
        summary={summary}
        expenses={expenses}
        trips={trips.map((t) => ({ id: t.id, name: t.name, start_date: t.start_date }))}
        categories={CATEGORIES}
        todos={todos}
      />
    </>
  );
}
