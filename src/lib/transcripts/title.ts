/**
 * A meeting title suggested from what was talked about, e.g. "Proposal and pricing review with Saranvi Pharma".
 * Rules only: words that mark each kind of meeting are counted, and the clearest kind wins. It is a suggestion the
 * person can change; it never decides anything.
 */
import type { Segment } from "../domain/types";

const KINDS: Array<{ title: string; words: RegExp; weight: number }> = [
  // A kickoff is planned in negotiation too, so only the signature and the order count here.
  { title: "Contract signed and next steps", words: /\b(signed (the|it|our)|countersign\w*|purchase order|PO number)\b/gi, weight: 3 },
  { title: "Proposal and pricing review", words: /\b(proposal|pricing|discount|payment terms?|commercials?|liability cap|quote|per[- ]user|licen[cs]e fee)\b/gi, weight: 1.5 },
  { title: "Technical deep-dive", words: /\b(integrat\w+|API|SSO|single sign-on|security review|architecture|data residency|sandbox|technical|configur\w+)\b/gi, weight: 1.5 },
  { title: "Business case and budget", words: /\b(budget|business case|ROI|payback|return on investment|crore|lakh)\b/gi, weight: 1.5 },
  { title: "Product demo", words: /\b(demo|let me show you|walk you through)\b/gi, weight: 1.5 },
  { title: "Discovery call", words: /\b(introduc\w+|tell (me|us) (a bit )?about|what prompted|how (do|does) (it|that|your team) work today|biggest (problem|challenge)|pain)\b/gi, weight: 2 },
];

const LEGAL = /[\s,]+(pvt\.?|private|ltd\.?|limited|llp|llc|inc\.?|gmbh|plc|corp\.?|co\.?)(?=[\s,.]*$)/i;

/** "Saranvi Pharma Distribution Pvt Ltd" → "Saranvi Pharma Distribution". */
export function shortCompany(name: string): string {
  let out = name.trim();
  for (let i = 0; i < 3 && LEGAL.test(out); i++) out = out.replace(LEGAL, "").trim();
  return out.replace(/[\s,]+$/, "") || name.trim();
}

/** How a follow-up meeting opens: it points back to an earlier one. A first meeting doesn't. */
const FOLLOW_UP = /\b(last time|last (week|call|meeting)|as (we )?(discussed|promised|agreed)|since we (last )?(met|spoke)|(you|we) sent|following up|good to see you again|coming back|you('ve| have) read|read the proposal|recap|the (proposal|plan|case study) (we|you) (sent|shared)|for the [\w-]+ (report|log|notes|deck|numbers|data))\b/i;

export function suggestTitle(segments: Pick<Segment, "text">[], accountName?: string | null): string | null {
  const text = segments.map((s) => s.text).join("\n");
  if (text.trim().length < 40) return null;
  const scored = KINDS.map((k, order) => ({ ...k, order, score: (text.match(k.words)?.length ?? 0) * k.weight }));
  const contract = scored[0]!;
  const opening = segments.slice(0, 12).map((s) => s.text).join("\n");
  let title: string;
  // Four or more mentions of the signature or the order: the call was about a done deal, not one being negotiated.
  if (contract.score >= 12) title = contract.title;
  else if (!FOLLOW_UP.test(opening)) title = "Discovery call";
  else {
    const best = scored.filter((k) => k.title !== "Discovery call").sort((a, b) => b.score - a.score || a.order - b.order)[0]!;
    title = best.score >= 2 ? best.title : "Follow-up meeting";
  }
  const company = accountName?.trim() ? shortCompany(accountName) : "";
  return (company ? `${title} with ${company}` : title).slice(0, 140);
}
