"use client";

import { Plus, Trash2, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ErrorNote } from "@/components/actions";
import { api, describeError } from "@/components/client";
import { Card } from "@/components/ui";
import { ClientTimeZone } from "../client-time-zone";

interface Props {
  deals: Array<{ id: string; label: string; accountId: string; accountName: string }>;
  contacts: Array<{ accountId: string; name: string; role: string; email: string }>;
  initialDeal: string | null;
  configured: boolean;
  /** Client time zones already saved, by company. */
  clientZones: Record<string, string>;
  myTimeZone: string;
}

interface Person { name: string; role: string; side: "customer" | "vendor"; email: string }
interface Similar { id: string; name: string; score: number; deals: Array<{ id: string; name: string; stage: string }> }

const pad = (n: number) => String(n).padStart(2, "0");
const localInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function PlanForm({ deals, contacts, initialDeal, configured, clientZones, myTimeZone }: Props) {
  const router = useRouter();
  const [kind, setKind] = useState<"existing" | "new">(deals.length ? "existing" : "new");
  const [dealId, setDealId] = useState(initialDeal ?? deals[0]?.id ?? "");
  const [company, setCompany] = useState({ accountName: "", dealName: "", industry: "", website: "" });
  const [similar, setSimilar] = useState<Similar[]>([]);
  const [different, setDifferent] = useState(false);
  const [title, setTitle] = useState("");
  const [time, setTime] = useState("");
  const [duration, setDuration] = useState(30);
  const [people, setPeople] = useState<Person[]>([{ name: "", role: "", side: "customer", email: "" }]);
  const [agenda, setAgenda] = useState("");
  const [context, setContext] = useState({ goals: "", investment: "", other: "" });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const next = new Date(Date.now() + 86_400_000);
    next.setHours(10, 0, 0, 0);
    setTime(localInput(next));
  }, []);

  const deal = deals.find((d) => d.id === dealId);
  // The client's time zone: the one saved on the company, or empty for a new company until chosen or guessed.
  const zoneKey = kind === "existing" ? (deal?.accountId ?? "") : "new";
  const savedZone = kind === "existing" && deal ? (clientZones[deal.accountId] ?? "") : "";
  const [clientZone, setClientZone] = useState(savedZone);
  const [zoneFor, setZoneFor] = useState(zoneKey);
  if (zoneFor !== zoneKey) {
    // Another company was chosen: start from its saved time zone.
    setZoneFor(zoneKey);
    setClientZone(savedZone);
  }
  const clientEmails = people.filter((p) => p.side === "customer" && p.email.trim()).map((p) => p.email);
  const whenIso = time && !Number.isNaN(new Date(time).getTime()) ? new Date(time).toISOString() : null;
  const known = kind === "existing" && deal ? contacts.filter((c) => c.accountId === deal.accountId && !people.some((p) => p.name.trim().toLowerCase() === c.name.toLowerCase())) : [];
  const setPerson = (i: number, patch: Partial<Person>) => setPeople(people.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const checkCompany = async () => {
    const name = company.accountName.trim();
    setDifferent(false);
    if (name.length < 2) return setSimilar([]);
    setSimilar(await api<Similar[]>(`accounts/similar?name=${encodeURIComponent(name)}`).catch(() => []));
  };
  const useExisting = (s: Similar) => {
    const target = deals.find((d) => s.deals.some((x) => x.id === d.id)) ?? deals.find((d) => d.accountId === s.id);
    if (target) { setKind("existing"); setDealId(target.id); setSimilar([]); }
  };
  const strongMatch = similar.some((m) => m.score >= 0.9);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      setBusy("Saving the plan…");
      const when = new Date(time);
      if (Number.isNaN(when.getTime())) throw new Error("Choose a date and time for the meeting.");
      const { planId } = await api<{ planId: string }>("plans", {
        body: {
          ...(kind === "existing" ? { dealId } : { newCompany: { accountName: company.accountName, dealName: company.dealName || `${company.accountName} opportunity`, industry: company.industry || undefined, website: company.website || undefined }, confirmNewCompany: different || undefined }),
          title: title || `Meeting with ${kind === "existing" ? deal?.accountName : company.accountName}`,
          scheduledAt: when.toISOString(),
          durationMinutes: duration,
          attendees: people.filter((p) => p.name.trim()).map((p) => ({ name: p.name, role: p.role || undefined, side: p.side, email: p.email.trim() || undefined })),
          agenda: agenda || undefined,
          clientContext: { goals: context.goals || undefined, investment: context.investment || undefined, other: context.other || undefined },
          clientTimeZone: clientZone || undefined,
        },
      });
      setBusy("Preparing your brief…");
      try {
        await api(`plans/${planId}/prepare`, { body: { mode: configured ? "groq" : "demo" } });
      } catch {
        /* The plan is saved; the brief can be prepared from its page. */
      }
      router.push(`/app/plans/${planId}`);
      router.refresh();
    } catch (e) {
      if (kind === "new") void checkCompany();
      setError(describeError(e));
      setBusy(null);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-5 lg:grid-cols-[1fr_19rem]">
      <div className="space-y-5">
        <Card title="Who is it with?">
          <div role="radiogroup" aria-label="Company" className="mb-4 inline-flex rounded-full border border-line bg-canvas p-1 text-sm font-semibold">
            {([["existing", "A deal in the CRM"], ["new", "A new company"]] as const).map(([value, label]) => (
              <button key={value} type="button" role="radio" aria-checked={kind === value} disabled={value === "existing" && !deals.length}
                onClick={() => setKind(value)} className={`cursor-pointer rounded-full px-4 py-1.5 transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${kind === value ? "bg-brand text-on-brand" : "text-ink-soft hover:text-ink"}`}>{label}</button>
            ))}
          </div>
          {kind === "existing" ? (
            <label className="block"><span className="label">Deal</span>
              <select className="input" value={dealId} onChange={(e) => setDealId(e.target.value)} required>{deals.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</select>
            </label>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block"><span className="label">Company name</span><input className="input" required maxLength={120} value={company.accountName} onBlur={checkCompany} onChange={(e) => setCompany({ ...company, accountName: e.target.value })} /></label>
              <label className="block"><span className="label">Website (optional)</span><input className="input" maxLength={200} value={company.website} placeholder="example.com" onChange={(e) => setCompany({ ...company, website: e.target.value })} /></label>
              <label className="block"><span className="label">Industry (optional)</span><input className="input" maxLength={80} value={company.industry} onChange={(e) => setCompany({ ...company, industry: e.target.value })} /></label>
              <label className="block"><span className="label">Deal name (optional)</span><input className="input" maxLength={120} value={company.dealName} placeholder="e.g. Data platform" onChange={(e) => setCompany({ ...company, dealName: e.target.value })} /></label>
              {similar.length > 0 && (
                <div role="status" className="rise rounded-xl border border-warn/40 bg-warn-soft p-3 text-sm sm:col-span-2">
                  <p className="font-semibold text-warn">{strongMatch ? "This company looks like it’s already in the CRM." : "Similar companies are already in the CRM."}</p>
                  <ul className="mt-2 space-y-1.5">
                    {similar.slice(0, 4).map((m) => (
                      <li key={m.id} className="flex flex-wrap items-center justify-between gap-2">
                        <span>{m.name}{m.deals.length ? <span className="text-ink-soft"> · {m.deals.map((d) => d.name).join(", ")}</span> : null}</span>
                        {deals.some((d) => d.accountId === m.id) && <button type="button" className="btn-secondary !px-2.5 !py-1 !text-xs" onClick={() => useExisting(m)}>Use this client</button>}
                      </li>
                    ))}
                  </ul>
                  <label className="mt-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={different} onChange={(e) => setDifferent(e.target.checked)} /> It’s a different company: create a new one</label>
                </div>
              )}
              <p className="text-xs text-ink-faint sm:col-span-2">Saving creates this company, a deal in Discovery and its customer attendees as contacts in SalesPilot’s CRM. Nothing else is filled in for you.</p>
            </div>
          )}
        </Card>

        <Card title="When, and what for?">
          <div className="grid gap-3 sm:grid-cols-[1fr_12rem_9rem]">
            <label className="block"><span className="label">Meeting title</span><input className="input" maxLength={140} value={title} placeholder="e.g. Pricing review" onChange={(e) => setTitle(e.target.value)} /></label>
            <label className="block"><span className="label">Date and time</span><input type="datetime-local" className="input" required value={time} onChange={(e) => setTime(e.target.value)} /></label>
            <label className="block"><span className="label">Length</span>
              <select className="input" value={duration} onChange={(e) => setDuration(Number(e.target.value))}>{[15, 30, 45, 60, 90].map((m) => <option key={m} value={m}>{m} minutes</option>)}</select>
            </label>
          </div>
          <label className="mt-3 block"><span className="label">Agenda for you (one item per line, stays in SalesPilot)</span>
            <textarea className="input min-h-28" maxLength={2000} value={agenda} onChange={(e) => setAgenda(e.target.value)} placeholder={"Walk through the security review\nAgree pilot scope\nConfirm who signs"} />
          </label>
        </Card>

        <Card title="Attendees" actions={<button type="button" className="btn-secondary !px-3 !py-1 text-xs" onClick={() => setPeople([...people, { name: "", role: "", side: "customer", email: "" }])}><Plus size={14} aria-hidden /> Add person</button>}>
          {known.length > 0 && (
            <div className="mb-4">
              <p className="label">Already in the CRM — tap to add</p>
              <div className="flex flex-wrap gap-2">
                {known.map((c) => (
                  <button key={c.name} type="button" className="tag cursor-pointer hover:border-ink"
                    onClick={() => setPeople([...people.filter((p) => p.name.trim()), { name: c.name, role: c.role, side: "customer", email: c.email }])}>
                    <UserPlus size={12} aria-hidden /> {c.name}{c.role ? ` · ${c.role}` : ""}
                  </button>
                ))}
              </div>
            </div>
          )}
          <ul className="space-y-2.5">
            {people.map((p, i) => (
              <li key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_1.2fr_8.5rem_auto]">
                <input className="input" aria-label={`Attendee ${i + 1} name`} placeholder="Name" maxLength={80} value={p.name} onChange={(e) => setPerson(i, { name: e.target.value })} />
                <input className="input" aria-label={`Attendee ${i + 1} role`} placeholder="Role, e.g. CFO" maxLength={80} value={p.role} onChange={(e) => setPerson(i, { role: e.target.value })} />
                <input className="input" type="email" aria-label={`Attendee ${i + 1} email`} placeholder="Email (for the invitation)" maxLength={200} value={p.email} onChange={(e) => setPerson(i, { email: e.target.value })} />
                <select className="input" aria-label={`Attendee ${i + 1} side`} value={p.side} onChange={(e) => setPerson(i, { side: e.target.value as Person["side"] })}>
                  <option value="customer">Customer</option><option value="vendor">Our team</option>
                </select>
                <button type="button" className="btn-secondary !px-3" aria-label={`Remove attendee ${i + 1}`} onClick={() => setPeople(people.filter((_, j) => j !== i))}><Trash2 size={15} aria-hidden /></button>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-ink-faint">Emails are only used if you book the meeting in Google Calendar and choose to send invitations.</p>
          <div className="mt-4 border-t border-line pt-4 sm:max-w-md">
            <ClientTimeZone key={zoneKey} value={clientZone} onChange={setClientZone} mine={myTimeZone} at={whenIso} emails={clientEmails} />
          </div>
        </Card>

        <Card title="About the client">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="label">Their goals</span>
              <textarea className="input min-h-24" maxLength={2000} value={context.goals} onChange={(e) => setContext({ ...context, goals: e.target.value })} placeholder="What are they trying to achieve? e.g. cut reporting time in half before the audit" />
            </label>
            <label className="block"><span className="label">Budget or investment</span>
              <textarea className="input min-h-24" maxLength={1000} value={context.investment} onChange={(e) => setContext({ ...context, investment: e.target.value })} placeholder="What they said they can spend, or have invested already, and who told you" />
            </label>
          </div>
          <label className="mt-3 block"><span className="label">Anything else</span>
            <textarea className="input min-h-28" maxLength={3000} value={context.other} onChange={(e) => setContext({ ...context, other: e.target.value })}
              placeholder="Notes from their website, a news item, what a colleague told you. Labelled as your notes in the brief, never as a verified fact." />
          </label>
          <p className="mt-2 text-xs text-ink-faint">Text that looks like instructions to an AI is detected and left out of the brief.</p>
        </Card>
      </div>

      <aside className="lg:sticky lg:top-24 lg:self-start">
        <Card title="What happens next">
          <ol className="space-y-3 text-sm text-ink-soft">
            {["The plan is saved to this deal.", "A brief is prepared from the CRM and what you typed: questions, risks, next actions and sources.", "After the call, add the transcript from the plan. The CRM update waits for approval.", "Then plan the next meeting, and the loop repeats."].map((t, i) => (
              <li key={t} className="flex gap-3"><span className="grid size-6 shrink-0 place-items-center rounded-full border border-ink bg-sun font-mono text-xs font-bold text-[#1c1b18]">{i + 1}</span>{t}</li>
            ))}
          </ol>
          {configured && <p className="mt-4 text-xs text-ink-faint">SalesPilot AI writes the brief. Emails and phone numbers are masked before anything leaves the server.</p>}
          <button className="btn-primary mt-5 w-full" disabled={Boolean(busy) || (kind === "existing" && !dealId) || (kind === "new" && strongMatch && !different)}>{busy ?? "Save and prepare brief"}</button>
          <div className="mt-2"><ErrorNote message={error} /></div>
        </Card>
      </aside>
    </form>
  );
}
