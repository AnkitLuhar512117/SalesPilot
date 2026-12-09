/**
 * Google Calendar + Meet for the signed-in person. SalesPilot only books, moves or cancels an event when that person
 * presses the button and confirms; Google itself emails the invitations. Refresh tokens are stored encrypted.
 * What goes into an invitation: the meeting title, time, the agenda lines and the attendees. Never notes, the brief,
 * CRM values or transcript text.
 */
import { createHash } from "node:crypto";
import { actor, recordAudit } from "../audit/service";
import type { AuthContext } from "../auth/context";
import { config } from "../config";
import { randomToken, seal, unseal } from "../crypto";
import { withTenant } from "../db/client";
import { AppError } from "../errors";
import { logger } from "../observability/logger";

const AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const REVOKE = "https://oauth2.googleapis.com/revoke";
const EVENTS = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events";

let fetchOverride: typeof fetch | undefined;
export function setGoogleFetchForTests(impl: typeof fetch | undefined) {
  fetchOverride = impl;
}
const http = (url: string, init: RequestInit) => (fetchOverride ?? fetch)(url, { ...init, signal: AbortSignal.timeout(20_000) });

export const calendarAvailable = () => Boolean(config().GOOGLE_CALENDAR_ENABLED && config().GOOGLE_CLIENT_ID && config().GOOGLE_CLIENT_SECRET);

export interface CalendarHandshake { kind: "calendar"; state: string; verifier: string; returnTo: string; sessionId: string }

export function startCalendarConnect(ctx: AuthContext, redirectUri: string, returnTo: string, loginHint?: string): { url: string; handshake: CalendarHandshake } {
  if (!calendarAvailable()) throw new AppError("conflict", "Google Calendar is not set up on this site.");
  if (ctx.isDemo) throw new AppError("forbidden", "Guest workspaces can't connect a calendar. Create an account first.");
  const handshake: CalendarHandshake = { kind: "calendar", state: randomToken(), verifier: randomToken() + randomToken(), returnTo, sessionId: ctx.sessionId };
  const url = new URL(AUTHORIZE);
  url.search = new URLSearchParams({
    client_id: config().GOOGLE_CLIENT_ID, redirect_uri: redirectUri, response_type: "code",
    scope: `openid email ${CALENDAR_SCOPE}`, access_type: "offline", prompt: "consent", include_granted_scopes: "true",
    state: handshake.state, code_challenge: createHash("sha256").update(handshake.verifier).digest("base64url"), code_challenge_method: "S256",
    ...(loginHint ? { login_hint: loginHint } : {}),
  }).toString();
  return { url: url.toString(), handshake };
}

export async function finishCalendarConnect(ctx: AuthContext, code: string, redirectUri: string, handshake: CalendarHandshake): Promise<void> {
  const response = await http(TOKEN, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: config().GOOGLE_CLIENT_ID, client_secret: config().GOOGLE_CLIENT_SECRET, redirect_uri: redirectUri, grant_type: "authorization_code", code_verifier: handshake.verifier }),
  }).catch(() => null);
  if (!response?.ok) throw new AppError("unauthenticated", "Google Calendar could not be connected.");
  const body = (await response.json().catch(() => null)) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; id_token?: string } | null;
  if (!body?.access_token || !body.scope?.includes(CALENDAR_SCOPE)) throw new AppError("forbidden", "Calendar access was not granted. Tick the calendar permission on Google’s screen to book meetings.");
  if (!body.refresh_token) throw new AppError("unauthenticated", "Google did not return a lasting permission. Remove SalesPilot at myaccount.google.com/permissions and connect again.");
  let email = "";
  try {
    email = String(JSON.parse(Buffer.from(body.id_token!.split(".")[1]!, "base64url").toString("utf8")).email ?? "");
  } catch { /* the email is informational only */ }
  await withTenant(ctx.orgId, async (q) => {
    await q.query(
      `INSERT INTO google_connections (organization_id, user_id, google_email, refresh_token_enc, access_token_enc, access_expires_at, scopes, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'connected')
       ON CONFLICT (organization_id, user_id) DO UPDATE SET google_email = EXCLUDED.google_email, refresh_token_enc = EXCLUDED.refresh_token_enc,
         access_token_enc = EXCLUDED.access_token_enc, access_expires_at = EXCLUDED.access_expires_at, scopes = EXCLUDED.scopes, status = 'connected', connected_at = now()`,
      [ctx.orgId, ctx.userId, email.toLowerCase(), seal(body.refresh_token!), seal(body.access_token!), new Date(Date.now() + (body.expires_in ?? 3600) * 1000 - 60_000).toISOString(), body.scope]);
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "calendar.connected", entityType: "user", entityId: ctx.userId });
  });
}

export interface CalendarStatus { available: boolean; connected: boolean; email: string | null; needsReconnect: boolean }

export async function calendarStatus(ctx: AuthContext): Promise<CalendarStatus> {
  if (!calendarAvailable()) return { available: false, connected: false, email: null, needsReconnect: false };
  const [row] = await withTenant(ctx.orgId, (q) => q.query<{ google_email: string; status: string }>("SELECT google_email, status FROM google_connections WHERE user_id = $1", [ctx.userId]));
  return { available: true, connected: row?.status === "connected", email: row?.google_email || null, needsReconnect: row?.status === "needs_reconnect" };
}

export async function disconnectCalendar(ctx: AuthContext): Promise<void> {
  const [row] = await withTenant(ctx.orgId, (q) => q.query<{ refresh_token_enc: string }>("DELETE FROM google_connections WHERE user_id = $1 RETURNING refresh_token_enc", [ctx.userId]));
  if (row) {
    await http(REVOKE, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: unseal(row.refresh_token_enc) }) }).catch(() => null);
    await withTenant(ctx.orgId, (q) => recordAudit(q, ctx.orgId, { ...actor(ctx), action: "calendar.disconnected", entityType: "user", entityId: ctx.userId }));
  }
}

const reconnect = () => new AppError("conflict", "Your Google Calendar connection has expired. Reconnect it in Settings (while the Google app is in testing mode this happens every 7 days).");

async function accessToken(ctx: AuthContext): Promise<string> {
  const [row] = await withTenant(ctx.orgId, (q) => q.query<{ refresh_token_enc: string; access_token_enc: string | null; access_expires_at: string | null; status: string }>(
    "SELECT refresh_token_enc, access_token_enc, access_expires_at, status FROM google_connections WHERE user_id = $1", [ctx.userId]));
  if (!row) throw new AppError("conflict", "Connect your Google Calendar first.");
  if (row.status !== "connected") throw reconnect();
  if (row.access_token_enc && row.access_expires_at && new Date(row.access_expires_at) > new Date()) return unseal(row.access_token_enc);
  const response = await http(TOKEN, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: config().GOOGLE_CLIENT_ID, client_secret: config().GOOGLE_CLIENT_SECRET, refresh_token: unseal(row.refresh_token_enc), grant_type: "refresh_token" }),
  }).catch(() => null);
  if (!response) throw new AppError("provider_error", "Google could not be reached. Try again in a moment.");
  const body = (await response.json().catch(() => null)) as { access_token?: string; expires_in?: number; error?: string } | null;
  if (!response.ok || !body?.access_token) {
    if (body?.error === "invalid_grant") {
      await withTenant(ctx.orgId, (q) => q.query("UPDATE google_connections SET status = 'needs_reconnect' WHERE user_id = $1", [ctx.userId]));
      throw reconnect();
    }
    throw new AppError("provider_error", "Google refused to refresh the calendar connection. Try again, or reconnect in Settings.");
  }
  await withTenant(ctx.orgId, (q) => q.query("UPDATE google_connections SET access_token_enc = $2, access_expires_at = $3 WHERE user_id = $1",
    [ctx.userId, seal(body.access_token!), new Date(Date.now() + (body.expires_in ?? 3600) * 1000 - 60_000).toISOString()]));
  return body.access_token;
}

export interface EventInput {
  requestId: string;
  title: string;
  startsAt: string;
  durationMinutes: number;
  /** The organiser's time zone. */
  timeZone: string;
  /** The client's time zone, when known: the event is set in it, and the invitation shows the time on both sides. */
  clientTimeZone?: string | null;
  agenda: string[];
  /** Why the meeting is held: what the invitation says. */
  purpose?: string | null;
  attendees: Array<{ name: string; email: string }>;
  sendInvites: boolean;
}

export interface BookedEvent { eventId: string; htmlLink: string | null; meetLink: string | null }

/** "Wed, 9 Dec 2026, 8:00 PM India Standard Time": the zone is written out, because short names clash (IST is India and Israel). */
export function timeIn(iso: string, timeZone: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  const zone = new Intl.DateTimeFormat("en-GB", { timeZone, timeZoneName: "long" }).formatToParts(d).find((p) => p.type === "timeZoneName")?.value ?? timeZone;
  return `${date}, ${time} ${zone}`;
}

/**
 * Why the meeting is held, in a sentence or two: the plan's purpose, or else its first two agenda points.
 * The full agenda stays in SalesPilot.
 */
export function meetingWhy(purpose: string | null | undefined, agenda: string[]): string | null {
  const text = purpose?.trim() || agenda.slice(0, 2).map((a) => a.replace(/[.\s]+$/, "").replace(/^(.)/, (c) => c.toUpperCase())).join(". ");
  if (!text) return null;
  const clipped = text.length > 280 ? `${text.slice(0, 279).trimEnd()}…` : text;
  return /[.!?…]$/.test(clipped) ? clipped : `${clipped}.`;
}

/** The text of an invitation: why we're meeting, the time for each side, and a SalesPilot line at the end. Never notes, CRM values or transcript text. */
export function inviteDescription(input: { startsAt: string; timeZone: string; clientTimeZone?: string | null; agenda: string[]; purpose?: string | null }): string {
  const zones = [input.timeZone, ...(input.clientTimeZone && input.clientTimeZone !== input.timeZone ? [input.clientTimeZone] : [])];
  const why = meetingWhy(input.purpose, input.agenda);
  const site = config().APP_URL?.replace(/\/$/, "");
  return [
    ...(why ? ["Why we’re meeting", why, ""] : []),
    "When", ...zones.map((z) => `• ${timeIn(input.startsAt, z)}`),
    "", "—", `Scheduled with SalesPilot AI${site ? ` · ${site}` : ""}`,
  ].join("\n");
}

function eventBody(input: EventInput) {
  const end = new Date(new Date(input.startsAt).getTime() + input.durationMinutes * 60_000).toISOString();
  // Set in the client's time zone when known, so a guest without a Google account reads it in their own time. Google shows
  // each Google user the time in their own calendar's time zone either way.
  const zone = input.clientTimeZone || input.timeZone;
  return {
    summary: input.title,
    description: inviteDescription(input),
    start: { dateTime: input.startsAt, timeZone: zone },
    end: { dateTime: end, timeZone: zone },
    attendees: input.attendees.map((a) => ({ email: a.email, displayName: a.name })),
    guestsCanModify: false,
    reminders: { useDefault: true },
  };
}

async function calendarCall(ctx: AuthContext, url: string, init: RequestInit): Promise<Record<string, any> | null> {
  const token = await accessToken(ctx);
  const response = await http(url, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } }).catch(() => null);
  if (!response) throw new AppError("provider_error", "Google Calendar could not be reached. Nothing was booked.");
  if (response.status === 204 || response.status === 410) return null;
  const body = (await response.json().catch(() => null)) as Record<string, any> | null;
  if (!response.ok) {
    logger.warn("calendar.error", { status: response.status });
    if (response.status === 401) throw reconnect();
    if (response.status === 403) throw new AppError("forbidden", "Google refused the calendar request. Check that the Calendar API is enabled for this Google project.");
    if (response.status === 404) throw new AppError("not_found", "The event is no longer in your Google Calendar.");
    throw new AppError("provider_error", "Google Calendar rejected the request. Nothing was changed.");
  }
  return body;
}

const meetFrom = (b: Record<string, any> | null) =>
  (b?.hangoutLink as string | undefined) ?? (b?.conferenceData?.entryPoints as Array<{ entryPointType: string; uri: string }> | undefined)?.find((e) => e.entryPointType === "video")?.uri ?? null;

export async function createEvent(ctx: AuthContext, input: EventInput): Promise<BookedEvent> {
  const body = await calendarCall(ctx, `${EVENTS}?conferenceDataVersion=1&sendUpdates=${input.sendInvites ? "all" : "none"}`, {
    method: "POST",
    body: JSON.stringify({ ...eventBody(input), conferenceData: { createRequest: { requestId: input.requestId, conferenceSolutionKey: { type: "hangoutsMeet" } } } }),
  });
  if (!body?.id) throw new AppError("provider_error", "Google Calendar did not confirm the booking.");
  return { eventId: body.id, htmlLink: body.htmlLink ?? null, meetLink: meetFrom(body) };
}

export async function updateEvent(ctx: AuthContext, eventId: string, input: EventInput): Promise<BookedEvent> {
  const body = await calendarCall(ctx, `${EVENTS}/${encodeURIComponent(eventId)}?conferenceDataVersion=1&sendUpdates=${input.sendInvites ? "all" : "none"}`, {
    method: "PATCH", body: JSON.stringify(eventBody(input)),
  });
  return { eventId, htmlLink: body?.htmlLink ?? null, meetLink: meetFrom(body) };
}

export async function cancelEvent(ctx: AuthContext, eventId: string, notify: boolean): Promise<void> {
  await calendarCall(ctx, `${EVENTS}/${encodeURIComponent(eventId)}?sendUpdates=${notify ? "all" : "none"}`, { method: "DELETE" });
}

/** A calendar file anyone can import when Google Calendar isn't connected. */
export function buildIcs(input: {
  uid: string; title: string; startsAt: string; durationMinutes: number; agenda: string[]; attendees: Array<{ name: string; email: string }>; organizer?: { name: string; email: string } | null;
  /** PUBLISH for a file to import; REQUEST for an invitation or an update; CANCEL to remove it from calendars. */
  method?: "PUBLISH" | "REQUEST" | "CANCEL"; sequence?: number; location?: string | null;
  /** The invitation text; without it the description is the agenda alone. */
  description?: string;
}): string {
  const method = input.method ?? "PUBLISH";
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  const start = new Date(input.startsAt);
  const end = new Date(start.getTime() + input.durationMinutes * 60_000);
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SalesPilot//Meeting//EN", `METHOD:${method}`, "BEGIN:VEVENT",
    `UID:${input.uid}@salespilot`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`,
    `SEQUENCE:${input.sequence ?? 0}`, `STATUS:${method === "CANCEL" ? "CANCELLED" : "CONFIRMED"}`,
    `SUMMARY:${esc(input.title)}`, ...(input.location ? [`LOCATION:${esc(input.location)}`] : []),
    ...(input.description ? [`DESCRIPTION:${esc(input.description)}`] : input.agenda.length ? [`DESCRIPTION:${esc(`Agenda\n${input.agenda.map((a) => `- ${a}`).join("\n")}`)}`] : []),
    ...(input.organizer ? [`ORGANIZER;CN=${esc(input.organizer.name)}:mailto:${input.organizer.email}`] : []),
    ...input.attendees.map((a) => `ATTENDEE;CN=${esc(a.name)};ROLE=REQ-PARTICIPANT:mailto:${a.email}`),
    "END:VEVENT", "END:VCALENDAR",
  ];
  // Lines longer than 75 octets are folded, as the iCalendar format requires.
  return lines.map((l) => l.match(/.{1,73}/g)!.join("\r\n ")).join("\r\n") + "\r\n";
}
