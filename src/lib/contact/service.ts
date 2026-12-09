/**
 * Public contact form. Every message is stored for the platform owner and, when email is set up, also emailed to
 * CONTACT_EMAIL (or the ADMIN_EMAILS addresses), with Reply-To set to the sender so the owner can answer directly.
 * The owner's address is never shown to the sender or returned by the API.
 */
import { config } from "../config";
import { asSystem } from "../db/client";
import { layout, sendMail } from "../email/mailer";
import { sanitizeText } from "../guardrails/input-sanitizer";
import { consume, enforce } from "../ratelimit/service";
import { AppError } from "../errors";

const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]{2,}$/;

/** Who receives contact messages: CONTACT_EMAIL, else the site owners. */
function inbox(): string[] {
  const list = (config().CONTACT_EMAIL || config().ADMIN_EMAILS).split(",").map((e) => e.trim()).filter((e) => EMAIL.test(e));
  return [...new Set(list)].slice(0, 5);
}

export async function sendContactMessage(input: { name: string; email: string; message: string; website?: string }, ipHash: string) {
  await enforce(`contact:${ipHash}`, 4, 3600);
  // Hidden field that people never see: if it is filled, accept quietly and store nothing.
  if (input.website) return { received: true };
  if (!(await consume("contact:all", 200, 86_400))) throw new AppError("rate_limited", "The contact box is full for today. Please try again tomorrow.");
  const name = sanitizeText(input.name).text.replace(/[\r\n]+/g, " ").trim().slice(0, 80);
  const email = input.email.trim().toLowerCase();
  const message = sanitizeText(input.message).text;
  await asSystem((q) => q.query("INSERT INTO contact_messages (name, email, message) VALUES ($1,$2,$3)", [name, email, message]));
  // Emailed as well, when email is set up. A failed email never loses the message: it is already stored.
  if (EMAIL.test(email)) {
    const body = layout("New message from the website", [`${name} wrote through the contact form. Reply to this email to answer them.`], undefined,
      [["From", `${name} (${email})`], ["Message", message]]);
    for (const to of inbox()) await sendMail({ to, subject: `Website message from ${name}`, ...body, replyTo: email }, "contact.message");
  }
  return { received: true };
}
