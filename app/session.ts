import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ADMIN_COOKIE, isPermanentAdminToken, TRAVEL_COOKIE, verifyAdminToken, verifySessionToken } from "@/lib/auth";

/** The signed-in username; sends anyone else to the login page. */
export async function requireTravelUser(): Promise<string> {
  const store = await cookies();
  const user = verifySessionToken(store.get(TRAVEL_COOKIE)?.value);
  if (!user) redirect("/login");
  return user;
}

/** The signed-in username and whether they've unlocked hidden trips with the admin passphrase. */
export async function requireTravelSession(): Promise<{ user: string; admin: boolean; permanent: boolean }> {
  const user = await requireTravelUser();
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  const admin = verifyAdminToken(user, token);
  return { user, admin, permanent: admin && isPermanentAdminToken(token) };
}
