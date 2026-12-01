import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ADMIN_COOKIE, TRAVEL_COOKIE, verifyAdminToken, verifySessionToken } from "@/lib/auth";

/** The signed-in username; sends anyone else to the login page. */
export async function requireTravelUser(): Promise<string> {
  const store = await cookies();
  const user = verifySessionToken(store.get(TRAVEL_COOKIE)?.value);
  if (!user) redirect("/login");
  return user;
}

/** The signed-in username and whether they've unlocked hidden trips with the admin passphrase. */
export async function requireTravelSession(): Promise<{ user: string; admin: boolean }> {
  const user = await requireTravelUser();
  const store = await cookies();
  return { user, admin: verifyAdminToken(user, store.get(ADMIN_COOKIE)?.value) };
}
