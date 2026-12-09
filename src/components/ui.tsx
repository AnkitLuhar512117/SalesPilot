import clsx from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";
import { ENGINE_LABEL, type Engine } from "@/lib/domain/types";
import { CountUp } from "./motion";
import { Beam } from "./beam";

export type Tone = "ok" | "warn" | "bad" | "brand" | "neutral";

const TONES: Record<Tone, string> = {
  ok: "bg-ok-soft text-ok", warn: "bg-warn-soft text-warn", bad: "bg-bad-soft text-bad",
  brand: "bg-brand-soft text-brand-dark", neutral: "bg-canvas text-ink-soft ring-1 ring-line",
};

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={clsx("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", TONES[tone])}>{children}</span>;
}

const STATUS: Record<string, [Tone, string]> = {
  verified: ["ok", "Verified"], needs_review: ["warn", "Needs review"], rejected: ["bad", "Rejected"], unknown: ["neutral", "Unknown"],
  not_applicable: ["neutral", "Not applicable"], pending: ["warn", "Awaiting approval"], applying: ["brand", "Applying"], applied: ["ok", "Applied"],
  failed: ["bad", "Write failed"], conflict: ["bad", "Conflict"], high: ["bad", "High"], medium: ["warn", "Medium"], low: ["neutral", "Low"], healthy: ["ok", "Healthy"],
};

export function Status({ value }: { value: string }) {
  const [tone, label] = STATUS[value] ?? ["neutral", value];
  return <Badge tone={tone}>{label}</Badge>;
}

export function EngineBadge({ engine }: { engine: Engine }) {
  return <Badge tone={engine === "groq" ? "brand" : "warn"}>{ENGINE_LABEL[engine]}</Badge>;
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="rise mb-7 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-3xl font-medium sm:text-4xl">{title}</h1>
        {description && <p className="mt-2 max-w-2xl text-sm text-ink-soft">{description}</p>}
      </div>
      {actions}
    </div>
  );
}

export function Card({ title, actions, children, className, pad = true }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={clsx("card rise", className)}>
      {title && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
          <h2 className="!font-sans text-sm font-bold !tracking-normal">{title}</h2>
          {actions}
        </header>
      )}
      <div className={pad ? "p-5" : "overflow-x-auto"}>{children}</div>
    </section>
  );
}

export function Empty({ title, hint, href, action }: { title: string; hint?: string; href?: string; action?: string }) {
  return (
    <div className="px-4 py-10 text-center">
      <div className="mx-auto mb-3 w-fit"><Beam size={84} /></div>
      <p className="text-sm font-bold">{title}</p>
      {hint && <p className="mx-auto mt-1 max-w-md text-sm text-ink-faint">{hint}</p>}
      {href && <Link href={href} className="btn-primary mt-4">{action}</Link>}
    </div>
  );
}

export function Stat({ label, value, detail, icon }: { label: string; value: ReactNode; detail?: string; icon?: ReactNode }) {
  return (
    <div className="card lift rise h-full p-5">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-bold text-ink-faint">{label}</p>
        {icon && <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand" aria-hidden>{icon}</span>}
      </div>
      <p className="mt-1.5 font-display text-3xl font-medium tabular-nums">{typeof value === "number" ? <CountUp value={value} /> : value}</p>
      {detail && <p className="mt-1 text-xs text-ink-soft">{detail}</p>}
    </div>
  );
}

export const money = (amount: number | null, currency = "USD") =>
  amount === null ? "Unknown" : new Intl.NumberFormat("en-US", { style: "currency", currency: currency || "USD", maximumFractionDigits: 0 }).format(amount);

export const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC" : "—";

/** A single score out of 100. The number is always written, so the ring is never the only signal. */
export function ScoreRing({ score, size = 148, label }: { score: number | null; size?: number; label: string }) {
  const radius = 52;
  const length = 2 * Math.PI * radius;
  return (
    <div className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }} role="img" aria-label={`${label}: ${score === null ? "no data" : `${score} out of 100`}`}>
      <svg viewBox="0 0 120 120" width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx="60" cy="60" r={radius} fill="none" stroke="var(--brand-soft)" strokeWidth="9" />
        {score !== null && score > 0 && (
          <circle cx="60" cy="60" r={radius} fill="none" stroke="var(--brand)" strokeWidth="9" strokeLinecap="round" className="draw"
            strokeDashoffset={0} style={{ strokeDasharray: `${(length * score) / 100} ${length}`, ["--len" as string]: `${(length * score) / 100}` }} />
        )}
      </svg>
      <span className="absolute text-center"><span className="block font-display text-4xl font-medium tabular-nums">{score === null ? "—" : <CountUp value={score} />}</span><span className="text-xs text-ink-faint">out of 100</span></span>
    </div>
  );
}

/** Horizontal bars for one measure across categories; every value is written beside its bar. */
export function Bars({ rows, labelWidth = "7.5rem" }: { rows: Array<{ label: string; value: number; text: string }>; labelWidth?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3.5">
      {rows.map((r, i) => (
        <li key={r.label} className="grid items-center gap-3 text-sm" style={{ gridTemplateColumns: `${labelWidth} 1fr auto` }} title={`${r.label}: ${r.text}`}>
          <span className="truncate text-ink-soft">{r.label}</span>
          <span className="h-3" aria-hidden><span className="grow-x block h-full rounded-r-[4px] bg-brand" style={{ width: `${(r.value / max) * 100}%`, animationDelay: `${i * 90}ms` }} /></span>
          <span className="min-w-20 text-right font-semibold tabular-nums">{r.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** A date and time in the person's own time zone (Settings → Profile), with the zone written out. */
export const whenIn = (iso: string | null, timeZone = "UTC") => {
  if (!iso) return "—";
  const d = new Date(iso);
  const text = d.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone });
  const zone = new Intl.DateTimeFormat("en-GB", { timeZone, timeZoneName: "short" }).formatToParts(d).find((p) => p.type === "timeZoneName")?.value ?? timeZone;
  return `${text} ${zone}`;
};

const STEP_TONE: Record<string, Tone> = { done: "ok", degraded: "warn", skipped: "neutral", failed: "bad" };
const STEP_LABEL: Record<string, string> = { done: "Done", degraded: "Fallback used", skipped: "Skipped", failed: "Failed" };

/** "How this was made": the orchestrator's record of each step, which engine ran it and any note. */
export function RunSteps({ run }: { run: { status: string; steps: Array<{ name: string; label: string; status: string; engine: string | null; note: string | null; ms: number }>; finishedAt: string | null } | null }) {
  if (!run) return null;
  return (
    <details className="card rise group">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-5 py-3.5 text-sm font-bold">
        How this was made <span className="text-xs font-normal text-ink-faint group-open:hidden">{run.steps.length} steps · show</span>
      </summary>
      <ol className="space-y-2 border-t border-line px-5 py-4 text-sm">
        {run.steps.map((s, i) => (
          <li key={`${s.name}-${i}`} className="grid grid-cols-[1.5rem_1fr_auto] items-start gap-2">
            <span className="font-mono text-xs text-ink-faint">{i + 1}</span>
            <span>{s.label}{s.engine && <span className="text-ink-faint"> · {s.engine}</span>}{s.note && <span className="block text-xs text-ink-soft">{s.note}</span>}</span>
            <Badge tone={STEP_TONE[s.status] ?? "neutral"}>{STEP_LABEL[s.status] ?? s.status}</Badge>
          </li>
        ))}
      </ol>
    </details>
  );
}
