"use client";

import clsx from "clsx";
import { useState } from "react";
import { Badge, Card, Status } from "@/components/ui";
import { CATEGORY_LABELS, type SpeakerSide } from "@/lib/domain/types";
import type { Evidence, MeetingBundle } from "@/lib/services/meetings";

const SIDE: Record<SpeakerSide, string> = { customer: "Customer", vendor: "Sales team", unknown: "Side unknown" };

function Highlighted({ text, quote }: { text: string; quote: string | null }) {
  const at = quote ? text.indexOf(quote) : -1;
  if (at < 0) return <>{text}</>;
  return <>{text.slice(0, at)}<mark className="rounded bg-warn-soft px-0.5 text-ink ring-1 ring-warn/40">{quote}</mark>{text.slice(at + quote!.length)}</>;
}

export function EvidenceExplorer({ evidence, segments, warnings }: { evidence: Evidence[]; segments: MeetingBundle["segments"]; warnings: string[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState("all");
  const active = evidence.find((e) => e.ref === selected) ?? null;
  const shown = evidence.filter((e) => filter === "all" || e.status === filter);

  function select(item: Evidence) {
    setSelected(item.ref);
    if (item.segmentSeq !== null) document.getElementById(`segment-${item.segmentSeq}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Extracted intelligence and evidence" actions={
        <select aria-label="Filter evidence" className="input w-auto py-1 text-xs" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="all">All ({evidence.length})</option><option value="verified">Verified</option><option value="needs_review">Needs review</option><option value="rejected">Rejected</option>
        </select>}>
        <ul className="max-h-[34rem] space-y-2 overflow-y-auto pr-1">
          {shown.length === 0 && <li className="py-6 text-center text-sm text-ink-faint">Unknown — insufficient evidence.</li>}
          {shown.map((e) => (
            <li key={e.ref}>
              <button onClick={() => select(e)} aria-pressed={selected === e.ref}
                className={clsx("w-full rounded-lg border p-3 text-left transition-colors", selected === e.ref ? "border-brand bg-brand-soft/40" : "border-line hover:border-brand/50", e.status === "rejected" && "border-dashed")}>
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{CATEGORY_LABELS[e.category]} <span className="font-normal text-ink-faint">{e.ref}</span></span>
                  <Status value={e.status} />
                </span>
                {!e.statement.endsWith("mentioned in the conversation.") && <span className="mt-1 block text-sm">{e.statement}</span>}
                <span className={clsx("mt-1.5 block border-l-2 pl-2 text-sm", e.status === "rejected" ? "border-bad text-ink-faint line-through decoration-bad/40" : "border-brand text-ink-soft")}>“{e.quote}”</span>
                <span className="mt-1.5 block text-xs text-ink-faint">{e.speaker ?? "Speaker unknown"} · {SIDE[e.speakerSide]} · {e.timestamp ?? "Timestamp unavailable"} · {e.segmentSeq === null ? "no verified source" : `segment ${e.segmentSeq}`}</span>
                {e.reasons.map((r) => <span key={r} className={clsx("mt-1 block text-xs", e.status === "rejected" ? "text-bad" : "text-warn")}>{r}</span>)}
              </button>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Original transcript">
        {warnings.map((w) => <p key={w} className="mb-2 text-xs text-warn">{w}</p>)}
        <ol className="max-h-[34rem] space-y-1 overflow-y-auto pr-1">
          {segments.map((s) => (
            <li key={s.seq} id={`segment-${s.seq}`} className={clsx("rounded-lg px-3 py-2 text-sm", active?.segmentSeq === s.seq && "bg-brand-soft/60", s.flagged && "bg-bad-soft")}>
              <p className="flex flex-wrap items-center gap-2 text-xs text-ink-faint">
                <span className="font-semibold text-ink">{s.speaker ?? "Speaker unknown"}</span>
                <Badge tone={s.side === "customer" ? "brand" : "neutral"}>{SIDE[s.side]}</Badge>
                <span>{s.timestamp ?? "Timestamp unavailable"}</span>
                {s.flagged && <Badge tone="bad">Flagged: possible injection</Badge>}
              </p>
              <p className="mt-1 break-words"><Highlighted text={s.text} quote={active?.segmentSeq === s.seq ? active.quote : null} /></p>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
