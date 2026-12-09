import { NextResponse } from "next/server";
import { config } from "@/lib/config";

export const HANDSHAKE_COOKIE = "sp_oauth";
/** Holds a first-time Google identity (signed, 15 minutes) while the person picks a workspace name and role. */
export const NEW_GOOGLE_COOKIE = "sp_google_new";

export const appOrigin = (request: Request) => config().APP_URL.replace(/\/$/, "") || new URL(request.url).origin;
export const redirectUri = (request: Request) => `${appOrigin(request)}/api/auth/google/callback`;
export const cookieOptions = (request: Request) => ({ httpOnly: true, sameSite: "lax" as const, path: "/", secure: appOrigin(request).startsWith("https:") });
export const toLogin = (request: Request, error: string) => NextResponse.redirect(`${appOrigin(request)}/login?error=${error}`);
/** Only paths inside the app are accepted as a place to return to. */
export const safeReturn = (value: string | null | undefined) => (value && /^\/app(\/[A-Za-z0-9/_-]*)?$/.test(value) ? value : "/app/settings");
export const withParam = (path: string, key: string, value: string) => `${path}${path.includes("?") ? "&" : "?"}${key}=${value}`;
