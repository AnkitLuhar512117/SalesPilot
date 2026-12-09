"use client";

import { Check, Copy, ExternalLink, Mail, MessageSquareText } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorNote } from "@/components/actions";
import { api, describeError } from "@/components/client";
import { Badge, Card, when } from "@/components/ui";

interface Recipient { name: string; email: string | null; role: string | null; fromCall?: boolean }
interface Email { subject: string; body: string; origin: "groq" | "template"; edited: boolean; shortMessage: string; loggedAt: string | null; loggedByName: string | null; recipients: { to: Recipient[]; cc: Recipient[] } }

const addresses = (list: Recipient[]) => list.filter((r) => r.email).map((r) => r.email!).join(",");

function People({ label, list, hint }: { label: string; list: Recipient[]; hint: string }) {
  return (
    <div className="grid grid-cols-[2.5rem_1fr] items-start gap-2 text-sm">
      <span className="pt-1 text-xs font-bold text-ink-faint">{label}</span>
      {list.length ? (
        <span className="flex flex-wrap gap-1.5">{list.map((r) => (
          <span key={r.name + (r.email ?? "")} className="tag" title={r.email ?? "No email on record"}>{r.name}{r.role ? <span className="text-ink-faint"> · {r.role}</span> : null}{!r.email && <span className="text-warn"> · no email</span>}{r.fromCall && <span className="text-ink-faint"> · address from the call</span>}</span>
        ))}</span>
      ) : <span className="pt-1 text-xs text-ink-faint">{hint}</span>}
    </div>
  );
}

/** Follow-ups to send yourself. SalesPilot never sends email or messages; logging only records that you did. */
export function EmailEditor({ meetingId, email, canWrite }: { meetingId: string; email: Email; canWrite: boolean }) {
  const router = useRouter();
  const [tab, setTab] = useState<"email" | "message">("email");
  const [subject, setSubject] = useState(email.subject);
  const [body, setBody] = useState(email.body);
  const [message, setMessage] = useState(email.shortMessage);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => setStatus("Copied."), () => setStatus("Copy failed; select the text manually."));

  return (
    <Card title="Follow-ups" actions={<Badge tone={email.origin === "groq" ? "brand" : "neutral"}>{email.origin === "groq" ? "Drafted by SalesPilot AI — review before you send" : "Built from verified quotes"}</Badge>}>
      <div role="tablist" aria-label="Follow-up type" className="mb-4 inline-flex rounded-full border border-line bg-canvas p-1 text-sm font-semibold">
        {([["email", "Email", Mail], ["message", "Short message", MessageSquareText]] as const).map(([key, label, Icon]) => (
          <button key={key} role="tab" aria-selected={tab === key} type="button" onClick={() => { setTab(key); setStatus(null); }}
            className={`flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-1.5 transition-colors ${tab === key ? "bg-brand text-on-brand" : "text-ink-soft hover:text-ink"}`}>
            <Icon size={14} aria-hidden /> {label}
          </button>
        ))}
      </div>

      {tab === "email" ? (
        <div className="space-y-3">
          <div className="space-y-2 rounded-xl border border-line bg-canvas p-3">
            <People label="To" list={email.recipients.to} hint="No client attendee with an email. Add one to the CRM contact or the meeting plan." />
            <People label="CC" list={email.recipients.cc} hint="No colleague was in the meeting." />
          </div>
          <label className="block"><span className="label">Subject</span><input className="input" value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} /></label>
          <label className="block"><span className="label">Body</span><textarea className="input min-h-64" value={body} maxLength={6000} onChange={(e) => setBody(e.target.value)} /></label>
          <div className="flex flex-wrap items-center gap-2">
            <a className="btn-primary" target="_blank" rel="noopener noreferrer"
              href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(addresses(email.recipients.to))}&cc=${encodeURIComponent(addresses(email.recipients.cc))}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}>
              <ExternalLink size={14} aria-hidden /> Open in Gmail
            </a>
            <a className="btn-secondary" href={`mailto:${addresses(email.recipients.to)}?${new URLSearchParams({ ...(addresses(email.recipients.cc) ? { cc: addresses(email.recipients.cc) } : {}), subject, body }).toString().replace(/\+/g, "%20")}`}><Mail size={14} aria-hidden /> Other email app</a>
            <button className="btn-secondary" onClick={() => copy(`Subject: ${subject}\n\n${body}`)}><Copy size={14} aria-hidden /> Copy</button>
            {canWrite && <button className="btn-secondary" onClick={async () => { setError(null); try { await api(`meetings/${meetingId}/email`, { method: "PUT", body: { subject, body } }); setStatus("Saved."); } catch (e) { setError(describeError(e)); } }}>Save edits</button>}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <People label="To" list={email.recipients.to} hint="No client attendee recorded." />
          <label className="block"><span className="label">For a chat app or text message</span><textarea className="input min-h-36" value={message} maxLength={1000} onChange={(e) => setMessage(e.target.value)} /></label>
          <button className="btn-secondary" onClick={() => copy(message)}><Copy size={14} aria-hidden /> Copy</button>
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-line pt-4">
        {email.loggedAt ? (
          <p className="flex items-center gap-2 text-sm font-semibold text-ok"><Check size={16} aria-hidden /> Logged to the CRM by {email.loggedByName} · {when(email.loggedAt)}</p>
        ) : canWrite ? (
          <button className="btn-primary" disabled={busy} onClick={async () => {
            if (!window.confirm("Log that you sent this follow-up? A note is added to the deal’s activity. SalesPilot does not send it for you.")) return;
            setBusy(true); setError(null);
            try { await api(`meetings/${meetingId}/follow-up/log`, { body: { channel: tab } }); router.refresh(); } catch (e) { setError(describeError(e)); }
            setBusy(false);
          }}>I’ve sent it — log to CRM</button>
        ) : null}
        <span role="status" className="text-sm text-ok">{status}</span>
        <span className="ml-auto text-xs text-ink-faint">You send it from your own email. SalesPilot never sends it for you.</span>
      </div>
      <div className="mt-2"><ErrorNote message={error} /></div>
    </Card>
  );
}
