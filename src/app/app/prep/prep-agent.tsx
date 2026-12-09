"use client";

import { useState } from "react";
import { ErrorNote } from "@/components/actions";
import { api, describeError } from "@/components/client";
import { Card, EngineBadge } from "@/components/ui";
import type { Brief, SectionKey, Source } from "@/lib/intelligence/prep";
import type { Engine } from "@/lib/domain/types";

const TITLES: Array<[SectionKey, string]> = [
  ["accountOverview", "Account overview"], ["contactOverview", "Contacts"], ["dealContext", "Deal context"], ["previousCommitments", "Previous commitments"],
  ["customerRequirements", "Customer requirements"], ["potentialObjections", "Potential objections"], ["missingInformation", "Missing information"],
  ["suggestedQuestions", "Suggested questions"], ["agenda", "Meeting agenda"], ["recommendedActions", "Recommended actions"],
];

interface Result { engine: Engine; engineNote: string | null; brief: Brief; removed: string[]; sources: Source[] }

export function PrepAgent({ deals, initial, configured }: { deals: Array<{ id: string; label: string }>; initial: string; configured: boolean }) {
  const [dealId, setDealId] = useState(initial);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-64 flex-1"><span className="label">Deal</span><select className="input" value={dealId} onChange={(e) => { setDealId(e.target.value); setResult(null); }}>{deals.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</select></label>
          <button className="btn-primary" disabled={busy || !dealId} onClick={async () => { setBusy(true); setError(null); try { setResult(await api<Result>("prep", { body: { dealId, mode: configured ? "groq" : "demo" } })); } catch (e) { setError(describeError(e)); } setBusy(false); }}>{busy ? "Preparing…" : "Generate brief"}</button>
        </div>
        {configured && <p className="mt-2 text-xs text-ink-faint">SalesPilot AI writes the brief from your sources, with contact numbers and emails masked first.</p>}
        <div className="mt-2"><ErrorNote message={error} /></div>
      </Card>
      {result && (
        <div className="rise space-y-4">
          <div className="flex flex-wrap items-center gap-2"><EngineBadge engine={result.engine} />{result.engineNote && <span className="text-xs text-warn">{result.engineNote}</span>}</div>
          {result.removed.map((r, i) => <p key={`${i}-${r}`} className="text-xs text-warn">{r}</p>)}
          <div className="grid gap-4 md:grid-cols-2">
            {TITLES.map(([key, title]) => (
              <Card key={key} title={title}>
                <ul className="space-y-2 text-sm">
                  {result.brief[key].map((item, i) => <li key={i} className="whitespace-pre-line">{item.text} {item.sources.map((s) => <a key={s} href={`#source-${s}`} className="link ml-1 text-xs">[{s}]</a>)}</li>)}
                  {!result.brief[key].length && <li className="text-ink-faint">Unknown — insufficient evidence.</li>}
                </ul>
              </Card>
            ))}
          </div>
          <Card title="Sources"><ul className="space-y-1.5 text-sm">{result.sources.map((s) => <li key={s.id} id={`source-${s.id}`} className="scroll-mt-4"><span className="font-mono text-xs font-semibold">{s.id}</span> <span className="text-xs text-ink-faint">{s.kind} · {s.label}</span><span className="block text-ink-soft">{s.text}</span></li>)}</ul></Card>
        </div>
      )}
    </div>
  );
}
