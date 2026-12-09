/**
 * Account email (team invitations, email verification, password reset, "an update is waiting for your approval").
 * Sent through the SMTP account in .env.local. Customer follow-ups are never sent from here: people send those themselves.
 * Messages carry links and names only, never transcript text or CRM values.
 */
import type { SendMailOptions, Transporter } from "nodemailer";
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

/** The one line in the footer card, the same as the home page's headline. */
const TAGLINE = "Turn every client call into a CRM you can trust.";

/** The site's public address, without a trailing slash, or null when none is set. */
const siteAddress = () => config().APP_URL?.replace(/\/$/, "") || null;

/**
 * The foot of every email. Where the site has its public https address, it is the SalesPilot banner
 * (public/email/banner.png: Beam on a rayed yellow sun, the logo and name, the one line and the site address), shown
 * as a picture loaded from the site and linked to it. It is never attached to the email. Elsewhere it is a text card in
 * the same colours. It says what SalesPilot is and never claims a certification.
 */
function footer(site: string | null): string {
  if (site?.startsWith("https://")) {
    const address = site.replace(/^https:\/\//, "");
    return `<p style="margin:28px 0 0"><a href="${escape(site)}" style="text-decoration:none"><img src="${escape(site)}/email/banner.png" width="520" height="150" alt="SalesPilot: ${escape(TAGLINE)} ${escape(address)}" style="display:block;width:100%;max-width:520px;height:auto;border:0;font-family:Georgia,'Times New Roman',serif;font-size:15px;color:#1c1b18"></a></p>`;
  }
  const serif = "Georgia,'Times New Roman',serif";
  const marked = (s: string) => `<span style="background:#ffe27a;border-radius:2px;padding:0 2px">${s}</span>`;
  const brand = `<span style="display:inline-block;background:#ffd43b;color:#1c1b18;border:1.5px solid #1c1b18;border-radius:7px;padding:3px 8px;font-weight:bold;font-size:13px;font-family:Arial,sans-serif">S</span> <span style="font-family:${serif};font-size:21px;font-weight:bold;color:#1c1b18;letter-spacing:-0.4px">Sales<span style="background:#ffd43b;border-radius:5px;padding:0 5px;margin-left:2px">Pilot</span></span>`;
  return `<table role="presentation" style="border-collapse:separate;width:100%;margin-top:28px;background:#fff8e3;background-image:linear-gradient(135deg,#fffcf5 0%,#fff8e3 55%,#fdefc2 100%);border:2px solid #1c1b18;border-radius:18px;box-shadow:4px 4px 0 #1c1b18"><tr><td style="padding:16px 20px">
<p style="margin:0 0 9px"><span style="display:inline-block;background:#ffd43b;color:#1c1b18;border:1.5px solid #1c1b18;border-radius:999px;padding:1px 11px 2px;font-family:${serif};font-style:italic;font-size:13px">Woof! Beam says hi</span></p>
${site ? `<a href="${escape(site)}" style="text-decoration:none">${brand}</a>` : brand}
<p style="margin:9px 0 0;font-family:${serif};font-style:italic;font-size:15px;line-height:1.45;color:#1c1b18">Turn every ${marked("client call")} into a CRM you can ${marked("trust")}.</p>
${site ? `<p style="margin:8px 0 0;font-family:Arial,sans-serif;font-size:12px;font-weight:bold"><a href="${escape(site)}" style="color:#c2410c;text-decoration:none">${escape(site.replace(/^https?:\/\//, ""))} &rarr;</a></p>` : ""}
</td></tr></table>`;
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

/**
 * What is handed to the mail server. No email carries an attachment: a calendar invitation goes inside the message
 * as a text/calendar part (mail apps show it with Accept / Remove), not as an .ics file. Nodemailer's own `icalEvent`
 * option is not used because it adds the same event a second time as an attachment.
 */
export function transportMessage(mail: OutgoingMail, from: string): SendMailOptions {
  return {
    from, to: mail.to, subject: mail.subject, text: mail.text, html: mail.html,
    ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
    ...(mail.calendar ? { alternatives: [{ contentType: `text/calendar; charset=utf-8; method=${mail.calendar.method}`, content: mail.calendar.content }] } : {}),
  };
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
    await (await transport()).sendMail(transportMessage(mail, `SalesPilot <${c.SMTP_FROM || c.SMTP_USER}>`));
    logger.info("mail.sent", { kind });
    return true;
  } catch (error) {
    logger.warn("mail.failed", { kind, code: (error as { code?: string }).code ?? "error" });
    return false;
  }
}
