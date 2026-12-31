export const dynamic = "force-dynamic";

import { notFound } from "next/navigation";
import { listAtlas } from "@/lib/atlas";
import { calendarToken } from "@/lib/auth";
import { listDocuments } from "@/lib/documents";
import { CATEGORIES, getTrip, listPeople, listTodos, rankedTypes } from "@/lib/queries";
import Header from "../../Header";
import { requireTravelUser } from "../../session";
import TripClient from "./TripClient";

export default async function TripPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireTravelUser();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const [data, people, atlas, documents, todos, typeOrder] = await Promise.all([getTrip(id), listPeople(), listAtlas(), listDocuments(id), listTodos(), rankedTypes()]);
  if (!data) notFound();
  return (
    <>
      <Header user={user} />
      <TripClient {...data} people={people} user={user} categories={CATEGORIES} typeOrder={typeOrder} calendarToken={calendarToken(id)} atlas={atlas.filter((p) => p.trip_id === id)} documents={documents} urgent={todos.filter((t) => t.urgent && t.trip_id === id)} />
    </>
  );
}
