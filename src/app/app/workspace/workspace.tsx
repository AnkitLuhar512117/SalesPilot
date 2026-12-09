"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ErrorNote } from "@/components/actions";
import { api, describeError } from "@/components/client";
import { Badge, Card } from "@/components/ui";
import type { Segment, SpeakerSide } from "@/lib/domain/types";
import type { AiStatus } from "@/lib/ratelimit/service";
import type { SourceFormat } from "@/lib/transcripts/parse";

interface Props {
  deals: Array<{ id: string; label: string; accountId: string }>;
  samples: Array<{ id: string; title: string; description: string; transcript: string; dealId: string }>;
  ai: AiStatus;
  accept: string;
  maxChars: number;
  isDemo: boolean;
  plans: PlanOption[];
  initialPlan: string | null;
  /** Largest recording accepted for transcription, in bytes; 0 when transcription is unavailable. */
  audioMax: number;
}

export interface PlanOption { id: string; label: string; title: string; dealId: string; heldAt: string; sides: Record<string, SpeakerSide> }

interface Similar { id: string; name: string; score: number; deals: Array<{ id: string; name: string; stage: string }> }

interface Preview { segments: Segment[]; warnings: string[]; charCount: number; flags: Array<{ ruleId: string; description: string; seq: number | null }>; suggestedTitle: string | null }

const AUDIO_ACCEPT = ".mp3,.m4a,.mp4,.mpeg,.mpga,.wav,.webm,.ogg,.flac";

export function Workspace({ deals, samples, ai, accept, maxChars, isDemo, plans, initialPlan, audioMax }: Props) {
  const router = useRouter();
  const first = plans.find((p) => p.id === initialPlan) ?? null;
  const [plan, setPlan] = useState<PlanOption | null>(first);
  const [dealId, setDealId] = useState(first?.dealId ?? samples[0]?.dealId ?? deals[0]?.id ?? "");
  // A brand-new user, or a call with a client who isn't in the CRM yet: the company is created when the transcript is analysed.
  const [kind, setKind] = useState<"existing" | "new">(deals.length ? "existing" : "new");
  const [company, setCompany] = useState({ accountName: "", dealName: "", industry: "", website: "" });
  const [similar, setSimilar] = useState<Similar[]>([]);
  const [different, setDifferent] = useState(false);
  const [text, setText] = useState("");
  const [format, setFormat] = useState<SourceFormat>("txt");
  const [title, setTitle] = useState(first?.title ?? "");
  // A title typed by the person, or taken from a plan or an example, is kept; otherwise one is suggested from the transcript.
  const [titleMine, setTitleMine] = useState(Boolean(first?.title));
  const [suggested, setSuggested] = useState<string | null>(null);
  const typeTitle = (v: string) => { setTitle(v); setTitleMine(true); };
  const [onServer, setOnServer] = useState(false);
  const mode = ai.configured && !onServer ? "groq" : "demo";
  const [preview, setPreview] = useState<Preview | null>(null);
  const [sides, setSides] = useState<Record<string, SpeakerSide>>(first?.sides ?? {});
  const [busy, setBusy] = useState<"file" | "audio" | "preview" | "analyze" | null>(null);
  const [audioNote, setAudioNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reset = (keep = plan) => { setPreview(null); setSides(keep?.sides ?? {}); setError(null); };
  const choosePlan = (id: string) => {
    const next = plans.find((p) => p.id === id) ?? null;
    setPlan(next);
    reset(next);
    if (next) { setDealId(next.dealId); setTitle(next.title); setTitleMine(true); }
  };

  async function run(kind: NonNullable<typeof busy>, work: () => Promise<void>) {
    setBusy(kind);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(describeError(e));
    }
    setBusy(null);
  }

  const upload = (file: File) => run("file", async () => {
    const form = new FormData();
    form.set("file", file);
    const result = await api<{ format: SourceFormat; text: string }>("transcripts/file", { form });
    reset();
    setText(result.text);
    setFormat(result.format);
    if (!titleMine) setTitle("");
  });

  const transcribe = (file: File) => run("audio", async () => {
    if (file.size > audioMax) throw new Error(`That recording is ${(file.size / 1_000_000).toFixed(1)} MB; the limit here is ${Math.floor(audioMax / 1_000_000)} MB. Export a shorter or lower-quality mp3.`);
    const form = new FormData();
    form.set("file", file);
    const result = await api<{ text: string; note: string; durationSeconds: number | null }>("transcripts/audio", { form });
    reset();
    setText(result.text);
    setFormat("txt");
    if (!titleMine) setTitle("");
    setAudioNote(result.note);
  });

  const isNew = kind === "new" && !plan;
  const companyName = company.accountName.trim();
  const checkCompany = async () => {
    setDifferent(false);
    if (companyName.length < 2) return setSimilar([]);
    setSimilar(await api<Similar[]>(`accounts/similar?name=${encodeURIComponent(companyName)}`).catch(() => []));
  };
  const useExisting = (s: Similar) => {
    const target = deals.find((d) => s.deals.some((x) => x.id === d.id)) ?? deals.find((d) => d.accountId === s.id);
    if (target) { setKind("existing"); setDealId(target.id); setSimilar([]); reset(); }
  };
  const strongMatch = similar.some((m) => m.score >= 0.9);

  const check = (overrides = sides) => run("preview", async () => {
    // For a new company its name helps: a speaker labelled "Tara (Stridewell)" is on the customer's side.
    const result = await api<Preview>("transcripts/preview", { body: { ...(isNew ? { accountName: companyName } : { dealId }), format, text, speakerSides: overrides } });
    setPreview(result);
    setSuggested(result.suggestedTitle);
    if (!titleMine && result.suggestedTitle) setTitle(result.suggestedTitle);
  });

  const analyze = () => run("analyze", async () => {
    let target = dealId;
    if (isNew) {
      // The customer-side speakers and their job titles, as read from the transcript, become the new company's contacts.
      const people = speakers.filter(([name, s]) => sideOf(name, s.side) === "customer").map(([name, s]) => ({ name, role: s.role ?? undefined }));
      const created = await api<{ dealId: string }>("companies", { body: { accountName: companyName, dealName: company.dealName.trim() || `${companyName} opportunity`, industry: company.industry.trim() || undefined, website: company.website.trim() || undefined, confirm: different || undefined, people } })
        .catch((e) => { void checkCompany(); throw e; });
      // If the analysis below fails, the company is already saved: the page switches to it so trying again doesn't create it twice.
      target = created.dealId;
      setKind("existing");
      setDealId(target);
      router.refresh();
    }
    const result = await api<{ meetingId: string; replay: boolean }>("debrief", { body: { dealId: target, format, text, title: title || undefined, mode, speakerSides: sides, ...(plan ? { planId: plan.id, heldAt: plan.heldAt } : {}) } });
    router.push(`/app/meetings/${result.meetingId}${result.replay ? "?replay=1" : ""}`);
    router.refresh();
  });

  // Speakers are checked as soon as a transcript is pasted or loaded; changing a side checks again.
  const latest = useRef(check);
  latest.current = check;
  useEffect(() => {
    if ((isNew ? companyName.length < 2 : !dealId) || text.trim().length < 40 || preview) return;
    const timer = setTimeout(() => void latest.current(), 700);
    return () => clearTimeout(timer);
  }, [text, dealId, format, preview, isNew, companyName]);

  const speakers = preview
    ? [...new Map(preview.segments.filter((s) => s.speaker).map((s) => [s.speaker!, { side: s.side, role: s.role ?? null }])).entries()]
    : [];
  const sideOf = (name: string, side: SpeakerSide) => sides[name] ?? side;
  const unknownCount = speakers.filter(([name, s]) => sideOf(name, s.side) === "unknown").length;
  const markRestCustomer = () => {
    const next = { ...sides };
    for (const [name, s] of speakers) if (sideOf(name, s.side) === "unknown") next[name] = "customer";
    setSides(next);
    void check(next);
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-5">
        {samples.length > 0 && (
          <Card title="Try an example conversation">
            <div className="grid gap-2 sm:grid-cols-2">
              {samples.map((s) => (
                <button key={s.id} className="rounded-lg border border-line p-3 text-left transition-colors hover:border-brand hover:bg-brand-soft/40"
                  onClick={() => { setPlan(null); reset(null); setKind("existing"); setText(s.transcript); setFormat("txt"); setTitle(s.title); setTitleMine(true); setDealId(s.dealId); }}>
                  <span className="block text-sm font-medium">{s.title}</span>
                  <span className="mt-1 block text-xs text-ink-soft">{s.description}</span>
                </button>
              ))}
            </div>
          </Card>
        )}

        <Card title="1 · Transcript">
          <div className="space-y-3">
            {plans.length > 0 && (
              <label className="block"><span className="label">Which planned meeting was this?</span>
                <select className="input" value={plan?.id ?? ""} onChange={(e) => choosePlan(e.target.value)}>
                  <option value="">Not a planned meeting</option>
                  {plans.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
                {plan && <span className="mt-1.5 block text-xs text-ink-soft">The meeting will be linked to its plan, and the attendees you listed are pre-marked as customer or our team.</span>}
              </label>
            )}
            {!plan && (
              <div>
                <span className="label">Who was the meeting with?</span>
                <div role="radiogroup" aria-label="Company" className="inline-flex rounded-full border border-line bg-canvas p-1 text-sm font-semibold">
                  {([["existing", "A deal in the CRM"], ["new", "A new company"]] as const).map(([value, label]) => (
                    <button key={value} type="button" role="radio" aria-checked={kind === value} disabled={value === "existing" && !deals.length}
                      onClick={() => { setKind(value); reset(); }} className={`cursor-pointer rounded-full px-4 py-1.5 transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${kind === value ? "bg-brand text-on-brand" : "text-ink-soft hover:text-ink"}`}>{label}</button>
                  ))}
                </div>
              </div>
            )}
            {isNew ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block"><span className="label">Company name</span><input className="input" required maxLength={120} value={company.accountName} onBlur={checkCompany} onChange={(e) => { setCompany({ ...company, accountName: e.target.value }); setPreview(null); }} /></label>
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
                <label className="block sm:col-span-2"><span className="label">Meeting title (optional)</span><input className="input" value={title} maxLength={140} placeholder="Suggested once the transcript is read" onChange={(e) => typeTitle(e.target.value)} />{!titleMine && suggested && title === suggested && <span className="mt-1 block text-xs text-ink-faint">Suggested from what was talked about. Change it if you like.</span>}</label>
                <p className="text-xs text-ink-faint sm:col-span-2">Analysing creates this company, a deal in Discovery and the customer speakers (with the job titles in the transcript) as contacts in SalesPilot’s CRM. Nothing else is filled in for you.</p>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <label><span className="label">Deal</span>
                  <select className="input" value={dealId} disabled={Boolean(plan)} onChange={(e) => { reset(); setDealId(e.target.value); }}>
                    {deals.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
                  </select>
                </label>
                <label><span className="label">Meeting title (optional)</span><input className="input" value={title} maxLength={140} placeholder="Suggested once the transcript is read" onChange={(e) => typeTitle(e.target.value)} />{!titleMine && suggested && title === suggested && <span className="mt-1 block text-xs text-ink-faint">Suggested from what was talked about. Change it if you like.</span>}</label>
              </div>
            )}
            <label className="block"><span className="label">Upload a file ({accept.replaceAll(",", " ")})</span>
              <input type="file" accept={accept} className="input file:mr-3 file:rounded file:border-0 file:bg-brand-soft file:px-3 file:py-1 file:text-brand-dark"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }} />
            </label>
            {audioMax > 0 && (
              <label className="block"><span className="label">Or upload the call recording (mp3, m4a, wav… up to {Math.floor(audioMax / 1_000_000)} MB) — turned into text by AI speech recognition</span>
                <input type="file" accept={AUDIO_ACCEPT} disabled={busy !== null} className="input file:mr-3 file:rounded file:border-0 file:bg-brand-soft file:px-3 file:py-1 file:text-brand-dark"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) void transcribe(f); e.target.value = ""; }} />
              </label>
            )}
            {busy === "audio" && <p role="status" className="text-sm text-ink-soft">Transcribing the recording… this can take a minute for a long call.</p>}
            {audioNote && <p className="rounded-lg bg-sun/40 px-3 py-2 text-sm">{audioNote}</p>}
            <label className="block"><span className="label">Or paste the transcript — “Name (Customer): what they said” works best</span>
              <textarea className="input min-h-64 font-mono text-xs leading-relaxed" value={text} onChange={(e) => { reset(); setText(e.target.value); setFormat("txt"); }}
                placeholder="[00:01:30] Dana (Customer): Our budget is around $50,000." />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`text-xs tabular-nums ${text.length > maxChars ? "text-bad" : "text-ink-faint"}`}>
                {text.length.toLocaleString("en-US")} / {maxChars.toLocaleString("en-US")} characters · format: {format.toUpperCase()}
              </span>
              <button className="btn-secondary" disabled={!text.trim() || busy !== null} onClick={() => check()}>
                {busy === "preview" || busy === "file" ? "Reading…" : preview ? "Check again" : "Check speakers"}
              </button>
            </div>
          </div>
        </Card>

        {busy === "preview" && !preview && <p role="status" className="text-sm text-ink-soft">Reading the speakers…</p>}
        {preview && (
          <Card title="2 · Who was speaking?" className="rise"
            actions={speakers.length > 0 ? <Badge tone={unknownCount ? "warn" : "ok"}>{unknownCount ? `${unknownCount} not sure` : "All set"}</Badge> : undefined}>
            <p className="mb-3 text-sm text-ink-soft">Check each person’s side. Only what <strong>customers</strong> say can confirm a budget, a requirement, a date or a signature. What our team says never can.</p>
            {speakers.length === 0 && <p className="text-sm text-warn">No speaker names were found. Evidence will be limited and marked for review. Write lines as “Name (Role): what they said”.</p>}
            <div className="grid gap-2 sm:grid-cols-2">
              {speakers.map(([name, s]) => {
                const side = sideOf(name, s.side);
                return (
                  <div key={name} className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm ${side === "unknown" ? "border-warn/60 bg-warn-soft/40" : "border-line"}`}>
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{name}</span>
                      {s.role && <span className="block truncate text-xs text-ink-soft">{s.role}</span>}
                    </span>
                    <select aria-label={`Side of ${name}`} className="input w-32 shrink-0 py-1" value={side}
                      onChange={(e) => { const next = { ...sides, [name]: e.target.value as SpeakerSide }; setSides(next); void check(next); }}>
                      <option value="customer">Customer</option><option value="vendor">Our team</option><option value="unknown">Not sure</option>
                    </select>
                  </div>
                );
              })}
            </div>
            {unknownCount > 0 && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn">
                <span>{unknownCount === 1 ? "One person isn’t" : `${unknownCount} people aren’t`} in the CRM or the meeting plan, so their side is a guess you need to make.</span>
                <button type="button" className="btn-secondary !px-2.5 !py-1 !text-xs" disabled={busy !== null} onClick={markRestCustomer}>Mark {unknownCount === 1 ? "them" : "all of them"} as Customer</button>
              </div>
            )}
            <p className="mt-3 text-xs text-ink-faint">{preview.segments.length} segments · {preview.charCount.toLocaleString("en-US")} characters</p>
            {preview.warnings.filter((w) => !w.startsWith("Some speakers are not marked")).map((w) => <p key={w} className="mt-1 text-xs text-warn">{w}</p>)}
            {preview.flags.length > 0 && (
              <p className="mt-3 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">
                Suspected prompt injection in segment {[...new Set(preview.flags.map((f) => f.seq))].join(", ")}. Those lines are withheld from analysis and cannot be used as evidence.
              </p>
            )}
          </Card>
        )}
      </div>

      <div className="space-y-5 lg:sticky lg:top-4 lg:self-start">
        <Card title="3 · Analyze">
          <p className="text-sm text-ink-soft">I’ll pull out what matters, check every quote and draft the CRM changes for you to review.</p>
          {ai.configured && (
            <>
              <p className="mt-3 text-xs text-ink-faint">SalesPilot AI reads it, with emails and phone numbers masked first. Up to {ai.maxChars.toLocaleString("en-US")} characters.</p>
              <label className="mt-3 flex items-start gap-2 text-xs text-ink-soft"><input type="checkbox" className="mt-0.5" checked={onServer} onChange={(e) => setOnServer(e.target.checked)} /> Keep this one on our server (read by the rules engine)</label>
              {!ai.available && !onServer && <p className="mt-3 rounded-xl bg-warn-soft px-3 py-2 text-xs text-warn">{ai.reason} Basic analysis will be used.</p>}
            </>
          )}
          {!ai.configured && <p className="mt-3 rounded-xl bg-warn-soft px-3 py-2 text-xs text-warn">AI isn’t set up here, so the rules engine reads it. It can miss things.</p>}
          {isDemo && <p className="mt-3 text-xs font-semibold text-warn">Please don’t add confidential information to a sample workspace.</p>}
          <button className="btn-primary mt-4 w-full" disabled={!text.trim() || (isNew ? companyName.length < 2 || (strongMatch && !different) : !dealId) || busy !== null} onClick={analyze}>
            {busy === "analyze" ? "Analyzing and verifying…" : "Analyze transcript"}
          </button>
          {busy === "analyze" && <p role="status" className="mt-2 text-center text-xs text-ink-soft">Parsing → analyzing → verifying every quote → building proposal</p>}
          <div className="mt-3"><ErrorNote message={error} /></div>
        </Card>
      </div>
    </div>
  );
}
