/**
 * Account email (team invitations, email verification, password reset, "an update is waiting for your approval").
 * Sent through the SMTP account in .env.local. Customer follow-ups are never sent from here: people send those themselves.
 * Messages carry links and names only, never transcript text or CRM values.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Transporter } from "nodemailer";
import { config } from "../config";
import { logger } from "../observability/logger";

export interface OutgoingMail {
  to: string; subject: string; text: string; html?: string;
  /** Replies go to the person who sent it, not to the SalesPilot mailbox. */
  replyTo?: string;
  /** A calendar invitation, update or cancellation that mail apps show with Accept / Remove buttons. */
  calendar?: { method: "REQUEST" | "CANCEL"; content: string };
  /** Set by sendMail: the SalesPilot banner, attached to every message once the site has its public address. */
  attachments?: Array<{ filename: string; content: Buffer; contentType: string }>;
}

let testOutbox: OutgoingMail[] | null = null;
/** Tests read what would have been sent instead of sending it. */
export function captureMailForTests(): OutgoingMail[] {
  testOutbox = [];
  return testOutbox;
}

export const mailConfigured = () => Boolean(config().SMTP_HOST && config().SMTP_USER && config().SMTP_PASS);
/** True when a message would actually go somewhere: a mail server is set up, or a test is reading the outbox. */
export const mailWillSend = () => Boolean(testOutbox) || mailConfigured();

let transporter: Promise<Transporter> | undefined;
async function transport(): Promise<Transporter> {
  const c = config();
  transporter ??= import("nodemailer").then((m) => m.default.createTransport({
    host: c.SMTP_HOST, port: c.SMTP_PORT, secure: c.SMTP_PORT === 465,
    auth: { user: c.SMTP_USER, pass: c.SMTP_PASS.replace(/\s+/g, "") },
  }));
  return transporter;
}

const escape = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);

/** The one line under the banner, the same as the home page's headline. */
const TAGLINE = "Turn every client call into a CRM you can trust.";

/** The site's public address, without a trailing slash, or null when none is set. */
const siteAddress = () => config().APP_URL?.replace(/\/$/, "") || null;

/**
 * The card at the foot of every email: a light take on the "sunrise card" banner, with Beam on a yellow sun, the
 * logo and name, the one line and the site address. Built from tables and inline styles, as email needs. The pictures
 * load from the site, so they are used only when it has a public https address; elsewhere (and where images are
 * blocked) the card still reads well from its text. It says what SalesPilot is and never claims a certification.
 */
function footer(site: string | null): string {
  const images = Boolean(site?.startsWith("https://"));
  const serif = "Georgia,'Times New Roman',serif";
  const marked = (s: string) => `<span style="background:#ffe27a;border-radius:2px;padding:0 2px">${s}</span>`;
  const wordmark = `<span style="font-family:${serif};font-size:21px;font-weight:bold;color:#1c1b18;letter-spacing:-0.4px">Sales<span style="background:#ffd43b;border-radius:5px;padding:0 5px;margin-left:2px">Pilot</span></span>`;
  const mark = images
    ? `<img src="${escape(site!)}/email/logo.png" width="30" height="30" alt="" style="display:block;border:0;border-radius:8px">`
    : `<span style="display:inline-block;background:#ffd43b;color:#1c1b18;border:1.5px solid #1c1b18;border-radius:7px;padding:3px 8px;font-weight:bold;font-size:13px;font-family:Arial,sans-serif">S</span>`;
  const brand = `<table role="presentation" style="border-collapse:collapse"><tr><td style="padding:0 9px 0 0;vertical-align:middle">${mark}</td><td style="vertical-align:middle">${wordmark}</td></tr></table>`;
  const beam = images
    ? `<td style="width:104px;padding:16px 0 16px 16px;vertical-align:middle"><div style="width:100px;height:100px;border-radius:50%;background:#ffd43b;border:2px solid #1c1b18;text-align:center"><img src="${escape(site!)}/email/beam.png" width="78" height="78" alt="Beam, the SalesPilot pup, waving" style="display:inline-block;border:0;margin-top:10px"></div></td>`
    : "";
  const stamp = `<td style="width:66px;padding:14px 14px 0 0;vertical-align:top"><div style="width:62px;height:62px;border:1.5px dashed #c2410c;border-radius:50%;color:#c2410c;font-family:Arial,sans-serif;font-size:7px;font-weight:bold;letter-spacing:0.4px;line-height:1.35;text-align:center;padding-top:17px;box-sizing:border-box">BEFORE<br>&amp; AFTER<br>EVERY CALL</div></td>`;
  return `<table role="presentation" style="border-collapse:separate;width:100%;margin-top:28px;background:#fff8e3;background-image:linear-gradient(135deg,#fffcf5 0%,#fff8e3 55%,#fdefc2 100%);border:2px solid #1c1b18;border-radius:18px;box-shadow:4px 4px 0 #1c1b18"><tr>
${beam}<td style="padding:16px 12px 16px 20px;vertical-align:middle">
<p style="margin:0 0 9px"><span style="display:inline-block;background:#ffd43b;color:#1c1b18;border:1.5px solid #1c1b18;border-radius:999px;padding:1px 11px 2px;font-family:${serif};font-style:italic;font-size:13px">Woof! Beam says hi</span></p>
${site ? `<a href="${escape(site)}" style="text-decoration:none">${brand}</a>` : brand}
<p style="margin:9px 0 0;font-family:${serif};font-style:italic;font-size:15px;line-height:1.45;color:#1c1b18">Turn every ${marked("client call")} into a CRM you can ${marked("trust")}.</p>
${site ? `<p style="margin:8px 0 0;font-family:Arial,sans-serif;font-size:12px;font-weight:bold"><a href="${escape(site)}" style="color:#c2410c;text-decoration:none">${escape(site.replace(/^https?:\/\//, ""))} &rarr;</a></p>` : ""}
</td>${stamp}</tr></table>`;
}

/** A plain, readable email with one button, and optionally a table of details (when, where, who). */
export function layout(title: string, lines: string[], action?: { label: string; url: string }, details: Array<[string, string]> = []): { text: string; html: string } {
  const site = siteAddress();
  const text = [title, "", ...lines, ...(details.length ? ["", ...details.map(([k, v]) => `${k}: ${v}`)] : []), ...(action ? ["", `${action.label}: ${action.url}`] : []), "", "—", `Sent with SalesPilot · ${TAGLINE}${site ? ` · ${site}` : ""}`].join("\n");
  const rows = details.map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;color:#6b675e;font-size:13px;vertical-align:top;white-space:nowrap">${escape(k)}</td><td style="padding:6px 0;font-size:14px;white-space:pre-line">${escape(v)}</td></tr>`).join("");
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#1c1b18">
<h2 style="font-size:20px">${escape(title)}</h2>${lines.map((l) => `<p style="font-size:14px;line-height:1.5">${escape(l)}</p>`).join("")}
${rows ? `<table style="border-collapse:collapse;margin:8px 0 16px;border-top:1px solid #e6e1d6;width:100%">${rows}</table>` : ""}
${action ? `<p><a href="${escape(action.url)}" style="display:inline-block;background:#1c1b18;color:#fffcf5;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:bold">${escape(action.label)}</a></p><p style="font-size:12px;color:#6b675e">Or open: ${escape(action.url)}</p>` : ""}
${footer(site)}</div>`;
  return { text, html };
}

let banner: Promise<Buffer | null> | undefined;
let bannerFor = "";
/** The banner picture: from the project's files where they are there, otherwise from the site itself. */
async function loadBanner(site: string): Promise<Buffer | null> {
  try {
    return await readFile(join(process.cwd(), "public", "email", "banner.png"));
  } catch { /* not bundled with the server code: fetch it from the site */ }
  try {
    const response = await fetch(`${site}/email/banner.png`, { signal: AbortSignal.timeout(4000) });
    if (response.ok && response.headers.get("content-type")?.startsWith("image/png")) return Buffer.from(await response.arrayBuffer());
  } catch { /* unreachable: send without it */ }
  return null;
}

/**
 * The SalesPilot banner (public/email/banner.png, drawn by `npm run email:banner`) as an attachment. Only once the site
 * has its public https address, because the banner prints it. A missing banner never stops an email: it goes without.
 */
export async function bannerAttachment(): Promise<{ filename: string; content: Buffer; contentType: string } | null> {
  const site = siteAddress();
  if (!site?.startsWith("https://")) return null;
  if (bannerFor !== site || !banner) { bannerFor = site; banner = loadBanner(site); }
  const bytes = await banner;
  if (!bytes) { banner = undefined; return null; }
  return { filename: "salespilot.png", content: bytes, contentType: "image/png" };
}

/** Returns whether the message was handed to the mail server. Failures are logged without addresses and never thrown. */
export async function sendMail(mail: OutgoingMail, kind: string): Promise<boolean> {
  if (!testOutbox && !mailConfigured()) return false;
  const attachment = await bannerAttachment();
  if (attachment) mail = { ...mail, attachments: [attachment] };
  if (testOutbox) {
    testOutbox.push(mail);
    return true;
  }
  try {
    const c = config();
    await (await transport()).sendMail({
      from: `SalesPilot <${c.SMTP_FROM || c.SMTP_USER}>`, to: mail.to, subject: mail.subject, text: mail.text, html: mail.html,
      ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
      ...(mail.attachments ? { attachments: mail.attachments } : {}),
      ...(mail.calendar ? { icalEvent: { method: mail.calendar.method, filename: "invite.ics", content: mail.calendar.content } } : {}),
    });
    logger.info("mail.sent", { kind });
    return true;
  } catch (error) {
    logger.warn("mail.failed", { kind, code: (error as { code?: string }).code ?? "error" });
    return false;
  }
}
