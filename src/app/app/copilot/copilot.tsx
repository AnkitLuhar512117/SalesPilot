"use client";

import { ArrowUp, Bot, ExternalLink, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ErrorNote } from "@/components/actions";
import { api, describeError } from "@/components/client";
import { SimpleMarkdown } from "@/components/simple-markdown";
import { Badge } from "@/components/ui";
import type { ApprovalCard, CopilotAnswer } from "@/lib/copilot/service";

type Turn = { role: "user"; content: string } | { role: "assistant"; content: string; answer: CopilotAnswer };

function Approval({ card }: { card: ApprovalCard }) {
  const [code, setCode] = useState<{ code: string | null; method: "screen" | "authenticator" } | null>(null);
  const [typed, setTyped] = useState("");
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const act = async (fn: () => Promise<void>) => { setBusy(true); setError(null); try { await fn(); } catch (e) { setError(describeError(e)); } setBusy(false); };
  return (
    <div className="rounded-xl border border-ink bg-surface p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">{card.accountName} · {card.dealName}</p>
        <Badge tone={card.status === "pending" ? "warn" : card.status === "applied" ? "ok" : "neutral"}>{card.status === "pending" ? "Waiting for approval" : card.status}</Badge>
      </div>
      <p className="mt-1 text-ink-soft">{card.changes} change{card.changes === 1 ? "" : "s"}{card.needsReview ? `, ${card.needsReview} need a closer look` : ""}. Check the quotes before approving.</p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <Link href={`/app/meetings/${card.meetingId}#review`} className="btn-secondary !py-1.5 !text-xs"><ExternalLink size={13} aria-hidden /> Review the evidence</Link>
        {card.canApprove && !code && !done && <button className="btn-primary !py-1.5 !text-xs" disabled={busy} onClick={() => act(async () => { setCode(await api(`approvals/${card.proposalId}/confirmation`, { method: "POST" })); })}><ShieldCheck size={13} aria-hidden /> Approve here</button>}
      </div>
      {!card.canApprove && card.reason && <p className="mt-2 text-xs text-warn">{card.reason}</p>}
      {code && !done && (
        <div className="rise mt-3 space-y-2 border-t border-line pt-3">
          {code.method === "authenticator"
            ? <p><strong>Check your phone:</strong> type the 6-digit code your authenticator app shows for SalesPilot, or a backup code if you lost the phone.</p>
            : <p>Your code is <strong className="rounded bg-canvas px-2 py-0.5 font-mono tracking-widest ring-1 ring-line">{code.code}</strong>. Type it to confirm.</p>}
          <input className="input max-w-40 font-mono uppercase" aria-label="Confirmation code" value={typed} maxLength={code.method === "authenticator" ? 12 : 6}
            autoComplete={code.method === "authenticator" ? "one-time-code" : "off"} onChange={(e) => setTyped(e.target.value.trim())} />
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={sure} onChange={(e) => setSure(e.target.checked)} /> I reviewed the evidence and approve writing these changes to the CRM.</label>
          <button className="btn-primary !py-1.5 !text-xs" disabled={busy || !sure || !(code.method === "screen" ? typed.length === 6 : /^\d{6}$/.test(typed) || typed.toUpperCase().replace(/[^A-Z2-7]/g, "").length === 10)} onClick={() => act(async () => { const r = await api<{ message: string }>(`approvals/${card.proposalId}/approve`, { body: { code: typed, confirm: true } }); setDone(r.message); })}>Approve and write to the CRM</button>
        </div>
      )}
      {done && <p role="status" className="mt-2 text-ok">{done}</p>}
      <ErrorNote message={error} />
    </div>
  );
}

export function Copilot({ suggestions, configured, firstName }: { suggestions: string[]; configured: boolean; firstName: string }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [useAi, setUseAi] = useState(configured);
  const end = useRef<HTMLDivElement>(null);
  // Braces matter: scrollIntoView can return a Promise in newer browsers, and React would call it as a cleanup.
  useEffect(() => { if (turns.length || busy) end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [turns, busy]);

  const ask = async (question: string) => {
    const q = question.trim();
    if (!q || busy) return;
    const next: Turn[] = [...turns, { role: "user", content: q }];
    setTurns(next);
    setInput("");
    setBusy(true);
    setError(null);
    try {
      const answer = await api<CopilotAnswer>("copilot", { body: { mode: useAi ? "groq" : "demo", messages: next.slice(-10).map((t) => ({ role: t.role, content: t.content })) } });
      setTurns([...next, { role: "assistant", content: answer.answer, answer }]);
    } catch (e) {
      setError(describeError(e));
    }
    setBusy(false);
  };
  const submit = (e: FormEvent) => { e.preventDefault(); void ask(input); };

  return (
    <div className="card flex min-h-[32rem] flex-col">
      <div className="flex-1 space-y-4 p-5" aria-live="polite">
        {turns.length === 0 && (
          <div className="py-6 text-center">
            <span className="mx-auto grid size-12 place-items-center rounded-2xl border-2 border-ink bg-sun text-[#1c1b18]"><Bot size={22} aria-hidden /></span>
            <p className="mt-3 font-display text-2xl">Hi {firstName}, what do you want to know?</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-ink-soft">Ask about clients, deals, risks, meetings and approvals. Answers come only from this workspace.</p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {suggestions.map((s) => <button key={s} className="tag cursor-pointer hover:border-ink" onClick={() => ask(s)}>{s}</button>)}
            </div>
          </div>
        )}
        {turns.map((t, i) => t.role === "user" ? (
          <div key={i} className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-sun px-4 py-2.5 text-sm text-[#1c1b18]">{t.content}</div>
        ) : (
          <div key={i} className="max-w-[92%] space-y-2.5">
            <div className="rounded-2xl rounded-bl-md border border-line bg-canvas px-4 py-3 text-sm"><SimpleMarkdown text={t.content} /></div>
            {t.answer.cards.map((c) => <Approval key={c.proposalId} card={c} />)}
            {t.answer.links.length > 0 && <div className="flex flex-wrap gap-1.5">{t.answer.links.map((l) => <Link key={l.href} href={l.href} className="tag hover:border-ink">{l.label} →</Link>)}</div>}
            <p className="text-xs text-ink-faint">{t.answer.engine === "groq" ? "Answered by SalesPilot AI" : "Answered by rules, no AI"}{t.answer.engineNote ? ` · ${t.answer.engineNote}` : ""}</p>
          </div>
        ))}
        {busy && <p role="status" className="text-sm text-ink-faint">Looking it up…</p>}
        <ErrorNote message={error} />
        <div ref={end} />
      </div>
      <form onSubmit={submit} className="flex items-end gap-2 border-t border-line p-3">
        <label className="sr-only" htmlFor="copilot-input">Ask the Copilot</label>
        <textarea id="copilot-input" className="input min-h-11 flex-1 resize-none" rows={1} maxLength={2000} value={input} placeholder="e.g. What’s the risk on Northwind?"
          onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void ask(input); } }} />
        {configured && <label className="flex items-center gap-1.5 pb-2.5 text-xs text-ink-soft"><input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} /> AI</label>}
        <button className="btn-primary !px-3" disabled={busy || !input.trim()} aria-label="Send"><ArrowUp size={17} aria-hidden /></button>
      </form>
    </div>
  );
}
