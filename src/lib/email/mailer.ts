/**
 * Account email (team invitations, email verification, password reset, "an update is waiting for your approval").
 * Sent through the SMTP account in .env.local. Customer follow-ups are never sent from here: people send those themselves.
 * Messages carry links and names only, never transcript text or CRM values.
 */
import type { Transporter } from "nodemailer";
import { config } from "../config";
import { logger } from "../observability/logger";

export interface OutgoingMail {
  to: string; subject: string; text: string; html?: string;
  /** Replies go to the person who sent it, not to the SalesPilot mailbox. */
  replyTo?: string;
  /** A calendar invitation, update or cancellation that mail apps show with Accept / Remove buttons. */
  calendar?: { method: "REQUEST" | "CANCEL"; content: string };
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

/**
 * The SalesPilot banner at the foot of every email: a dark "boarding pass" with Beam waving on the left and the logo,
 * name and one line on the right. Built from tables and inline styles, as email needs. The pictures load from the
 * site, so they are used only when the site has a public https address; elsewhere (and where images are blocked) the
 * banner still reads well from its text. It says what SalesPilot is and never claims a certification.
 */
function footer(site: string | null): string {
  const images = Boolean(site?.startsWith("https://"));
  const wordmark = `<span style="font-family:Georgia,'Times New Roman',serif;font-size:19px;font-weight:bold;color:#fffcf5;letter-spacing:-0.3px">Sales<span style="background:#ffd43b;color:#1c1b18;border-radius:4px;padding:0 4px;margin-left:1px">Pilot</span>&nbsp;AI</span>`;
  const mark = images
    ? `<img src="${escape(site!)}/email/logo.png" width="30" height="30" alt="" style="display:block;border:0;border-radius:8px">`
    : `<span style="display:inline-block;background:#ffd43b;color:#1c1b18;border-radius:7px;padding:4px 8px;font-weight:bold;font-size:13px;font-family:Arial,sans-serif">S</span>`;
  const brand = `<table role="presentation" style="border-collapse:collapse"><tr><td style="padding:0 9px 0 0;vertical-align:middle">${mark}</td><td style="vertical-align:middle">${wordmark}</td></tr></table>`;
  const beam = images
    ? `<td style="width:92px;padding:14px 0 0 14px;vertical-align:bottom"><img src="${escape(site!)}/email/beam.png" width="88" height="88" alt="Beam, the SalesPilot pup, waving" style="display:block;border:0"></td>`
    : "";
  return `<table role="presentation" style="border-collapse:separate;width:100%;margin-top:28px;background:#1c1b18;border-radius:18px;border:2px solid #1c1b18"><tr>
${beam}<td style="padding:16px 20px;vertical-align:middle;${images ? "border-left:2px dashed #4a463d;" : ""}">
<p style="margin:0 0 8px"><span style="display:inline-block;background:#ffd43b;color:#1c1b18;border-radius:999px;padding:2px 10px;font-family:Arial,sans-serif;font-size:10px;font-weight:bold;letter-spacing:1.2px;text-transform:uppercase">Woof! Beam says hi</span></p>
${site ? `<a href="${escape(site)}" style="text-decoration:none">${brand}</a>` : brand}
<p style="margin:8px 0 0;font-family:Georgia,'Times New Roman',serif;font-size:15px;line-height:1.4;color:#fffcf5">${escape(TAGLINE)}</p>
<p style="margin:6px 0 0;font-family:Arial,sans-serif;font-size:11px;color:#b9b2a3">Checked against what was said, approved by a person.</p>
${site ? `<p style="margin:6px 0 0;font-family:Arial,sans-serif;font-size:11px"><a href="${escape(site)}" style="color:#ffd43b;text-decoration:none">${escape(site.replace(/^https?:\/\//, ""))} &rarr;</a></p>` : ""}
</td></tr></table>`;
}

/** A plain, readable email with one button, and optionally a table of details (when, where, who). */
export function layout(title: string, lines: string[], action?: { label: string; url: string }, details: Array<[string, string]> = []): { text: string; html: string } {
  const site = config().APP_URL?.replace(/\/$/, "") || null;
  const text = [title, "", ...lines, ...(details.length ? ["", ...details.map(([k, v]) => `${k}: ${v}`)] : []), ...(action ? ["", `${action.label}: ${action.url}`] : []), "", "—", `Sent with SalesPilot AI · ${TAGLINE}${site ? ` · ${site}` : ""}`].join("\n");
  const rows = details.map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;color:#6b675e;font-size:13px;vertical-align:top;white-space:nowrap">${escape(k)}</td><td style="padding:6px 0;font-size:14px;white-space:pre-line">${escape(v)}</td></tr>`).join("");
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#1c1b18">
<h2 style="font-size:20px">${escape(title)}</h2>${lines.map((l) => `<p style="font-size:14px;line-height:1.5">${escape(l)}</p>`).join("")}
${rows ? `<table style="border-collapse:collapse;margin:8px 0 16px;border-top:1px solid #e6e1d6;width:100%">${rows}</table>` : ""}
${action ? `<p><a href="${escape(action.url)}" style="display:inline-block;background:#1c1b18;color:#fffcf5;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:bold">${escape(action.label)}</a></p><p style="font-size:12px;color:#6b675e">Or open: ${escape(action.url)}</p>` : ""}
${footer(site)}</div>`;
  return { text, html };
}

/** Returns whether the message was handed to the mail server. Failures are logged without addresses and never thrown. */
export async function sendMail(mail: OutgoingMail, kind: string): Promise<boolean> {
  if (testOutbox) {
    testOutbox.push(mail);
    return true;
  }
  if (!mailConfigured()) return false;
  try {
    const c = config();
    await (await transport()).sendMail({
      from: `SalesPilot <${c.SMTP_FROM || c.SMTP_USER}>`, to: mail.to, subject: mail.subject, text: mail.text, html: mail.html,
      ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
      ...(mail.calendar ? { icalEvent: { method: mail.calendar.method, filename: "invite.ics", content: mail.calendar.content } } : {}),
    });
    logger.info("mail.sent", { kind });
    return true;
  } catch (error) {
    logger.warn("mail.failed", { kind, code: (error as { code?: string }).code ?? "error" });
    return false;
  }
}
