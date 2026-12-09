"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorNote } from "@/components/actions";
import { api, describeError } from "@/components/client";
import { Badge, Card, Status, when } from "@/components/ui";
import { stageLabel, STAGES, WRITABLE_FIELDS, type WritableField } from "@/lib/policy/engine";
import { displayValue } from "@/lib/proposals/display";
import type { Change, Proposal } from "@/lib/services/meetings";

interface Props { proposal: Proposal; violations: string[]; canApprove: boolean; canEdit: boolean }


/** A screen code is 6 characters; with the phone code on, 6 digits or a backup code such as K7QFM-2XRAD. */
const codeReady = (typed: string, method: "screen" | "authenticator") =>
  method === "screen" ? typed.length === 6 : /^\d{6}$/.test(typed) || typed.toUpperCase().replace(/[^A-Z2-7]/g, "").length === 10;

export function ProposalReview({ proposal, violations, canApprove, canEdit }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [code, setCode] = useState<{ code: string | null; method: "screen" | "authenticator"; expiresAt: string } | null>(null);
  const [typed, setTyped] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const actionable = (proposal.status === "pending" || proposal.status === "failed") && !proposal.expired;

  async function act(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await work();
      router.refresh();
    } catch (e) {
      setError(describeError(e));
    }
    setBusy(false);
  }
  const edit = (id: string, patch: { proposedValue?: string; included?: boolean }) =>
    act(async () => {
      await api(`proposals/${proposal.id}`, { method: "PATCH", body: { revision: proposal.revision, changes: [{ id, ...patch }] } });
      setEditing(null);
      setCode(null);
    });

  const label = (field: string) => WRITABLE_FIELDS[field as WritableField]?.label ?? field;

  function row(c: Change) {
    return (
      <li key={c.id} className={`rounded-lg border border-line p-4 ${c.included ? "" : "bg-canvas opacity-70"}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={c.included} disabled={!actionable || !canEdit || busy} onChange={(e) => edit(c.id, { included: e.target.checked })} aria-label={`Include ${label(c.field)}`} />
            {label(c.field)}
          </label>
          <span className="flex flex-wrap gap-1.5">
            {c.conflicting && !c.humanEdited && <Badge tone="bad">Conflicting evidence</Badge>}
            {c.humanEdited && <Badge tone="brand">Edited by a person</Badge>}
            <Status value={c.status} />
          </span>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <div className="rounded-lg bg-canvas p-3"><p className="eyebrow">Current CRM value</p><p className="mt-1 text-sm whitespace-pre-line text-ink-soft">{displayValue(c.field, c.currentValue)}</p></div>
          <div className="rounded-lg bg-ok-soft/60 p-3">
            <p className="eyebrow">Proposed value</p>
            {editing === c.id ? (
              <div className="mt-1 space-y-2">
                {c.field === "stage_key" ? (
                  <select aria-label="New value" className="input" value={draft} onChange={(e) => setDraft(e.target.value)}>{STAGES.map((s) => <option key={s.key} value={s.key}>{stageLabel(s.key)}</option>)}</select>
                ) : (
                  <textarea aria-label="New value" className="input" rows={c.currentValue?.includes("\n") || draft.length > 60 ? 4 : 1} value={draft} onChange={(e) => setDraft(e.target.value)} />
                )}
                <p className="text-xs text-ink-soft">{c.field === "budget_amount" ? "Format: currency code and amount, e.g. INR 9500000 or USD 50000" : c.field === "expected_close_date" ? "Format: YYYY-MM-DD" : "Your edit is recorded and revalidated."}</p>
                <div className="flex gap-2"><button className="btn-primary py-1" disabled={busy} onClick={() => edit(c.id, { proposedValue: draft })}>Save</button><button className="btn-secondary py-1" onClick={() => setEditing(null)}>Cancel</button></div>
              </div>
            ) : (
              <>
                <p className="mt-1 text-sm font-medium whitespace-pre-line">{displayValue(c.field, c.proposedValue)}</p>
                {actionable && canEdit && <button className="link mt-1 text-xs" onClick={() => { setEditing(c.id); setDraft(c.proposedValue); }}>Edit value</button>}
              </>
            )}
          </div>
        </div>
        <p className="mt-3 text-sm text-ink-soft">{c.reason}</p>
        {c.evidence ? (
          <blockquote className="mt-2 border-l-2 border-brand pl-3 text-sm">
            “{c.evidence.quote}”
            <footer className="mt-0.5 text-xs text-ink-faint">{c.evidence.speaker ?? "Speaker unknown"} · {c.evidence.timestamp ?? "Timestamp unavailable"} · {c.evidence.ref}</footer>
          </blockquote>
        ) : <p className="mt-2 text-xs text-ink-faint">No single quote: derived from the exit criteria above.</p>}
        {c.warnings.map((w) => <p key={w} className="mt-1.5 text-xs text-warn">⚠ {w}</p>)}
      </li>
    );
  }

  return (
    <Card title={<span className="flex flex-wrap items-center gap-2">CRM update proposal <Status value={proposal.status} /> <span className="font-normal text-ink-faint">revision {proposal.revision}</span></span>}>
      <div className="space-y-4">
        {proposal.warnings.map((w) => <p key={w} className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">{w}</p>)}
        <ul className="space-y-3">{proposal.changes.map(row)}</ul>

        {actionable && violations.length > 0 && (
          <div className="rounded-lg bg-bad-soft px-4 py-3 text-sm text-bad">
            <p className="font-semibold">Approval is blocked by validation:</p>
            <ul className="mt-1 list-disc pl-5">{violations.map((v) => <li key={v}>{v}</li>)}</ul>
          </div>
        )}

        {actionable && (canApprove ? (
          <div className="rounded-lg border border-line bg-canvas p-4">
            <h3 className="text-sm font-semibold">Human approval</h3>
            {!code ? (
              <div className="mt-2 flex flex-wrap gap-2">
                <button className="btn-primary" disabled={busy || violations.length > 0} onClick={() => act(async () => { setCode(await api(`approvals/${proposal.id}/confirmation`, { method: "POST" })); setTyped(""); setConfirmed(false); })}>
                  {proposal.status === "failed" ? "Retry: get confirmation code" : "Get confirmation code"}
                </button>
                <button className="btn-danger" disabled={busy} onClick={() => { const note = window.prompt("Reason for rejecting (optional)"); if (note !== null) void act(async () => { await api(`approvals/${proposal.id}/reject`, { body: { note: note || undefined } }); }); }}>Reject proposal</button>
              </div>
            ) : (
              <div className="rise mt-2 space-y-3">
                {code.method === "authenticator" ? (
                  <p className="text-sm"><strong>Check your phone.</strong> Open your authenticator app and type the 6-digit code shown for SalesPilot. <span className="text-xs text-ink-faint">This approval is for this revision only. Lost your phone? Type one of your backup codes instead.</span></p>
                ) : (
                  <p className="text-sm">Your code is <strong className="rounded bg-surface px-2 py-0.5 font-mono text-base tracking-widest ring-1 ring-line" data-testid="confirmation-code">{code.code}</strong> <span className="text-xs text-ink-faint">valid until {when(code.expiresAt)}, for this revision only. For a code on your phone instead, turn on Approval security in Settings.</span></p>
                )}
                <label className="block max-w-xs"><span className="label">{code.method === "authenticator" ? "Code from your authenticator app" : "Type the code to confirm"}</span>
                  <input className={`input font-mono ${code.method === "authenticator" ? "text-center text-lg tracking-[0.3em] uppercase" : "uppercase"}`} value={typed} maxLength={code.method === "authenticator" ? 12 : 6}
                    placeholder={code.method === "authenticator" ? "123456" : undefined} autoComplete={code.method === "authenticator" ? "one-time-code" : "off"} onChange={(e) => setTyped(e.target.value.trim())} />
                </label>
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> I have reviewed the evidence and approve writing these changes to the CRM record.</label>
                <div className="flex gap-2">
                  <button className="btn-primary" disabled={busy || !confirmed || !codeReady(typed, code.method)} onClick={() => act(async () => { const result = await api<{ message: string }>(`approvals/${proposal.id}/approve`, { body: { code: typed, confirm: true } }); setMessage(result.message); setCode(null); })}>
                    {busy ? "Revalidating and writing…" : "Approve and apply"}
                  </button>
                  <button className="btn-secondary" onClick={() => setCode(null)}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <p className="rounded-lg bg-warn-soft px-4 py-3 text-sm text-warn">Your role cannot approve proposals. A sales manager or administrator must review this.</p>
        ))}

        {message && <p role="status" className="text-sm font-medium">{message}</p>}
        <ErrorNote message={error} />
        {proposal.expired && proposal.status === "pending" && <p className="text-sm text-bad">This proposal has expired.</p>}

        {(proposal.approvals.length > 0 || proposal.sync.length > 0 || proposal.conflicts.length > 0) && (
          <div className="space-y-1 border-t border-line pt-3 text-sm text-ink-soft">
            {proposal.approvals.map((a, i) => <p key={i}>{a.decision === "approved" ? "Approved" : "Rejected"} by <strong>{a.decidedByName}</strong> ({a.role}) · revision {a.revision} · {when(a.createdAt)}{a.note ? ` · “${a.note}”` : ""}</p>)}
            {proposal.sync.map((s, i) => <p key={i}>{s.provider === "simulated" ? "SalesPilot CRM" : s.provider} write-back: <strong>{s.status}</strong>{s.reference ? ` · reference ${s.reference}` : ""} · attempts {s.attempts}{s.errorCode ? ` · ${s.errorCode}` : ""}</p>)}
            {proposal.conflicts.map((c, i) => <p key={i} className="text-bad">Conflict on {label(c.field)}: expected {displayValue(c.field, c.expected)}, found {displayValue(c.field, c.actual)}.</p>)}
          </div>
        )}
      </div>
    </Card>
  );
}
