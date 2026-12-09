/** Session resolution for server components. */
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { redirect } from "next/navigation";
import { clientIpHash, SESSION_COOKIE } from "../api/http";
import type { AuthContext } from "../auth/context";
import { resolveSession } from "../auth/service";

/** Read once per request: the layout and the page both ask, and each lookup is a trip to the database. */
export const currentContext = cache(async (): Promise<AuthContext | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? resolveSession(token, clientIpHash(await headers())) : null;
});

export async function pageContext(): Promise<AuthContext> {
  return (await currentContext()) ?? redirect("/login");
}
