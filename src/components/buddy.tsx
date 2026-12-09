"use client";

import { ArrowLeft, Heart, X } from "lucide-react";
import { AnimatePresence, animate, motion, useMotionValue, useScroll, useSpring, useTransform, useVelocity } from "motion/react";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FAQS } from "@/lib/content/faqs";
import { Beam, type Mood } from "./beam";

const TIPS: Array<[prefix: string, tip: string]> = [
  ["/app/plans", "Tell me who you’re meeting and when. I’ll fetch the facts, the questions and the risks."],
  ["/app/workspace", "Call done? Pick the planned meeting and paste the transcript. I’ll sniff out what the customer actually said."],
  ["/app/meetings", "Tap any piece of evidence and I’ll point to the exact line it came from."],
  ["/app/forecast", "Deals at the top need a leader’s eye first. Every reason shows its data."],
  ["/app/proposals", "Nothing here has touched the CRM yet. You decide what goes in."],
  ["/app/approvals", "These are waiting for a human. That’s you!"],
  ["/app/pipeline", "Deals at the top need attention first."],
  ["/app/reliability", "These numbers are counted from your records, never guessed."],
  ["/app/prep", "Heading into a call? I’ll gather what you know, with sources."],
  ["/app", "Welcome back! Your next meetings are just below."],
  ["/", "I fetch the facts before your meeting and check every quote after it. Drag me around, or give me a pat!"],
];

const tipFor = (path: string) => TIPS.find(([p]) => (p === "/" ? true : path === p || path.startsWith(`${p}/`)))![1];
const SLEEP_AFTER = 45_000;

function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

/** Floating buddy. It says hi on arrival; its answers are the written FAQ, not generated text. */
export function Buddy() {
  const path = usePathname();
  const [view, setView] = useState<"closed" | "hello" | "questions">("closed");
  const [answer, setAnswer] = useState<number | null>(null);
  const [hello, setHello] = useState("Hi");
  const [sleepy, setSleepy] = useState(false);
  const [petted, setPetted] = useState(false);
  const [hearts, setHearts] = useState<number[]>([]);
  const strokes = useRef(0);
  const bounds = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);
  const y = useMotionValue(0);

  // Leans into the direction of scrolling.
  const { scrollY } = useScroll();
  const lean = useSpring(useTransform(useVelocity(scrollY), [-2500, 0, 2500], [-14, 0, 14]), { stiffness: 140, damping: 18 });

  useEffect(() => {
    setHello(greeting());
    setAnswer(null);
    setView("closed");
    // Greet once per area and visit, so the message does not keep covering the page.
    const seen = `beam:${path.startsWith("/app") ? "app" : path}`;
    const open = setTimeout(() => {
      if (sessionStorage.getItem(seen)) return;
      sessionStorage.setItem(seen, "1");
      setView("hello");
    }, 1100);
    const close = setTimeout(() => setView((v) => (v === "hello" ? "closed" : v)), 9000);
    const onScroll = () => window.scrollY > 240 && setView((v) => (v === "hello" ? "closed" : v));
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      clearTimeout(open);
      clearTimeout(close);
      window.removeEventListener("scroll", onScroll);
    };
  }, [path]);

  // Dozes off when nobody is around, and wakes up on any activity.
  useEffect(() => {
    let timer = setTimeout(() => setSleepy(true), SLEEP_AFTER);
    const wake = () => {
      setSleepy(false);
      clearTimeout(timer);
      timer = setTimeout(() => setSleepy(true), SLEEP_AFTER);
    };
    const events = ["pointermove", "keydown", "scroll", "pointerdown"] as const;
    events.forEach((e) => window.addEventListener(e, wake, { passive: true }));
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, wake));
    };
  }, []);

  function toggle() {
    // Fly home to the corner before talking, so the message always fits on screen.
    animate(x, 0, { type: "spring", stiffness: 260, damping: 24 });
    animate(y, 0, { type: "spring", stiffness: 260, damping: 24 });
    setView((v) => (v === "closed" ? "hello" : "closed"));
  }

  function pet() {
    strokes.current += 1;
    if (strokes.current % 14 !== 0) return;
    setPetted(true);
    const heart = Date.now();
    setHearts((h) => [...h.slice(-4), heart]);
    setTimeout(() => setHearts((h) => h.filter((v) => v !== heart)), 1400);
    setTimeout(() => setPetted(false), 1200);
  }

  // Not on sign-in (it has its own greeting beside the form), nor over the Flight SP-101 clip (it has its own Beam,
  // and its captions sit in that corner).
  if (path === "/login" || path === "/flight") return null;

  const mood: Mood | undefined = sleepy ? "sleepy" : petted ? "happy" : undefined;
  const small = path.startsWith("/app");

  return (
    <>
      <div ref={bounds} aria-hidden className="pointer-events-none fixed inset-3 z-40" />
      <motion.div style={{ x, y }} drag dragConstraints={bounds} dragElastic={0.15} dragMomentum={false}
        className="pointer-events-none fixed right-3 bottom-3 z-50 flex flex-col items-end gap-1 sm:right-5 sm:bottom-5 print:hidden">
        <AnimatePresence>
          {view !== "closed" && (
            <motion.div key="panel" role="status" initial={{ opacity: 0, y: 16, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.94 }}
              transition={{ type: "spring", stiffness: 380, damping: 28 }} onPointerDownCapture={(e) => e.stopPropagation()}
              className="pointer-events-auto relative w-[min(19.5rem,calc(100vw-1.5rem))] origin-bottom-right rounded-[1.6rem] rounded-br-md border border-line bg-raised p-4 text-sm" style={{ boxShadow: "var(--shadow-lift)" }}>
              <button type="button" onClick={() => setView("closed")} aria-label="Close Beam’s message" className="absolute top-3 right-3 cursor-pointer rounded-full p-1 text-ink-faint transition-colors hover:bg-canvas hover:text-ink"><X size={15} /></button>
              {view === "hello" && (
                <>
                  <p className="pr-6 font-display text-lg font-semibold">{hello}! I’m Beam <span aria-hidden>👋</span></p>
                  <p className="mt-1 leading-relaxed text-ink-soft">{tipFor(path)}</p>
                  <button type="button" onClick={() => setView("questions")} className="btn-secondary mt-3 !px-3.5 !py-1.5 !text-xs">Ask me something</button>
                </>
              )}
              {view === "questions" && (answer === null ? (
                <>
                  <p className="pr-6 font-semibold">What would you like to know?</p>
                  <ul className="mt-2 max-h-64 space-y-0.5 overflow-y-auto" data-lenis-prevent>
                    {FAQS.map((f, i) => <li key={f.q}><button type="button" onClick={() => setAnswer(i)} className="w-full cursor-pointer rounded-xl px-3 py-2 text-left text-[0.82rem] transition-colors hover:bg-brand-soft">{f.q}</button></li>)}
                  </ul>
                </>
              ) : (
                <motion.div initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }}>
                  <button type="button" onClick={() => setAnswer(null)} className="link flex cursor-pointer items-center gap-1 text-xs"><ArrowLeft size={13} /> Questions</button>
                  <p className="mt-2 font-semibold">{FAQS[answer]!.q}</p>
                  <p className="mt-1 leading-relaxed text-ink-soft">{FAQS[answer]!.a}</p>
                </motion.div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        <motion.button type="button" onTap={toggle} onPointerMove={pet} whileHover={{ scale: 1.08 }} whileDrag={{ scale: 1.15, cursor: "grabbing" }}
          aria-label="Talk to Beam" aria-expanded={view !== "closed"} style={{ rotate: lean }}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), toggle())}
          className="pointer-events-auto relative cursor-grab touch-none rounded-full">
          <Beam size={small ? 64 : 80} interactive mood={mood} className="max-sm:size-16" />
          <AnimatePresence>
            {hearts.map((h, i) => (
              <motion.span key={h} aria-hidden className="absolute top-0 left-1/2 text-[#ff6f86]" initial={{ opacity: 0, y: 0, x: -8 + i * 6, scale: 0.4 }}
                animate={{ opacity: [0, 1, 0], y: -54, scale: 1.1 }} exit={{ opacity: 0 }} transition={{ duration: 1.3, ease: "easeOut" }}>
                <Heart size={16} fill="currentColor" />
              </motion.span>
            ))}
          </AnimatePresence>
        </motion.button>
      </motion.div>
    </>
  );
}
