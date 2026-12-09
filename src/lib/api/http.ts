/** Request plumbing shared by every versioned route: session, CSRF, rate limits, validation, structured errors. */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requirePermission, type AuthContext, type Permission } from "../auth/context";
import { resolveSession } from "../auth/service";
import { config } from "../config";
import { hmac } from "../crypto";
import { AppError } from "../errors";
import { logger } from "../observability/logger";
import { enforce } from "../ratelimit/service";

export const SESSION_COOKIE = "sp_session";
export const CSRF_HEADER = "x-sp-request";

export interface RouteInput {
  request: Request;
  url: URL;
  params: Record<string, string>;
  ipHash: string;
  token: string | null;
  setSession: (token: string, expiresAt: Date) => void;
  clearSession: () => void;
  /** Removes another cookie this app set (for example the first-time Google sign-in cookie). */
  clearCookie: (name: string) => void;
}

interface Base {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
}
export type Route = Base &
  (
    | { auth: false; handle: (input: RouteInput) => Promise<unknown> }
    | { auth: true; permission?: Permission; handle: (input: RouteInput & { ctx: AuthContext }) => Promise<unknown> }
  );

export function clientIpHash(headers: Headers): string {
  const forwarded = config().TRUST_PROXY ? (headers.get("x-real-ip") ?? headers.get("x-forwarded-for")?.split(",")[0]) : null;
  return hmac(`ip:${forwarded?.trim() || "local"}`).slice(0, 32);
}

export function readCookie(header: string | null, name: string): string | null {
  const match = header?.split(/;\s*/).find((c) => c.startsWith(`${name}=`));
  return match ? match.slice(name.length + 1) : null;
}

export function assertSameOrigin(request: Request): void {
  if (request.headers.get(CSRF_HEADER) !== "1") throw new AppError("forbidden", "Missing request verification header.");
  const origin = request.headers.get("origin");
  if (!origin) return;
  const host = (config().TRUST_PROXY ? request.headers.get("x-forwarded-host") : null) ?? request.headers.get("host");
  let originHost: string | null = null;
  try {
    originHost = new URL(origin).host;
  } catch {
    /* malformed origin is rejected below */
  }
  if (!originHost || originHost !== host) throw new AppError("forbidden", "Cross-origin requests are not allowed.");
}

export async function readJson<T>(request: Request, schema: z.ZodType<T>, maxBytes = 600_000): Promise<T> {
  if (!request.headers.get("content-type")?.includes("application/json")) throw new AppError("unsupported_media", "Send the request as application/json.");
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) throw new AppError("payload_too_large", "The request body is too large.");
  const text = await request.text();
  if (Buffer.byteLength(text) > maxBytes) throw new AppError("payload_too_large", "The request body is too large.");
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw new AppError("bad_request", "The request body is not valid JSON.");
  }
  return parse(schema, body);
}

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new AppError("bad_request", "The request is invalid.", result.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`));
  }
  return result.data;
}

function match(pattern: string, path: string[]): Record<string, string> | null {
  const parts = pattern.split("/");
  if (parts.length !== path.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < parts.length; i++) {
    if (parts[i]!.startsWith(":")) params[parts[i]!.slice(1)] = path[i]!;
    else if (parts[i] !== path[i]) return null;
  }
  return params;
}

export async function dispatch(routes: Route[], request: Request, path: string[]): Promise<Response> {
  const requestId = randomUUID();
  const started = Date.now();
  const url = new URL(request.url);
  const cookies: string[] = [];
  const secure = url.protocol === "https:" || Boolean(process.env.VERCEL) ? "; Secure" : "";
  const respond = (status: number, body: unknown) => {
    const headers = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store", "X-Request-Id": requestId });
    for (const c of cookies) headers.append("Set-Cookie", c);
    return new Response(JSON.stringify(body), { status, headers });
  };

  try {
    let found: { route: Route; params: Record<string, string> } | null = null;
    for (const route of routes) {
      const params = route.method === request.method ? match(route.path, path) : null;
      if (params) {
        found = { route, params };
        break;
      }
    }
    if (!found) throw new AppError("not_found", "No such endpoint.");
    for (const [name, value] of Object.entries(found.params)) {
      if (name === "id") parse(z.uuid(), value);
    }
    const mutating = request.method !== "GET";
    if (mutating) assertSameOrigin(request);

    const ipHash = clientIpHash(request.headers);
    await enforce(`api:${ipHash}`, 240, 60);
    const token = readCookie(request.headers.get("cookie"), SESSION_COOKIE);
    const input: RouteInput = {
      request, url, params: found.params, ipHash, token,
      setSession: (value, expiresAt) => cookies.push(`${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Expires=${expiresAt.toUTCString()}${secure}`),
      clearSession: () => cookies.push(`${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`),
      clearCookie: (name) => cookies.push(`${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`),
    };

    let data: unknown;
    if (found.route.auth) {
      const ctx = token ? await resolveSession(token, ipHash) : null;
      if (!ctx) throw new AppError("unauthenticated", "Your session has ended. Start a demo or sign in again.");
      if (mutating) await enforce(`write:${ctx.sessionId}`, 60, 60);
      if (found.route.permission) requirePermission(ctx, found.route.permission);
      data = await found.route.handle({ ...input, ctx });
    } else data = await found.route.handle(input);

    logger.info("http.request", { requestId, method: request.method, route: found.route.path, status: 200, ms: Date.now() - started });
    return respond(200, { data: data ?? null });
  } catch (error) {
    const known = error instanceof AppError;
    const status = known ? error.status : 500;
    logger[status >= 500 ? "error" : "warn"]("http.error", {
      requestId, method: request.method, status, ms: Date.now() - started,
      code: known ? error.code : "internal_error",
      detail: known ? null : error instanceof Error ? error.message : "unknown",
    });
    return respond(status, {
      error: { code: known ? error.code : "internal_error", message: known ? error.message : "Something went wrong.", details: known ? error.details : undefined, requestId },
    });
  }
}
