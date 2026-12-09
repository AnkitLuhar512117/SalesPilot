"use client";

import { CalendarArrowDown, CalendarClock, CheckCircle2, Pencil, Plus, Printer, RefreshCw, Sparkles, Trash2, Video, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ErrorNote } from "@/components/actions";
import { api, describeError } from "@/components/client";
import { ClientTimeZone } from "../client-time-zone";

export function PrepareButton({ planId, configured, refresh }: { planId: string; configured: boolean; refresh: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <button className={refresh ? "btn-secondary w-full" : "btn-primary w-full"} disabled={busy} onClick={async () => {
        setBusy(true);
        setError(null);
        try {
          await api(`plans/${planId}/prepare`, { body: { mode: configured ? "groq" : "demo" } });
          router.refresh();
        } catch (e) {
          setError(describeError(e));
        }
        setBusy(false);
      }}>
        {refresh ? <RefreshCw size={15} aria-hidden /> : <Sparkles size={15} aria-hidden />} {busy ? "Preparing…" : refresh ? "Refresh the brief" : "Prepare the brief"}
      </button>
      <div className="mt-2"><ErrorNote message={error} /></div>
    </div>
  );
}

export function PrintButton() {
  return <button type="button" className="btn-secondary" onClick={() => window.print()}><Printer size={15} aria-hidden /> Print</button>;
}

interface Attendee { name: string; role: string | null; side: "customer" | "vendor"; email: string | null }
interface CheckResult { check: { ready: boolean; problems: string[]; warnings: string[]; invitees: number }; calendar: { available: boolean; connected: boolean; email: string | null; needsReconnect: boolean } }

export function IcsButton({ planId }: { planId: string }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="block">
      <button type="button" className="btn-secondary w-full" onClick={async () => {
        setError(null);
        try {
          const file = await api<{ filename: string; body: string }>(`plans/${planId}/ics`);
          const url = URL.createObjectURL(new Blob([file.body], { type: "text/calendar" }));
          const a = Object.assign(document.createElement("a"), { href: url, download: file.filename });
          a.click();
          URL.revokeObjectURL(url);
        } catch (e) {
          setError(describeError(e));
        }
      }}><CalendarArrowDown size={15} aria-hidden /> Download calendar file (.ics)</button>
      <ErrorNote message={error} />
    </span>
  );
}

/** Booking in Google Calendar is two steps: check what would happen, then confirm. Nothing is sent before that. */
export function BookingPanel({ planId, booked, meetLink, calendarLink, invitesSentAt, bookedByName, canWrite, isDemo }: {
  planId: string; booked: boolean; meetLink: string | null; calendarLink: string | null; invitesSentAt: string | null; bookedByName: string | null; canWrite: boolean; isDemo: boolean;
}) {
  const router = useRouter();
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [send, setSend] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set when a draft was confirmed but booking it failed: kept for this browser tab only.
  const [failedNote, setFailedNote] = useState<string | null>(null);
  useEffect(() => {
    const key = `sp-book-${planId}`;
    if (booked) window.sessionStorage.removeItem(key);
    else setFailedNote(window.sessionStorage.getItem(key));
  }, [planId, booked]);
  if (booked) {
    return (
      <div className="space-y-2.5 text-sm">
        <p className="flex items-center gap-2 font-semibold text-ok"><CheckCircle2 size={16} aria-hidden /> In Google Calendar{bookedByName ? ` (booked by ${bookedByName})` : ""}</p>
        <p className="text-xs text-ink-soft">{invitesSentAt ? "Google emailed the invitations." : "No invitations were sent."}</p>
        {meetLink && <a href={meetLink} target="_blank" rel="noopener noreferrer" className="btn-primary w-full"><Video size={15} aria-hidden /> Join Google Meet</a>}
        {calendarLink && <a href={calendarLink} target="_blank" rel="noopener noreferrer" className="btn-secondary w-full">Open in Google Calendar</a>}
      </div>
    );
  }
  if (!canWrite) return <IcsButton planId={planId} />;
  if (isDemo) return <div className="space-y-2.5 text-sm"><p className="text-xs text-ink-soft">Booking with Google Meet needs an account: guest workspaces can’t connect a calendar.</p><IcsButton planId={planId} /></div>;
  const load = async () => {
    setBusy(true);
    setError(null);
    try {
      setCheck(await api<CheckResult>(`plans/${planId}/booking`));
    } catch (e) {
      setError(describeError(e));
    }
    setBusy(false);
  };
  const book = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`plans/${planId}/book`, { body: { sendInvites: send } });
      setCheck(null);
      router.refresh();
    } catch (e) {
      setError(describeError(e));
    }
    setBusy(false);
  };
  return (
    <div className="space-y-2.5 text-sm">
      {failedNote && <p role="status" className="text-xs text-bad">{failedNote}</p>}
      {!check ? (
        <button className="btn-secondary w-full" disabled={busy} onClick={load}><Video size={15} aria-hidden /> {busy ? "Checking…" : "Book with Google Meet"}</button>
      ) : !check.calendar.available ? (
        <p className="text-ink-soft">Google Calendar isn’t set up on this site. Use the calendar file instead.</p>
      ) : !check.calendar.connected ? (
        <div className="space-y-2">
          <p className="text-ink-soft">{check.calendar.needsReconnect ? "Your Google Calendar connection has expired." : "Connect your Google Calendar first. Meetings are booked from your own account."}</p>
          <a href={`/api/google/calendar/connect?returnTo=${encodeURIComponent(`/app/plans/${planId}`)}`} className="btn-primary w-full">{check.calendar.needsReconnect ? "Reconnect" : "Connect"} Google Calendar</a>
        </div>
      ) : (
        <div className="rise space-y-2.5 rounded-xl border border-line bg-canvas p-3">
          <p className="font-semibold">Book in {check.calendar.email ?? "your Google Calendar"}?</p>
          {check.check.problems.map((p) => <p key={p} className="text-bad">{p}</p>)}
          {check.check.warnings.map((w) => <p key={w} className="text-xs text-warn">{w}</p>)}
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={send} onChange={(e) => setSend(e.target.checked)} disabled={!check.check.invitees} />
            <span>Email invitations to {check.check.invitees} attendee{check.check.invitees === 1 ? "" : "s"}<span className="block text-xs text-ink-faint">Google sends them from your account, with the Meet link. They see the title, time and agenda only.</span></span>
          </label>
          <div className="flex gap-2">
            <button className="btn-primary flex-1" disabled={busy || !check.check.ready} onClick={book}>{busy ? "Booking…" : send ? "Book and send" : "Book"}</button>
            <button className="btn-secondary" disabled={busy} onClick={() => setCheck(null)}>Back</button>
          </div>
        </div>
      )}
      <IcsButton planId={planId} />
      <ErrorNote message={error} />
    </div>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");
const toLocalInput = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };

interface CalendarStatus { available: boolean; connected: boolean; email: string | null; needsReconnect: boolean }

export function EditPlan({ plan, booked, draft, calendar = null, myTimeZone }: { plan: { id: string; title: string; scheduledAt: string; durationMinutes: number; agenda: string | null; purpose: string | null; attendees: Attendee[]; clientTimeZone: string | null }; booked: boolean; draft: boolean; calendar?: CalendarStatus | null; myTimeZone: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(draft);
  const [title, setTitle] = useState(plan.title);
  const [time, setTime] = useState("");
  const [duration, setDuration] = useState(plan.durationMinutes);
  const [agenda, setAgenda] = useState(plan.agenda ?? "");
  const [people, setPeople] = useState(plan.attendees.map((a) => ({ ...a, role: a.role ?? "", email: a.email ?? "" })));
  const [notify, setNotify] = useState(true);
  const [bookNow, setBookNow] = useState(true);
  const [clientZone, setClientZone] = useState(plan.clientTimeZone ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setTime(toLocalInput(plan.scheduledAt)), [plan.scheduledAt]);
  // Confirming a draft can also book it in Google Calendar with a Meet link and email the invitations: one click, said on the button.
  const canBook = Boolean(draft && !booked && calendar?.available && calendar.connected);
  const invitees = people.filter((p) => p.name.trim() && p.email.trim()).length;
  const when = time ? new Date(time) : null;
  const inPast = Boolean(when && !Number.isNaN(when.getTime()) && when.getTime() <= Date.now());
  const noInvite = people.filter((p) => p.name.trim() && p.side === "customer" && !p.email.trim()).map((p) => p.name.trim());
  const blocked = inPast ? "The time is in the past, so it can’t be booked. Choose a new time." : !invitees ? "Add at least one email address to send invitations." : null;
  const booking = canBook && bookNow && !blocked;
  const save = async (confirm: boolean) => {
    setBusy(true);
    setError(null);
    let confirmed = false;
    try {
      const when = new Date(time);
      if (Number.isNaN(when.getTime())) throw new Error("Choose a date and time.");
      await api(`plans/${plan.id}`, { method: "PATCH", body: {
        title, scheduledAt: when.toISOString(), durationMinutes: duration, agenda,
        attendees: people.filter((p) => p.name.trim()).map((p) => ({ name: p.name, role: p.role || undefined, side: p.side, email: p.email.trim() || undefined })),
        ...(confirm ? { confirm: true } : {}), ...(booked ? { notifyAttendees: notify } : {}),
        ...(clientZone !== (plan.clientTimeZone ?? "") ? { clientTimeZone: clientZone } : {}),
      } });
      confirmed = confirm;
      if (confirm && booking) await api(`plans/${plan.id}/book`, { body: { sendInvites: true } });
      setOpen(false);
      router.refresh();
    } catch (e) {
      if (confirmed) {
        // The meeting is confirmed; only the booking failed. Say so on the page that comes next, where it can be retried.
        window.sessionStorage.setItem(`sp-book-${plan.id}`, `The meeting is confirmed, but it wasn’t booked in Google Calendar and no invitation was sent: ${describeError(e)}`);
        setOpen(false);
        router.refresh();
      } else {
        setError(describeError(e));
      }
    }
    setBusy(false);
  };
  if (!open) return <button className="btn-secondary" onClick={() => setOpen(true)}><Pencil size={15} aria-hidden /> Edit details</button>;
  return (
    <div className="rise space-y-3 rounded-2xl border border-line bg-surface p-4 text-sm">
      {draft && <p className="rounded-lg bg-sun/40 px-3 py-2">SalesPilot drafted this meeting from the last call. Check the time, people and agenda, then confirm it.</p>}
      <div className="grid gap-3 sm:grid-cols-[1fr_12rem_8rem]">
        <label className="block"><span className="label">Title</span><input className="input" maxLength={140} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="block"><span className="label">Date and time</span><input type="datetime-local" className="input" value={time} onChange={(e) => setTime(e.target.value)} /></label>
        <label className="block"><span className="label">Length</span><select className="input" value={duration} onChange={(e) => setDuration(Number(e.target.value))}>{[15, 30, 45, 60, 90].map((m) => <option key={m} value={m}>{m} min</option>)}</select></label>
      </div>
      <label className="block"><span className="label">Agenda for you (one item per line, stays in SalesPilot)</span><textarea className="input min-h-28" maxLength={2000} value={agenda} onChange={(e) => setAgenda(e.target.value)} /></label>
      <div>
        <p className="label">Attendees</p>
        <ul className="space-y-2">
          {people.map((p, i) => (
            <li key={i} className="grid gap-2 sm:grid-cols-[1fr_1.2fr_8rem_auto]">
              <input className="input" aria-label={`Attendee ${i + 1} name`} value={p.name} maxLength={80} onChange={(e) => setPeople(people.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
              <input className="input" type="email" aria-label={`Attendee ${i + 1} email`} placeholder="Email" value={p.email} maxLength={200} onChange={(e) => setPeople(people.map((x, j) => (j === i ? { ...x, email: e.target.value } : x)))} />
              <select className="input" aria-label={`Attendee ${i + 1} side`} value={p.side} onChange={(e) => setPeople(people.map((x, j) => (j === i ? { ...x, side: e.target.value as Attendee["side"] } : x)))}><option value="customer">Customer</option><option value="vendor">Our team</option></select>
              <button type="button" className="btn-secondary !px-3" aria-label={`Remove attendee ${i + 1}`} onClick={() => setPeople(people.filter((_, j) => j !== i))}><Trash2 size={15} aria-hidden /></button>
            </li>
          ))}
        </ul>
        <button type="button" className="btn-secondary mt-2 !px-3 !py-1 text-xs" onClick={() => setPeople([...people, { name: "", role: "", side: "customer", email: "" }])}><Plus size={14} aria-hidden /> Add person</button>
      </div>
      <div className="sm:max-w-md">
        <ClientTimeZone value={clientZone} onChange={setClientZone} mine={myTimeZone} at={when && !Number.isNaN(when.getTime()) ? when.toISOString() : null}
          emails={people.filter((p) => p.side === "customer" && p.email.trim()).map((p) => p.email)} />
      </div>
      {booked && <label className="flex items-center gap-2"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Tell attendees about the change (Google emails them)</label>}
      {canBook && (
        <div>
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={bookNow && !blocked} disabled={Boolean(blocked)} onChange={(e) => setBookNow(e.target.checked)} />
            <span>When I confirm, book it in {calendar?.email ?? "my Google Calendar"} with a Google Meet link and email the invitations to {invitees} attendee{invitees === 1 ? "" : "s"}
              <span className="block text-xs text-ink-faint">Google sends them from your account, with the Meet link. They see the title, time and agenda only.</span>
            </span>
          </label>
          {blocked && <p className="mt-1 pl-6 text-xs text-warn">{blocked}</p>}
          {!blocked && noInvite.length > 0 && <p className="mt-1 pl-6 text-xs text-warn">No email for {noInvite.join(", ")}, so they won’t get an invitation.</p>}
        </div>
      )}
      {draft && !booked && calendar?.available && !calendar.connected && (
        <p className="text-xs text-ink-soft">{calendar.needsReconnect ? "Your Google Calendar connection has expired." : "Google Calendar isn’t connected."} <a className="link" href={`/api/google/calendar/connect?returnTo=${encodeURIComponent(`/app/plans/${plan.id}`)}`}>{calendar.needsReconnect ? "Reconnect" : "Connect"} it</a> to book with Google Meet and send the invitations when you confirm. Save your changes as a draft first.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {draft ? <button className="btn-primary" disabled={busy} onClick={() => save(true)}>{busy ? (booking ? "Booking…" : "Saving…") : booking ? "Confirm, book and send invitations" : "Confirm this meeting"}</button> : <button className="btn-primary" disabled={busy} onClick={() => save(false)}>{busy ? "Saving…" : "Save changes"}</button>}
        {draft && <button className="btn-secondary" disabled={busy} onClick={() => save(false)}>Save as draft</button>}
        {!draft && <button className="btn-secondary" disabled={busy} onClick={() => setOpen(false)}>Close</button>}
      </div>
      <p className="text-xs text-ink-faint">Changing the people, agenda or notes clears the brief so it can be prepared again from the new details.</p>
      <ErrorNote message={error} />
    </div>
  );
}

interface ChangeResult { calendarUpdated: boolean; mail: { emailed: number; withoutEmail: string[]; mailConfigured: boolean } | null }

/** What happened after a move or a cancellation, in words: who was told and who wasn't. */
function told(r: ChangeResult, notify: boolean, booked: boolean, kind: "moved" | "cancelled"): string {
  if (!notify) return "Nobody was emailed.";
  if (booked) return "Google Calendar was updated and Google emailed the attendees.";
  if (!r.mail) return "";
  if (!r.mail.mailConfigured) return "Email isn’t set up on this site, so nobody was emailed. Download the calendar file and send it yourself.";
  const missing = r.mail.withoutEmail.length ? ` ${r.mail.withoutEmail.join(", ")} ${r.mail.withoutEmail.length === 1 ? "has" : "have"} no email address, so tell them yourself.` : "";
  return `${r.mail.emailed} attendee${r.mail.emailed === 1 ? "" : "s"} emailed with a calendar ${kind === "moved" ? "update" : "cancellation"}.${missing}`;
}

function NotifyBox({ notify, setNotify, booked, attendees, me }: { notify: boolean; setNotify: (v: boolean) => void; booked: boolean; attendees: Attendee[]; me: string }) {
  const withEmail = attendees.filter((a) => a.email);
  // The organiser doesn't need telling.
  const without = attendees.filter((a) => !a.email && a.name !== me);
  return (
    <div>
      <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={notify} disabled={!withEmail.length} onChange={(e) => setNotify(e.target.checked)} />
        <span>{withEmail.length ? `Email the ${withEmail.length} attendee${withEmail.length === 1 ? "" : "s"} with an email address${booked ? " (Google sends it)" : ", with a calendar update"}` : "No attendee has an email address, so nobody can be emailed"}</span>
      </label>
      {without.length > 0 && withEmail.length > 0 && <p className="mt-1 pl-6 text-xs text-ink-faint">No email for {without.map((a) => a.name).join(", ")}: tell them yourself.</p>}
    </div>
  );
}

/** Moves the meeting to a new time, with an optional reason that attendees see. */
export function ReschedulePlan({ plan, booked, me }: { plan: { id: string; scheduledAt: string; durationMinutes: number; attendees: Attendee[] }; booked: boolean; me: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [time, setTime] = useState("");
  const [duration, setDuration] = useState(plan.durationMinutes);
  const [reason, setReason] = useState("");
  const [notify, setNotify] = useState(plan.attendees.some((a) => a.email));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => setTime(toLocalInput(plan.scheduledAt)), [plan.scheduledAt]);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const when = new Date(time);
      if (Number.isNaN(when.getTime())) throw new Error("Choose a new date and time.");
      const r = await api<ChangeResult>(`plans/${plan.id}/reschedule`, { body: { scheduledAt: when.toISOString(), durationMinutes: duration, reason: reason.trim() || undefined, notifyAttendees: notify } });
      setDone(`Moved. ${told(r, notify, booked, "moved")}`);
      setOpen(false);
      router.refresh();
    } catch (e) {
      setError(describeError(e));
    }
    setBusy(false);
  };
  if (!open) return (
    <span className="inline-flex flex-col items-start gap-1">
      <button className="btn-secondary" onClick={() => { setOpen(true); setDone(null); }}><CalendarClock size={15} aria-hidden /> Reschedule</button>
      {done && <span role="status" className="max-w-xs text-xs text-ok">{done}</span>}
    </span>
  );
  return (
    <div className="rise w-full space-y-3 rounded-2xl border border-line bg-surface p-4 text-sm sm:w-[28rem]">
      <p className="font-semibold">Move this meeting</p>
      <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
        <label className="block"><span className="label">New date and time</span><input type="datetime-local" className="input" value={time} onChange={(e) => setTime(e.target.value)} /></label>
        <label className="block"><span className="label">Length</span><select className="input" value={duration} onChange={(e) => setDuration(Number(e.target.value))}>{[15, 30, 45, 60, 90].map((m) => <option key={m} value={m}>{m} min</option>)}</select></label>
      </div>
      <label className="block"><span className="label">Reason (optional, attendees see it)</span><input className="input" maxLength={300} value={reason} placeholder="e.g. Rhea is travelling that week" onChange={(e) => setReason(e.target.value)} /></label>
      <NotifyBox notify={notify} setNotify={setNotify} booked={booked} attendees={plan.attendees} me={me} />
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={busy} onClick={save}>{busy ? "Moving…" : "Move meeting"}</button>
        <button className="btn-secondary" disabled={busy} onClick={() => setOpen(false)}>Close</button>
      </div>
      <ErrorNote message={error} />
    </div>
  );
}

export function CancelPlan({ plan, booked, me }: { plan: { id: string; attendees: Attendee[] }; booked: boolean; me: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [notify, setNotify] = useState(plan.attendees.some((a) => a.email));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) return <button className="btn-secondary" onClick={() => setOpen(true)}><X size={15} aria-hidden /> Cancel meeting</button>;
  return (
    <div className="rise w-full space-y-3 rounded-2xl border border-bad/40 bg-surface p-4 text-sm sm:w-[28rem]">
      <p className="font-semibold">Cancel this meeting?</p>
      <p className="text-ink-soft">{booked ? "It is also removed from Google Calendar." : "It stays in SalesPilot, marked as cancelled."} This can’t be undone; plan a new meeting if it’s back on.</p>
      <label className="block"><span className="label">Reason (optional, attendees see it)</span><input className="input" maxLength={300} value={reason} placeholder="e.g. Budget review moved to next quarter" onChange={(e) => setReason(e.target.value)} /></label>
      <NotifyBox notify={notify} setNotify={setNotify} booked={booked} attendees={plan.attendees} me={me} />
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary !bg-bad !border-bad" disabled={busy} onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const r = await api<ChangeResult>(`plans/${plan.id}/cancel`, { body: { notifyAttendees: notify, reason: reason.trim() || undefined } });
            window.sessionStorage.setItem(`sp-cancel-${plan.id}`, told(r, notify, booked, "cancelled"));
            router.refresh();
          } catch (e) {
            setError(describeError(e));
          }
          setBusy(false);
        }}>{busy ? "Cancelling…" : "Cancel meeting"}</button>
        <button className="btn-secondary" disabled={busy} onClick={() => setOpen(false)}>Keep it</button>
      </div>
      <ErrorNote message={error} />
    </div>
  );
}

/** After a cancellation, says who was told; the note is kept for this browser tab only. */
export function CancelledNote({ planId }: { planId: string }) {
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => setNote(window.sessionStorage.getItem(`sp-cancel-${planId}`)), [planId]);
  return note ? <p role="status" className="mt-2 text-xs text-ink-soft">{note}</p> : null;
}
