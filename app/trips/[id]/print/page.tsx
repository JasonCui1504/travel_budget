export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTrip, listPeople } from "@/lib/queries";
import { requireTravelSession } from "../../../session";
import PrintView from "./PrintView";

export const metadata: Metadata = { title: "Itinerary · Llama + Shrimp Travels" };

/** A compact, paper-shaped itinerary of one trip, for printing or saving as PDF. */
export default async function TripPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { admin } = await requireTravelSession();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const [data, people] = await Promise.all([getTrip(id, admin), listPeople()]);
  if (!data) notFound();
  return <PrintView trip={data.trip} events={data.events} days={data.days} ideas={data.ideas} people={people} />;
}
