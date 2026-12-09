"use client";

import { AlertTriangle, CalendarClock, Check, Mail, ShieldCheck, UserRound } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { Beam } from "./beam";

const STAGES = ["Plan", "Brief", "Call", "Approve"] as const;
const spring = { type: "spring", stiffness: 300, damping: 26 } as const;
const enter = { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -8 }, transition: { duration: 0.35 } };
const item = (i: number) => ({ initial: { opacity: 0, x: -10 }, animate: { opacity: 1, x: 0 }, transition: { delay: 0.1 + i * 0.12, duration: 0.4 } });

/** The hero illustration: one invented deal travelling once round the meeting loop. */
export function HeroScene() {
  const reduce = useReducedMotion();
  const [stage, setStage] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (reduce || paused) return;
    const timer = setTimeout(() => setStage((s) => (s + 1) % STAGES.length), stage === 3 ? 4600 : 3400);
    return () => clearTimeout(timer);
  }, [stage, paused, reduce]);

  return (
    <div className="relative" onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)}>
      <div className="absolute -top-[5.6rem] right-4 z-20 sm:right-10">
        <Beam size={112} interactive wave={stage === 0} mood={stage === 3 ? "happy" : undefined} onHop={() => setStage((s) => (s + 1) % STAGES.length)} />
      </div>

      <div className="relative z-10 rounded-[1.6rem] border-2 border-ink bg-surface p-5 shadow-[8px_8px_0_0_var(--ink)] sm:p-6">
        <div className="flex items-center justify-between text-xs font-semibold text-ink-soft">
          <span>Acme Manufacturing · example</span>
          <span className="flex items-center gap-1.5"><CalendarClock size={13} aria-hidden /> Thu 09:00</span>
        </div>

        <div className="mt-4 min-h-[17.5rem]" aria-live="polite">
          <AnimatePresence mode="wait">
            {stage === 0 && (
              <motion.div key="plan" {...enter}>
                <p className="font-display text-2xl font-medium">Migration scoping call</p>
                <p className="mt-3 text-xs font-bold tracking-wide text-ink-faint uppercase">Who’s coming</p>
                <ul className="mt-2 space-y-2 text-sm">
                  {[["Daniel Reed", "Head of IT", true], ["Maria Chen", "Infrastructure Lead", true], ["Arjun Mehta", "Finance Director", false]].map(([n, r, known], i) => (
                    <motion.li key={String(n)} {...item(i)} className="flex items-center justify-between gap-2 rounded-xl border border-line bg-canvas px-3 py-2">
                      <span className="flex items-center gap-2"><UserRound size={14} aria-hidden /><strong>{n}</strong><span className="text-ink-faint">· {r}</span></span>
                      {known ? <span className="text-xs font-semibold text-ok">In CRM</span> : <span className="rounded-full bg-sun px-2 py-0.5 text-xs font-bold text-[#1c1b18]">New</span>}
                    </motion.li>
                  ))}
                </ul>
                <p className="mt-4 text-xs font-bold tracking-wide text-ink-faint uppercase">Agenda</p>
                <motion.p {...item(3)} className="mt-1.5 text-sm text-ink-soft">Which workloads move first · Downtime plan · Budget and sign-off</motion.p>
              </motion.div>
            )}
            {stage === 1 && (
              <motion.div key="brief" {...enter}>
                <p className="text-xs font-bold tracking-wide text-ink-faint uppercase">Questions to ask</p>
                <ol className="mt-2 space-y-2 text-sm">
                  {["What budget has been set aside for this work?", "What is Arjun Mehta’s role in this decision?", "When do you expect to make a decision?"].map((q, i) => (
                    <motion.li key={q} {...item(i)} className="flex gap-2.5"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-sun font-mono text-[0.65rem] font-bold text-[#1c1b18]">{i + 1}</span>{q}</motion.li>
                  ))}
                </ol>
                <motion.div {...item(3)} className="mt-4 flex items-start gap-2.5 rounded-xl border border-bad/25 bg-bad-soft px-3 py-2.5 text-sm text-bad">
                  <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden /><span><strong>Budget not evidenced.</strong> No customer-confirmed budget is recorded.</span>
                </motion.div>
                <motion.p {...item(4)} className="mt-4 text-sm text-ink-soft">
                  Wants billing and ERP moved off old servers.
                  {["F1", "N1"].map((s) => <span key={s} className="ml-1 rounded bg-sun/60 px-1 font-mono text-[0.68rem] font-bold text-[#1c1b18]">{s}</span>)}
                </motion.p>
              </motion.div>
            )}
            {stage === 2 && (
              <motion.div key="call" {...enter}>
                <p className="text-xs font-bold tracking-wide text-ink-faint uppercase">Transcript</p>
                <ul className="mt-2 space-y-3 text-sm">
                  <motion.li {...item(0)} className="text-ink-soft"><span className="block text-[0.7rem] font-semibold text-ink-faint">Priya · our team · 03:05</span>Have you set aside funding for this?</motion.li>
                  <motion.li {...item(1)}>
                    <span className="block text-[0.7rem] font-semibold text-ink-faint">Daniel Reed · customer · 03:18</span>
                    <span className="relative">
                      <motion.span aria-hidden className="absolute inset-x-[-0.15em] bottom-0 h-[0.6em] origin-left rounded-sm bg-sun"
                        initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ delay: 0.7, duration: 0.8, ease: [0.6, 0, 0.2, 1] }} />
                      <span className="relative font-semibold">Our budget is around $50,000</span>
                    </span>, and we need this done by March.
                  </motion.li>
                  <motion.li {...item(2)} className="text-ink-soft"><span className="block text-[0.7rem] font-semibold text-ink-faint">Maria Chen · customer · 04:02</span>Our CTO signs off on the final vendor.</motion.li>
                </ul>
                <motion.p {...item(5)} className="mt-4 flex items-center gap-2 text-sm font-semibold text-ok"><ShieldCheck size={15} aria-hidden /> Quote found word for word, said by the customer</motion.p>
              </motion.div>
            )}
            {stage === 3 && (
              <motion.div key="approve" {...enter}>
                <p className="text-xs font-bold tracking-wide text-ink-faint uppercase">CRM update</p>
                <motion.div {...item(0)} className="mt-2 flex items-center gap-3 rounded-xl border border-line bg-canvas px-3 py-2.5 text-sm">
                  <span className="w-28 font-bold">Budget</span>
                  <span className="text-ink-faint line-through">Unknown</span><span aria-hidden>→</span>
                  <span className="rounded-md bg-sun px-2 py-0.5 font-bold text-[#1c1b18]">$50,000</span>
                </motion.div>
                <motion.div {...item(1)} className="mt-2 flex items-center gap-3 rounded-xl border border-line bg-canvas px-3 py-2.5 text-sm">
                  <span className="w-28 font-bold">Decision-maker</span>
                  <span className="text-ink-faint line-through">Unknown</span><span aria-hidden>→</span>
                  <span className="rounded-md bg-sun px-2 py-0.5 font-bold text-[#1c1b18]">CTO</span>
                </motion.div>
                <motion.p {...item(3)} className="mt-4 flex items-center gap-2 text-sm font-bold">
                  <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ ...spring, delay: 0.5 }} className="grid size-5 place-items-center rounded-full bg-ok text-surface"><Check size={13} strokeWidth={3} /></motion.span>
                  Approved by a manager · CRM updated · logged
                </motion.p>
                <motion.div {...item(4)} className="mt-3 flex flex-wrap gap-2 text-xs font-semibold">
                  <span className="tag"><Mail size={12} aria-hidden /> Follow-up email ready</span>
                  <span className="tag border-ink bg-sun text-[#1c1b18]"><CalendarClock size={12} aria-hidden /> Next meeting: plan it →</span>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <ol className="mt-2 grid grid-cols-4 gap-2">
          {STAGES.map((s, i) => (
            <li key={s}>
              <button type="button" onClick={() => setStage(i)} aria-label={`Show step ${i + 1}: ${s}`} aria-current={stage === i ? "step" : undefined} className="w-full cursor-pointer text-left">
                <span className="block h-1.5 overflow-hidden rounded-full bg-brand-soft">
                  <motion.span className="block h-full origin-left rounded-full bg-ink" initial={false} animate={{ scaleX: stage >= i ? 1 : 0 }} transition={{ duration: 0.5 }} />
                </span>
                <span className={`mt-1.5 block text-xs font-bold transition-colors ${stage === i ? "text-ink" : "text-ink-faint"}`}>{i + 1}. {s}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
