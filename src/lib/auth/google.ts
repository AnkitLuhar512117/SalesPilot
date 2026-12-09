/**
 * "Continue with Google": OAuth 2.0 authorization code flow with PKCE, state and nonce.
 * The ID token is received directly from Google's token endpoint over TLS, which OpenID Connect
 * accepts in place of a signature check; its claims are still validated here.
 */
import { createHash } from "node:crypto";
import { config } from "../config";
import { randomToken } from "../crypto";
import { AppError } from "../errors";

const AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";

export const googleConfigured = () => Boolean(config().GOOGLE_CLIENT_ID && config().GOOGLE_CLIENT_SECRET);

export interface Handshake {
  state: string;
  nonce: string;
  verifier: string;
}

export interface GoogleIdentity {
  sub: string;
  email: string;
  name: string;
}

export function startGoogle(redirectUri: string): { url: string; handshake: Handshake } {
  const handshake: Handshake = { state: randomToken(), nonce: randomToken(), verifier: randomToken() + randomToken() };
  const url = new URL(AUTHORIZE);
  url.search = new URLSearchParams({
    client_id: config().GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state: handshake.state,
    nonce: handshake.nonce,
    code_challenge: createHash("sha256").update(handshake.verifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return { url: url.toString(), handshake };
}

export async function finishGoogle(code: string, redirectUri: string, handshake: Handshake, fetchImpl: typeof fetch = fetch): Promise<GoogleIdentity> {
  const failed = () => new AppError("unauthenticated", "Google sign-in could not be completed.");
  const response = await fetchImpl(TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config().GOOGLE_CLIENT_ID,
      client_secret: config().GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
      code_verifier: handshake.verifier,
    }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!response?.ok) throw failed();
  const body = (await response.json().catch(() => null)) as { id_token?: string } | null;
  let claims: Record<string, unknown>;
  try {
    claims = JSON.parse(Buffer.from(body!.id_token!.split(".")[1]!, "base64url").toString("utf8"));
  } catch {
    throw failed();
  }
  const valid =
    (claims.iss === "https://accounts.google.com" || claims.iss === "accounts.google.com") &&
    claims.aud === config().GOOGLE_CLIENT_ID &&
    claims.nonce === handshake.nonce &&
    typeof claims.exp === "number" && claims.exp * 1000 > Date.now() &&
    (claims.email_verified === true || claims.email_verified === "true") &&
    typeof claims.sub === "string" && typeof claims.email === "string";
  if (!valid) throw failed();
  const email = (claims.email as string).toLowerCase();
  const name = typeof claims.name === "string" && claims.name.trim() ? claims.name.trim().slice(0, 80) : email.split("@")[0]!;
  return { sub: claims.sub as string, email, name };
}
