import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { buildItineraryEmail } from "@/lib/itinerary-email";
import { logSend, mailSetupProblem, recipients, sendLog, sendMail, SENDS_PER_HOUR } from "@/lib/mail";
import { getTrip, listPeople } from "@/lib/queries";
import { COUNTDOWN_DAYS, nextScheduled, PROGRESS_DAY_NAME } from "@/lib/trip-emails";

type Ctx = { params: Promise<{ id: string }> };

async function load(request: NextRequest, ctx: Ctx) {
  const auth = requireUser(request);
  if ("response" in auth) return auth.response;
  const id = Number((await ctx.params).id);
  const [data, people] = Number.isInteger(id) && id > 0 ? await Promise.all([getTrip(id), listPeople()]) : [null, []];
  if (!data) return Response.json({ error: "Trip not found" }, { status: 404 });
  return { id, user: auth.user, trip: data.trip, email: buildItineraryEmail(data, people) };
}

/** The email as it would be sent, who it goes to, and whether sending is set up. */
export async function GET(request: NextRequest, ctx: Ctx) {
  const t = await load(request, ctx);
  if (t instanceof Response) return t;
  const log = await sendLog(t.id);
  return Response.json({
    subject: t.email.subject,
    html: t.email.html,
    to: recipients(),
    problem: mailSetupProblem(),
    last: log.last,
    auto: {
      on: t.trip.auto_email,
      next: nextScheduled(t.trip, new Date().toISOString().slice(0, 10)),
      weekday: PROGRESS_DAY_NAME,
      days: COUNTDOWN_DAYS,
    },
  });
}

/** Sends the itinerary to ITINERARY_EMAILS (the body is ignored: nothing in the request shapes the email). */
export async function POST(request: NextRequest, ctx: Ctx) {
  const t = await load(request, ctx);
  if (t instanceof Response) return t;
  const problem = mailSetupProblem();
  if (problem) return Response.json({ error: problem }, { status: 400 });
  const { lastHour } = await sendLog(t.id);
  if (lastHour >= SENDS_PER_HOUR) {
    return Response.json({ error: `That's ${SENDS_PER_HOUR} emails this hour — try again a bit later.` }, { status: 429 });
  }
  try {
    await sendMail(t.email);
  } catch (e) {
    console.error("Travel: sending itinerary failed", e);
    const auth = e instanceof Error && /Invalid login|BadCredentials|535/.test(e.message);
    return Response.json(
      { error: auth ? "Gmail refused the login: check GMAIL_USER and GMAIL_APP_PASSWORD." : "Couldn't send the email right now. Try again in a minute." },
      { status: 502 }
    );
  }
  await logSend(t.id, t.user);
  return Response.json({ ok: true, to: recipients() });
}
