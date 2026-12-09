import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { clientIpHash, SESSION_COOKIE } from "@/lib/api/http";
import { resolveSession } from "@/lib/auth/service";
import { calendarAvailable, startCalendarConnect } from "@/lib/integrations/google-calendar";
import { appOrigin, cookieOptions, HANDSHAKE_COOKIE, redirectUri, safeReturn, withParam } from "../../../auth/google/shared";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const returnTo = safeReturn(new URL(request.url).searchParams.get("returnTo"));
  const ctx = await resolveSession((await cookies()).get(SESSION_COOKIE)?.value ?? "", clientIpHash(await headers())).catch(() => null);
  if (!ctx) return NextResponse.redirect(`${appOrigin(request)}/login`);
  if (!calendarAvailable() || ctx.isDemo) return NextResponse.redirect(`${appOrigin(request)}${withParam(returnTo, "calendar", ctx.isDemo ? "guest" : "unavailable")}`);
  const { url, handshake } = startCalendarConnect(ctx, redirectUri(request), returnTo);
  const response = NextResponse.redirect(url);
  response.cookies.set(HANDSHAKE_COOKIE, JSON.stringify(handshake), { ...cookieOptions(request), maxAge: 600 });
  return response;
}
