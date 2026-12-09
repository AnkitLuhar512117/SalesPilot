import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { clientIpHash, SESSION_COOKIE } from "@/lib/api/http";
import { finishGoogle, googleConfigured, type Handshake } from "@/lib/auth/google";
import { googleAccountExists, resolveSession, signInWithGoogle } from "@/lib/auth/service";
import { safeEqual, signValue } from "@/lib/crypto";
import { AppError } from "@/lib/errors";
import { finishCalendarConnect, type CalendarHandshake } from "@/lib/integrations/google-calendar";
import { logger } from "@/lib/observability/logger";
import { appOrigin, cookieOptions, HANDSHAKE_COOKIE, NEW_GOOGLE_COOKIE, redirectUri, safeReturn, toLogin, withParam } from "../shared";

export const dynamic = "force-dynamic";

type Stored = (Handshake & { kind?: undefined; invite?: string }) | CalendarHandshake;

async function calendar(request: Request, url: URL, handshake: CalendarHandshake) {
  const back = (result: string) => {
    const response = NextResponse.redirect(`${appOrigin(request)}${withParam(safeReturn(handshake.returnTo), "calendar", result)}`);
    response.cookies.delete(HANDSHAKE_COOKIE);
    return response;
  };
  const code = url.searchParams.get("code");
  if (!code) return back(url.searchParams.get("error") === "access_denied" ? "denied" : "failed");
  if (!safeEqual(handshake.state, url.searchParams.get("state") ?? "")) return back("failed");
  const jar = await cookies();
  const ctx = await resolveSession(jar.get(SESSION_COOKIE)?.value ?? "", clientIpHash(await headers())).catch(() => null);
  if (!ctx || ctx.sessionId !== handshake.sessionId) return back("failed");
  try {
    await finishCalendarConnect(ctx, code, redirectUri(request), handshake);
    return back("connected");
  } catch (error) {
    logger.warn("calendar.connect_failed", { reason: error instanceof AppError ? error.code : "unknown" });
    return back(error instanceof AppError && error.code === "forbidden" ? "scope" : "failed");
  }
}

export async function GET(request: Request) {
  if (!googleConfigured()) return toLogin(request, "google_unavailable");
  const url = new URL(request.url);
  let stored: Stored | null = null;
  try {
    stored = JSON.parse((await cookies()).get(HANDSHAKE_COOKIE)?.value ?? "null") as Stored | null;
  } catch {
    stored = null;
  }
  if (stored?.kind === "calendar") return calendar(request, url, stored);

  const code = url.searchParams.get("code");
  try {
    if (!code || !stored || !safeEqual(stored.state, url.searchParams.get("state") ?? "")) return toLogin(request, "google_failed");
    const identity = await finishGoogle(code, redirectUri(request), stored);
    if (!stored.invite && !(await googleAccountExists(identity))) {
      // First visit: ask for a workspace name and role before creating anything.
      const response = NextResponse.redirect(`${appOrigin(request)}/welcome`);
      response.cookies.set(NEW_GOOGLE_COOKIE, signValue(identity, 900), { ...cookieOptions(request), maxAge: 900 });
      response.cookies.delete(HANDSHAKE_COOKIE);
      return response;
    }
    const session = await signInWithGoogle(identity, clientIpHash(await headers()), { inviteToken: stored.invite });
    const response = NextResponse.redirect(`${appOrigin(request)}/app`);
    response.cookies.set(SESSION_COOKIE, session.token, { ...cookieOptions(request), expires: session.expiresAt });
    response.cookies.delete(HANDSHAKE_COOKIE);
    return response;
  } catch (error) {
    logger.warn("auth.google_failed", { reason: error instanceof AppError ? error.code : "unknown" });
    const reason = !(error instanceof AppError) ? "google_failed" : stored?.invite ? "invite_failed" : error.code === "conflict" ? "google_team" : error.code === "forbidden" ? "signup_closed" : "google_failed";
    return toLogin(request, reason);
  }
}
