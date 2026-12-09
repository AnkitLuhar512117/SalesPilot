"use client";

import clsx from "clsx";
import { ArrowRight, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { MapBranch, MapNode } from "@/lib/services/clients";

const W = 1000;
const H = 600;
const CX = W / 2;
const CY = H / 2;
const R1 = 185;
const R2 = 330;
const pct = (x: number, y: number) => ({ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%` });
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const TONE: Record<string, string> = { risk: "border-bad bg-bad-soft text-bad", ok: "border-ok/50 bg-ok-soft text-ok", wait: "border-warn/60 bg-warn-soft text-warn" };

/**
 * The client in the middle, its branches around it (deals, meetings, people, risks…). Choosing a branch fans out its
 * items; choosing an item shows its details. Every node is a button, so it works with a keyboard and screen reader,
 * and on small screens the same content is shown as a list.
 */
export function BrainMap({ client, branches }: { client: string; branches: MapBranch[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<MapNode | null>(null);
  const shown = branches;
  const angle = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / shown.length;
  const at = (a: number, r: number) => ({ x: CX + Math.cos(a) * r * 1.45, y: CY + Math.sin(a) * r });
  const active = shown.findIndex((b) => b.key === open);
  const children = active >= 0 ? shown[active]!.nodes.slice(0, 7) : [];
  const spread = Math.min(1.1, 0.24 * Math.max(children.length - 1, 1));
  const childAt = (j: number) => {
    const a = angle(active) + (children.length > 1 ? -spread / 2 + (spread * j) / (children.length - 1) : 0);
    const p = at(a, R2);
    return { x: Math.min(Math.max(p.x, 90), W - 90), y: Math.min(Math.max(p.y, 30), H - 30) };
  };

  return (
    <div>
      <div className="relative hidden w-full sm:block" style={{ aspectRatio: `${W} / ${H}` }}>
        <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full" aria-hidden>
          {shown.map((b, i) => { const p = at(angle(i), R1); return <line key={b.key} x1={CX} y1={CY} x2={p.x} y2={p.y} stroke="var(--line)" strokeWidth={b.key === open ? 3 : 2} className={b.key === open ? "stroke-ink" : ""} />; })}
          {children.map((n, j) => { const from = at(angle(active), R1); const to = childAt(j); return <line key={n.id} x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="var(--ink-faint)" strokeWidth={1.5} strokeDasharray="4 4" className="draw" />; })}
        </svg>
        <div className="absolute -translate-x-1/2 -translate-y-1/2" style={pct(CX, CY)}>
          <span className="block max-w-56 rounded-2xl border-2 border-ink bg-sun px-5 py-3 text-center font-display text-xl font-medium text-[#1c1b18] shadow-[3px_3px_0_var(--ink)]">{client}</span>
        </div>
        {shown.map((b, i) => {
          const p = at(angle(i), R1);
          const empty = b.nodes.length === 0;
          return (
            <button key={b.key} type="button" aria-expanded={b.key === open} disabled={empty}
              onClick={() => { setOpen(b.key === open ? null : b.key); setPicked(null); }}
              className={clsx("absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full border px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap transition-all disabled:cursor-default disabled:opacity-45",
                b.key === open ? "border-ink bg-ink text-canvas" : "border-line bg-surface hover:border-ink")}
              style={pct(p.x, p.y)}>
              {b.label} <span className="ml-1 font-mono text-xs opacity-70">{b.nodes.length}</span>
            </button>
          );
        })}
        {children.map((n, j) => {
          const p = childAt(j);
          return (
            <button key={n.id} type="button" onClick={() => setPicked(n)} title={n.label}
              className={clsx("rise absolute max-w-44 -translate-x-1/2 -translate-y-1/2 cursor-pointer truncate rounded-xl border px-2.5 py-1 text-xs font-medium transition-colors",
                picked?.id === n.id ? "border-ink bg-sun text-[#1c1b18]" : (n.tone && TONE[n.tone]) || "border-line bg-surface hover:border-ink")}
              style={{ ...pct(p.x, p.y), animationDelay: `${j * 50}ms` }}>
              {clip(n.label, 26)}
            </button>
          );
        })}
        {active >= 0 && shown[active]!.nodes.length > children.length && (
          <p className="absolute right-2 bottom-2 text-xs text-ink-faint">{shown[active]!.nodes.length - children.length} more in the list below</p>
        )}
      </div>

      {(picked || active >= 0) && (
        <div className="rise mt-4 rounded-2xl border border-line bg-canvas p-4 text-sm">
          {picked ? (
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><p className="font-semibold">{picked.label}</p>{picked.detail && <p className="mt-0.5 text-ink-soft">{picked.detail}</p>}</div>
              <div className="flex gap-2">
                {picked.link && <Link href={picked.link} className="btn-primary !py-1.5 !text-xs">Open <ArrowRight size={13} aria-hidden /></Link>}
                <button type="button" className="btn-secondary !px-2 !py-1.5" aria-label="Close details" onClick={() => setPicked(null)}><X size={14} aria-hidden /></button>
              </div>
            </div>
          ) : (
            <p className="text-ink-soft">Choose an item on the map to see its details{shown[active]!.nodes.length > children.length ? ", or pick from the full list below" : ""}.</p>
          )}
        </div>
      )}

      {/* The same content as a list: always on small screens, and the full list of the open branch on larger ones. */}
      <ul className="mt-4 space-y-2 sm:hidden">
        {shown.map((b) => (
          <li key={b.key}>
            <details className="rounded-xl border border-line bg-surface">
              <summary className="cursor-pointer px-3 py-2 text-sm font-semibold">{b.label} <span className="font-mono text-xs text-ink-faint">{b.nodes.length}</span></summary>
              <BranchList nodes={b.nodes} />
            </details>
          </li>
        ))}
      </ul>
      {active >= 0 && shown[active]!.nodes.length > children.length && <div className="mt-3 hidden rounded-xl border border-line sm:block"><BranchList nodes={shown[active]!.nodes} /></div>}
    </div>
  );
}

function BranchList({ nodes }: { nodes: MapNode[] }) {
  if (!nodes.length) return <p className="px-3 pb-3 text-sm text-ink-faint">Nothing yet.</p>;
  return (
    <ul className="divide-y divide-line text-sm">
      {nodes.map((n) => (
        <li key={n.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <span>{n.label}{n.detail && <span className="block text-xs text-ink-faint">{n.detail}</span>}</span>
          {n.link && <Link href={n.link} className="link text-xs">Open</Link>}
        </li>
      ))}
    </ul>
  );
}
