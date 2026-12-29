import { NextRequest } from "next/server";
import { sendDueAlerts } from "@/lib/alerts";
import { fromCron } from "@/lib/auth";

// Called every ten minutes or so by .github/workflows/trip-alerts.yml: Vercel's
// own cron only runs once a day on the free plan.

export const maxDuration = 60;

export async function GET(request: NextRequest) {
  if (!fromCron(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  return Response.json(await sendDueAlerts());
}
