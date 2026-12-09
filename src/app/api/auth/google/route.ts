import { NextResponse } from "next/server";
import { googleConfigured, startGoogle } from "@/lib/auth/google";
import { cookieOptions, HANDSHAKE_COOKIE, redirectUri, toLogin } from "./shared";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  if (!googleConfigured()) return toLogin(request, "google_unavailable");
  const invite = new URL(request.url).searchParams.get("invite");
  const { url, handshake } = startGoogle(redirectUri(request));
  const response = NextResponse.redirect(url);
  const stored = { ...handshake, ...(invite && /^[A-Za-z0-9_-]{20,100}$/.test(invite) ? { invite } : {}) };
  response.cookies.set(HANDSHAKE_COOKIE, JSON.stringify(stored), { ...cookieOptions(request), maxAge: 600 });
  return response;
}
