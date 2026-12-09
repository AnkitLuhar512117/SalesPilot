"use client";

import { AlertTriangle, CalendarClock, Check, ChevronDown, FileText, HelpCircle, Mail, TrendingDown, UserRound } from "lucide-react";
import { AnimatePresence, motion, useInView, useMotionValueEvent, useReducedMotion, useScroll } from "motion/react";
import Lenis from "lenis";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { FAQS } from "@/lib/content/faqs";
import { Beam } from "./beam";

const ease = [0.2, 0.8, 0.2, 1] as const;

/** Momentum scrolling for the marketing pages. Off when the visitor prefers reduced motion. */
export function SmoothScroll() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const lenis = new Lenis({ autoRaf: true, anchors: { offset: -80 }, lerp: 0.11 });
    return () => lenis.destroy();
  }, []);
  return null;
}

/** Fades and lifts content in once, when it scrolls into view. */
export function Rise({ children, delay = 0, className = "", y = 28 }: { children: ReactNode; delay?: number; className?: string; y?: number }) {
  const reduce = useReducedMotion();
  return (
    <motion.div className={className} initial={reduce ? false : { opacity: 0, y }} whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "0px 0px -10% 0px" }} transition={{ duration: 0.8, delay: delay / 1000, ease }}>
      {children}
    </motion.div>
  );
}

/* ---------- The loop ---------- */

const STEPS = [
  ["Before: plan the meeting", "Pick a deal from the CRM or add a new company. Add who’s coming, the agenda, the time and anything you know about them."],
  ["Get a brief you can trust", "Questions to ask, risks, next actions and what the CRM already knows. Every fact names its source, and anything the CRM doesn’t know is called out."],
  ["After: add the transcript", "Paste it or upload one of nine file formats. Each quote is checked word for word, and only the customer’s own words can prove a customer fact."],
  ["Approve, follow up, go again", "A manager approves the CRM update with a short code. Follow-up email and message are drafted from the quotes. Then plan the next meeting — the loop starts again, from a better record."],
] as const;

function StepVisual({ step }: { step: number }) {
  const item = (i: number) => ({ initial: { opacity: 0, x: -14 }, animate: { opacity: 1, x: 0 }, transition: { delay: 0.12 * i, duration: 0.5, ease } });
  if (step === 0) {
    return (
      <div className="space-y-3">
        <motion.div {...item(0)} className="flex items-center gap-3 rounded-2xl border border-line bg-canvas p-4">
          <span className="grid size-11 place-items-center rounded-xl border-2 border-ink bg-sun text-[#1c1b18]"><CalendarClock size={20} /></span>
          <span className="text-sm"><span className="block font-bold">Migration scoping call</span><span className="text-ink-faint">Thursday · 09:00 · 45 min</span></span>
        </motion.div>
        {[["Daniel Reed", "Head of IT", "Customer"], ["Arjun Mehta", "Finance Director", "Customer"], ["Priya Sharma", "Account Executive", "Our team"]].map(([n, r, s], i) => (
          <motion.div key={n} {...item(i + 1)} className="flex items-center justify-between rounded-xl border border-line px-4 py-2.5 text-sm">
            <span className="flex items-center gap-2"><UserRound size={14} /><span className="font-semibold">{n}</span><span className="text-ink-faint">· {r}</span></span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${s === "Customer" ? "bg-sun text-[#1c1b18]" : "bg-brand-soft text-ink-soft"}`}>{s}</span>
          </motion.div>
        ))}
        <motion.p {...item(4)} className="rounded-xl border border-dashed border-ink/30 px-4 py-2.5 text-sm text-ink-soft">Agenda: workloads to move first · downtime plan · budget</motion.p>
      </div>
    );
  }
  if (step === 1) {
    return (
      <div className="space-y-2.5">
        {[[HelpCircle, "Ask", "What budget has been set aside for this work?"], [HelpCircle, "Ask", "What is Arjun Mehta’s role in this decision?"], [AlertTriangle, "Risk", "Decision-maker unknown — rule R04"], [Check, "Do next", "Identify stakeholders and the decision-maker"]].map(([Icon, k, v], i) => {
          const I = Icon as typeof HelpCircle;
          return (
            <motion.div key={String(v)} {...item(i)} className="flex items-start gap-3 rounded-xl border border-line bg-raised p-3.5 text-sm">
              <I size={16} className="mt-0.5 shrink-0" /><span><span className="mr-1.5 font-bold">{String(k)}:</span>{String(v)}</span>
            </motion.div>
          );
        })}
        <motion.p {...item(4)} className="text-xs text-ink-soft">Sources: <span className="rounded bg-sun/60 px-1 font-mono font-bold text-[#1c1b18]">F1</span> CRM account · <span className="rounded bg-sun/60 px-1 font-mono font-bold text-[#1c1b18]">P2</span> your plan · <span className="rounded bg-sun/60 px-1 font-mono font-bold text-[#1c1b18]">N1</span> account note</motion.p>
      </div>
    );
  }
  if (step === 2) {
    return (
      <div className="space-y-2.5">
        <motion.div {...item(0)} className="flex items-center gap-3 rounded-2xl border-2 border-dashed border-ink/25 p-4">
          <FileText size={20} /><span className="text-sm"><span className="block font-bold">scoping-call.vtt</span><span className="text-ink-faint">Linked to “Migration scoping call”</span></span>
        </motion.div>
        {[[true, "Quote found word for word"], [true, "Said by the customer, not the sales team"], [true, "$50,000 matches the quote"], [false, "“March” is a delivery date, not a close date"]].map(([ok, t], i) => (
          <motion.div key={String(t)} {...item(i + 1)} className={`flex items-center gap-3 rounded-xl px-4 py-3 text-sm ${ok ? "bg-ok-soft" : "bg-warn-soft"}`}>
            <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 400, damping: 15, delay: 0.15 * i + 0.3 }}
              className={`grid size-6 shrink-0 place-items-center rounded-full ${ok ? "bg-ok text-surface" : "bg-warn text-surface"}`}>{ok ? <Check size={14} strokeWidth={3} /> : <AlertTriangle size={13} />}</motion.span>
            <span className={ok ? "text-ok" : "text-warn"}>{t}</span>
          </motion.div>
        ))}
      </div>
    );
  }
  return (
    <div>
      <motion.p {...item(0)} className="text-sm font-semibold text-ink-soft">Type the code to confirm</motion.p>
      <div className="mt-3 flex gap-2">
        {"482193".split("").map((d, i) => (
          <motion.span key={i} initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 + i * 0.1, type: "spring", stiffness: 380, damping: 18 }}
            className="grid h-12 w-10 place-items-center rounded-xl border-2 border-ink bg-raised font-mono text-lg font-bold">{d}</motion.span>
        ))}
      </div>
      <motion.div {...item(6)} className="mt-5 space-y-2 text-sm">
        <p className="flex items-center gap-2.5 rounded-xl bg-ok-soft px-3 py-2.5 font-semibold text-ok"><Check size={15} /> CRM updated, read back and logged</p>
        <p className="flex items-center gap-2.5 rounded-xl border border-line px-3 py-2.5"><Mail size={15} /> Follow-up email and short message drafted</p>
        <p className="flex items-center gap-2.5 rounded-xl border-2 border-ink bg-sun px-3 py-2.5 font-semibold text-[#1c1b18]"><CalendarClock size={15} /> Plan the next meeting → back to step 1</p>
      </motion.div>
    </div>
  );
}

function StepCopy({ index }: { index: number }) {
  const [title, text] = STEPS[index]!;
  return (
    <>
      <p className="inline-grid size-9 place-items-center rounded-full border-2 border-ink bg-sun font-mono text-sm font-bold text-[#1c1b18]">{index + 1}</p>
      <h3 className="mt-3 font-display text-3xl font-medium tracking-tight sm:text-4xl">{title}</h3>
      <p className="mt-3 max-w-md leading-relaxed text-ink-soft">{text}</p>
    </>
  );
}

/** The step reached so far, 0 to count - 1, from how far the page has scrolled through `ref`'s block. */
function usePinnedStep(ref: React.RefObject<HTMLElement | null>, count: number) {
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });
  const [step, setStep] = useState(0);
  useMotionValueEvent(scrollYProgress, "change", (v) => setStep(Math.min(count - 1, Math.max(0, Math.floor(v * count)))));
  return step;
}

export function HowItWorks() {
  const ref = useRef<HTMLDivElement>(null);
  const active = usePinnedStep(ref, STEPS.length);
  return (
    <>
      {/* Phones and tablets: the steps one under another, each with its picture. */}
      <ol className="lg:hidden">
        {STEPS.map((_, i) => <li key={i} className="py-6"><StepCopy index={i} /><div className="card mt-6 p-5"><StepVisual step={i} /></div></li>)}
      </ol>
      {/* Large screens: the block holds still while you scroll through it, one step per stretch of scrolling, with the
          text and the picture centred on the same line. */}
      <div ref={ref} className="relative hidden lg:block" style={{ height: `${STEPS.length * 75 + 25}vh` }}>
        <div className="sticky top-[4.5rem] flex h-[calc(100vh-4.5rem)] items-center">
          <div className="grid w-full grid-cols-[1fr_1.05fr] items-center gap-16">
            <div className="min-h-[15rem]">
              <AnimatePresence mode="wait">
                <motion.div key={active} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: 0.35, ease }}>
                  <StepCopy index={active} />
                </motion.div>
              </AnimatePresence>
            </div>
            <div className="relative overflow-hidden rounded-[1.75rem] border-2 border-ink bg-surface p-7 shadow-[8px_8px_0_0_var(--ink)]">
              <div className="mb-6 flex items-center justify-between">
                <div className="flex gap-1.5">{STEPS.map((_, i) => <motion.span key={i} className="h-1.5 rounded-full bg-ink" animate={{ width: i === active ? 28 : 8, opacity: i <= active ? 1 : 0.2 }} />)}</div>
                <Beam size={48} mood={active === 3 ? "happy" : undefined} />
              </div>
              <div className="min-h-[19rem]">
                <AnimatePresence mode="wait">
                  <motion.div key={active} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: 0.35, ease }}>
                    <StepVisual step={active} />
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

/* ---------- For leaders ---------- */

// An invented example of the leaders’ view. Figures are illustrative, not results.
const SLIP_EXAMPLE = [
  ["Globex Analytics Rollout", "$90,000", "Likely to slip", "Close date keeps moving", "The expected close date has changed 2 times.", "bad"],
  ["Umbrella Reporting Upgrade", "$40,000", "Likely to slip", "Customer has gone quiet", "The last recorded interaction was 27 days ago.", "bad"],
  ["Acme Cloud Transformation", "$55,000", "At risk", "No decision-maker on record", "Nobody who can approve the purchase is recorded.", "warn"],
] as const;

export function LeadersPreview() {
  return (
    <div className="relative rounded-[1.75rem] border-2 border-ink bg-surface p-5 shadow-[8px_8px_0_0_var(--ink)] sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 font-bold"><TrendingDown size={18} /> Deals at risk · next 90 days</p>
        <span className="text-xs text-ink-faint">Example data</span>
      </div>
      <div className="mt-5 grid grid-cols-3 gap-2 text-center">
        {[["2", "likely to slip", "bg-bad-soft text-bad"], ["1", "at risk", "bg-warn-soft text-warn"], ["1", "on track", "bg-ok-soft text-ok"]].map(([n, l, c], i) => (
          <motion.div key={l} initial={{ opacity: 0, y: 10 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.1, ease }} className={`rounded-xl px-2 py-3 ${c}`}>
            <p className="font-display text-3xl font-medium">{n}</p><p className="text-xs font-semibold">{l}</p>
          </motion.div>
        ))}
      </div>
      <ul className="mt-5 space-y-2.5">
        {SLIP_EXAMPLE.map(([deal, amount, outlook, reason, detail, tone], i) => (
          <motion.li key={deal} initial={{ opacity: 0, x: 16 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }} transition={{ delay: 0.25 + i * 0.12, duration: 0.5, ease }}
            className="rounded-xl border border-line bg-canvas p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-bold">{deal}</span>
              <span className="flex items-center gap-2"><span className="font-semibold tabular-nums">{amount}</span><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${tone === "bad" ? "bg-bad-soft text-bad" : "bg-warn-soft text-warn"}`}>{outlook}</span></span>
            </div>
            <p className="mt-1.5 text-sm"><span className="font-semibold">Why: </span><span className="marker">{reason}</span><span className="text-ink-soft"> — {detail}</span></p>
          </motion.li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- Features ---------- */

const FEATURES = [
  ["Your brief, waiting for you", "Goals, budget, risks and the questions worth asking, ready before you join the call."],
  ["Receipts for every fact", "Each line points to where it came from. When the CRM doesn’t know something, the brief says so instead of guessing."],
  ["The customer’s own words, verified", "Every proposed update carries the exact quote, who said it and when, checked against the transcript."],
  ["The follow-up, already written", "An email and a short message drafted from what was promised, addressed To and CC the people who were there."],
  ["The next meeting, already drafted", "Confirm it once: it’s booked with Google Meet and the invitations go out, with the time shown for both sides."],
  ["A person signs off every change", "Nothing reaches the CRM until someone approves it with a one-time code. Not even the AI can skip that."],
] as const;

/** The same jobs around a client call, done the usual way and with SalesPilot. Steps, not minutes: nothing here was timed. */
const OLD_NEW = [
  ["Getting ready", "Search the inbox, old notes and the CRM to piece the client back together", "Open the brief: what they want, what’s at risk, what to ask"],
  ["Remembering what was said", "Rely on memory, or replay the recording to find who promised what", "Drop in the transcript; every quote is checked word for word"],
  ["Updating the CRM", "Type it in by hand, later, if there’s time", "Review the proposed update and approve it with a code"],
  ["Following up", "Write the email from scratch and work out who to copy", "Send the drafted email, already addressed"],
  ["Booking the next meeting", "Write the invite and convert time zones yourself", "Confirm the draft: booked with Google Meet, shown in both time zones"],
] as const;

export function BeforeAfter() {
  return (
    <div className="overflow-hidden rounded-[1.75rem] border-2 border-ink">
      <div className="hidden grid-cols-[0.8fr_1.1fr_1.1fr] bg-ink text-xs font-bold tracking-[0.12em] text-canvas uppercase md:grid">
        <p className="px-6 py-3">The job</p><p className="px-6 py-3">The usual way</p><p className="px-6 py-3">With SalesPilot</p>
      </div>
      {OLD_NEW.map(([job, before, after], i) => (
        <Rise key={job} delay={i * 60} y={10} className="grid border-t border-line first:border-t-0 md:grid-cols-[0.8fr_1.1fr_1.1fr] md:first:border-t-0">
          <p className="bg-surface px-6 pt-5 font-bold md:py-5">{job}</p>
          <p className="bg-surface px-6 py-2 text-sm text-ink-soft md:py-5">{before}</p>
          <p className="bg-sun/25 px-6 pt-2 pb-5 text-sm font-medium md:bg-sun/20 md:py-5"><Check size={14} aria-hidden className="mr-1.5 inline align-[-2px]" />{after}</p>
        </Rise>
      ))}
    </div>
  );
}

export function Features() {
  return (
    <div className="grid gap-px overflow-hidden rounded-[1.75rem] border-2 border-ink bg-ink sm:grid-cols-2 lg:grid-cols-3">
      {FEATURES.map(([title, text], i) => (
        <Rise key={title} delay={(i % 3) * 80} y={14} className="group bg-surface p-7 transition-colors hover:bg-sun hover:text-[#1c1b18]">
          <p className="font-mono text-xs font-bold text-ink-faint group-hover:text-[#1c1b18]/70">0{i + 1}</p>
          <h3 className="mt-3 text-lg font-bold">{title}</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-soft group-hover:text-[#1c1b18]/80">{text}</p>
        </Rise>
      ))}
    </div>
  );
}

/* ---------- Roles ---------- */

const ROLES = [
  ["Sales people", "Show up briefed. Leave the paperwork to SalesPilot.", ["A brief before every meeting: goals, budget, risks, questions", "Upload the recording or transcript; follow-ups addressed to the right people", "The next meeting drafted, then booked with Google Meet in one click"]],
  ["Sales managers", "Check the facts, approve the update, coach the deal.", ["Approve CRM updates with the customer’s quote right beside them", "Deals at risk, ranked, with the reason and the next step", "Ask the Copilot what’s going on with any client"]],
  ["Leadership", "See the real pipeline, not the hopeful one.", ["Every client’s timeline and map in one place", "Value at risk by reason, before the quarter ends", "Approve updates, with an audit trail behind every change"]],
] as const;

const ROLE_SECONDS = 6;

export function Roles() {
  const [tab, setTab] = useState(0);
  const [held, setHeld] = useState(false);
  const [round, setRound] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: "-20% 0px -20% 0px" });
  const reduce = useReducedMotion();
  // Moves on only while the section is on screen and nobody is pointing at it or using it with the keyboard.
  const running = inView && !held && !reduce;
  useEffect(() => {
    if (!running) return;
    const id = setTimeout(() => setTab((t) => (t + 1) % ROLES.length), ROLE_SECONDS * 1000);
    return () => clearTimeout(id);
  }, [running, tab, round]);
  const choose = (i: number) => { setTab(i); setRound((r) => r + 1); };
  const [, lead, points] = ROLES[tab]!;
  return (
    <div ref={ref} onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <div role="tablist" aria-label="Roles" className="inline-flex rounded-full border border-line bg-surface p-1">
        {ROLES.map(([name], i) => (
          <button key={name} role="tab" type="button" aria-selected={tab === i} onClick={() => choose(i)}
            className={`relative cursor-pointer overflow-hidden rounded-full px-4 py-2 text-sm font-semibold transition-colors sm:px-5 ${tab === i ? "text-on-brand" : "text-ink-soft hover:text-ink"}`}>
            {tab === i && <motion.span layoutId="role-pill" className="absolute inset-0 rounded-full bg-brand" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
            {tab === i && running && (
              <motion.span key={`${tab}-${round}`} aria-hidden className="absolute bottom-0 left-0 h-[3px] w-full origin-left bg-sun"
                initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: ROLE_SECONDS, ease: "linear" }} />
            )}
            <span className="relative">{name}</span>
          </button>
        ))}
      </div>
      <AnimatePresence mode="wait">
        <motion.div key={tab} role="tabpanel" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.35, ease }}
          className="mt-8 grid gap-8 lg:grid-cols-[1fr_1.2fr] lg:items-center">
          <p className="font-display text-3xl leading-tight font-medium tracking-tight sm:text-4xl">{lead}</p>
          <ul className="space-y-3">
            {points.map((p, i) => (
              <motion.li key={p} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.08 * i + 0.1, ease }}
                className="card flex items-center gap-3.5 px-5 py-4 text-[0.95rem]">
                <span className="grid size-7 shrink-0 place-items-center rounded-full border-2 border-ink bg-sun text-[#1c1b18]"><Check size={14} strokeWidth={3} /></span>{p}
              </motion.li>
            ))}
          </ul>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/* ---------- Principles ---------- */

const PRINCIPLES = ["SalesPilot proposes.", "Evidence supports.", "Rules check.", "You approve.", "Everything is recorded."];

/** The intro on the left, the principles on the right; scrolling lights them one at a time, from the first. */
export function SafetyStory({ intro }: { intro: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const pinned = usePinnedStep(ref, PRINCIPLES.length);
  const listRef = useRef<HTMLOListElement>(null);
  // Phones: no holding still; a principle lights once it has scrolled up past the middle of the screen.
  const { scrollYProgress } = useScroll({ target: listRef, offset: ["start 0.75", "end 0.5"] });
  const [flowing, setFlowing] = useState(0);
  useMotionValueEvent(scrollYProgress, "change", (v) => setFlowing(Math.min(PRINCIPLES.length - 1, Math.max(0, Math.floor(v * PRINCIPLES.length)))));
  const [large, setLarge] = useState(false);
  useEffect(() => {
    const query = matchMedia("(min-width: 64rem)");
    const update = () => setLarge(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const reduce = useReducedMotion();
  const active = reduce ? PRINCIPLES.length - 1 : large ? pinned : flowing;
  return (
    <div ref={ref} className="relative lg:h-[230vh]">
      <div className="lg:sticky lg:top-[4.5rem] lg:flex lg:h-[calc(100vh-4.5rem)] lg:items-center">
        <div className="grid w-full gap-14 lg:grid-cols-2 lg:items-center">
          <div>{intro}</div>
          <ol ref={listRef} className="relative space-y-5 pl-10">
            <span aria-hidden className="absolute top-2 bottom-2 left-[0.6rem] w-0.5 bg-line" />
            <motion.span aria-hidden className="absolute top-2 bottom-2 left-[0.6rem] w-0.5 origin-top bg-ink" initial={false}
              animate={{ scaleY: active / (PRINCIPLES.length - 1) }} transition={{ duration: 0.45, ease }} />
            {PRINCIPLES.map((p, i) => (
              <motion.li key={p} initial={false} animate={{ opacity: i <= active ? 1 : 0.3 }} transition={{ duration: 0.35, ease }}
                className="relative font-display text-3xl font-medium tracking-tight sm:text-[2.6rem]">
                <motion.span aria-hidden initial={false} animate={{ scale: i <= active ? 1 : 0.4 }} transition={{ duration: 0.35, ease }}
                  className="absolute top-1/2 -left-10 -ml-[0.1rem] size-4 -translate-y-1/2 rounded-full border-2 border-ink bg-sun" />
                {p}
              </motion.li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}

/* ---------- FAQ ---------- */

export function Faq({ limit }: { limit?: number }) {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div className="divide-y divide-line border-y border-line">
      {FAQS.slice(0, limit).map((f, i) => (
        <div key={f.q}>
          <h3>
            <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}
              className="group flex w-full cursor-pointer items-center justify-between gap-6 py-5 text-left text-[1.05rem] font-bold">
              {f.q}
              <motion.span animate={{ rotate: open === i ? 180 : 0 }} className={`grid size-8 shrink-0 place-items-center rounded-full border-2 border-ink transition-colors ${open === i ? "bg-sun text-[#1c1b18]" : "bg-surface text-ink group-hover:bg-sun group-hover:text-[#1c1b18]"}`}><ChevronDown size={17} /></motion.span>
            </button>
          </h3>
          <AnimatePresence initial={false}>
            {open === i && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.35, ease }} className="overflow-hidden">
                <p className="max-w-2xl pb-6 leading-relaxed text-ink-soft">{f.a}</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ))}
    </div>
  );
}

/** A friendly closing Beam that waves when it comes into view. */
export function WavingBeam({ size = 150 }: { size?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.6 });
  return <div ref={ref}><Beam size={size} wave={inView} interactive /></div>;
}

