"use client";

/**
 * The tour, as a short "flight" with Beam the pilot pup: a boarding pass, then one stop for each page in the person's
 * menu, each lit up in the menu, with a plane moving along the flight path. Every role has its own tour (a sales
 * person's day is not a leader's), visiting only the pages that role has. It opens by itself the first time someone
 * uses a role: after signing up, after a promotion or any role change (stops new to them are marked), and in a guest
 * workspace the first time each role is tried with "View as". Remembered on the account, per role. It can be started
 * again from the Tour button. Keyboard: arrows move between stops, Escape closes. Respects reduced motion.
 */
import { Compass, Plane, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Beam, type Mood } from "./beam";
import { api } from "./client";
import type { Role } from "@/lib/domain/types";

interface Step { target?: string; code: string; title: string; body: string; fresh?: boolean; cta?: { label: string; href: string } }
type Copy = { code: string; title: string | Partial<Record<Role, string>>; body: string | Partial<Record<Role, string>> & { other: string } };

const START_EVENT = "sp:tour";
const ROLE_NAME: Record<Role, string> = { rep: "Sales person", manager: "Sales manager", leadership: "Leadership", admin: "Workspace admin" };

/** What each page is for, in that role's words. */
const PAGES: Record<string, Copy> = {
  "/app": {
    code: "HOM", title: { rep: "Your day", manager: "Team today", admin: "Team today", leadership: "Pipeline overview" },
    body: {
      rep: "Your home page: upcoming meetings, what to do next (briefs to prepare, drafted meetings to confirm) and your CRM updates waiting for a manager.",
      leadership: "Open pipeline value, the deals likely to slip and why, and how far the CRM can be trusted, on one page.",
      other: "What’s waiting for your approval, the deals at high risk, and the team’s open pipeline by stage.",
    },
  },
  "/app/plans": {
    code: "PLN", title: "Before the meeting",
    body: "Plan a meeting with a new or existing client and get a brief: who’s coming, their goals and budget, questions to ask, risks, and where every fact came from. Book it with Google Meet; if plans change, reschedule or cancel and attendees get the update.",
  },
  "/app/workspace": {
    code: "AFT", title: "After the call",
    body: "Paste or upload the transcript, or a recording. SalesPilot works out who is speaking, pulls out budgets, dates, decision-makers and promises, each with the exact quote, and drafts the follow-up email and the next meeting.",
  },
  "/app/meetings": {
    code: "MTG", title: "Meetings",
    body: {
      rep: "Every call you’ve added: the summary, the follow-up email to send, the CRM changes proposed and what’s still open.",
      leadership: "Every call you and your team have had: the summary, what the client said word for word, promises on both sides and the update it led to.",
      other: "Every call the team has added: the summary, the follow-up email, the proposed CRM changes and what’s still open.",
    },
  },
  "/app/proposals": {
    code: "UPD", title: "CRM proposals",
    body: {
      rep: "The CRM updates you prepared, with the quote behind every change. A sales manager or leadership approves them; nothing in the CRM changes until then. Follow their status here.",
      other: "Every CRM update the team prepared and where it stands: waiting, applied, rejected, or stopped because the record changed in the meantime.",
    },
  },
  "/app/approvals": {
    code: "APR", title: "Approval center",
    body: "Check each proposed change against the client’s own words, edit it or leave it out, then approve with a one-time code (or a code from your phone). Updates from your own meetings need someone else’s approval.",
  },
  "/app/clients": { code: "MAP", title: "Clients", body: "Each client on one page: a map of the people and the deal, and a timeline of meetings, promises on both sides and every approved change." },
  "/app/deals": { code: "CRM", title: "Accounts, contacts and deals", body: "The CRM itself. Accounts are companies, contacts are their people, deals are what you’re selling them. These records change only through an approved update." },
  "/app/forecast": { code: "RSK", title: "Deals at risk", body: "Deals likely to slip in the next 90 days, each with its reasons: no next step, no decision-maker, a close date already passed. Worked out from the CRM by fixed rules, not guesses." },
  "/app/pipeline": {
    code: "HLT", title: "Pipeline health",
    body: { rep: "How healthy each of your deals is, and what’s missing to move it forward.", other: "The health of every open deal, and what’s missing to move each one forward." },
  },
  "/app/prep": {
    code: "BRF", title: "Deal brief",
    body: { leadership: "A one-page brief on any deal before you join an important call, with the source of every fact.", other: "A one-page brief on any deal before you speak to the client, with the source of every fact." },
  },
  "/app/reliability": { code: "REL", title: "CRM reliability", body: "How complete and up to date the CRM is: which fields are missing or stale, deal by deal, so you know which numbers to trust." },
  "/app/activity": { code: "LOG", title: "Audit & activity", body: "Who changed what, and when: every approval, rejection and CRM write, in a record that can’t be edited. The hash chain shows if anything was tampered with." },
  "/app/integrations": { code: "INT", title: "Integrations", body: "The built-in CRM is live. Outside CRMs aren’t connected yet; the plain HTTP tools other systems can use are listed here." },
  "/app/copilot": {
    code: "COP", title: "Ask the Copilot",
    body: {
      rep: "Ask in plain words: “What should I do next?”, “What did the client promise?” It answers from your records and links to them.",
      leadership: "Ask in plain words: “Which deals might slip this quarter?”, “How is the pipeline?” Answers come from the records, with links.",
      other: "Ask in plain words: “What’s waiting for approval?”, “Which deals are at risk?” It can show an approval card; you still approve with a code.",
    },
  },
  "/app/settings": {
    code: "SET", title: "Settings",
    body: {
      rep: "Your time zone, the currency you see money in, and Google Calendar for booking meetings.",
      manager: "Your time zone, currency and calendar; invite your sales people; turn on a phone code for approvals.",
      leadership: "Your time zone and currency, invite people, and turn on a phone code for approvals.",
      admin: "Manage people: invite them, change roles (with their deals handed over), remove someone who left, require a phone code for every approver. Plus your own time zone, currency and calendar.",
      other: "Your time zone, currency and calendar.",
    },
  },
};

/** The order each role's flight visits its pages: what matters most in that role comes first. */
const ORDER: Record<Role, string[]> = {
  rep: ["/app", "/app/plans", "/app/workspace", "/app/meetings", "/app/proposals", "/app/clients", "/app/deals", "/app/pipeline", "/app/prep", "/app/copilot", "/app/integrations", "/app/settings"],
  manager: ["/app", "/app/approvals", "/app/proposals", "/app/forecast", "/app/pipeline", "/app/reliability", "/app/plans", "/app/workspace", "/app/meetings", "/app/clients", "/app/deals", "/app/prep", "/app/activity", "/app/copilot", "/app/integrations", "/app/settings"],
  leadership: ["/app", "/app/forecast", "/app/pipeline", "/app/reliability", "/app/approvals", "/app/proposals", "/app/plans", "/app/workspace", "/app/meetings", "/app/clients", "/app/deals", "/app/prep", "/app/activity", "/app/copilot", "/app/integrations", "/app/settings"],
  admin: ["/app", "/app/approvals", "/app/proposals", "/app/forecast", "/app/pipeline", "/app/reliability", "/app/plans", "/app/workspace", "/app/meetings", "/app/clients", "/app/deals", "/app/prep", "/app/activity", "/app/copilot", "/app/integrations", "/app/settings"],
};

function landing(role: Role, isDemo: boolean, pages: string[]): Step {
  const has = (href: string) => pages.includes(href);
  if (role === "leadership" && has("/app/forecast")) return { code: "ARR", title: "You’ve landed", body: "Start with the deals that might slip, then the updates waiting for your approval.", cta: { label: "See deals at risk", href: "/app/forecast" } };
  if (role === "admin" && !isDemo && has("/app/settings")) return { code: "ARR", title: "You’ve landed", body: "Invite your team and give each person the role that fits: sales person, sales manager or leadership.", cta: { label: "Invite your team", href: "/app/settings" } };
  if (role !== "rep" && has("/app/approvals")) return { code: "ARR", title: "You’ve landed", body: isDemo ? "Updates from the sample calls are waiting for a decision. Try approving one: the code shows on screen in a guest workspace." : "Start where you add the most: the updates waiting for your approval.", cta: { label: "Open the Approval center", href: "/app/approvals" } };
  if (isDemo && has("/app/workspace")) return { code: "ARR", title: "You’ve landed", body: "This guest workspace has fictional companies to explore. Try an example call under After the call, or plan a meeting.", cta: { label: "Try an example call", href: "/app/workspace" } };
  if (has("/app/plans")) return { code: "ARR", title: "You’ve landed", body: "Start with your next client meeting: plan it and read the brief.", cta: { label: "Plan a meeting", href: "/app/plans/new" } };
  return { code: "ARR", title: "You’ve landed", body: "Everything in your menu is now familiar. Restart the tour any time from the Tour button." };
}

export function stepsFor(role: Role, pages: string[], fresh: string[], isDemo: boolean): Step[] {
  const pick = (v: Copy["title"] | Copy["body"]) => (typeof v === "string" ? v : (v as Record<string, string>)[role] ?? (v as Record<string, string>).other ?? "");
  const stops = ORDER[role].filter((href) => pages.includes(href) && PAGES[href]).map((href): Step => {
    const copy = PAGES[href]!;
    return { target: href, code: copy.code, title: pick(copy.title), body: pick(copy.body), fresh: fresh.includes(href) };
  });
  return [...stops, landing(role, isDemo, pages)];
}

const visible = (el: Element | null): el is HTMLElement => {
  if (!(el instanceof HTMLElement)) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
};

export function Tour({ role, pages, fresh, roleChanged, name, isDemo, seen }: {
  role: Role; pages: string[]; fresh: string[]; roleChanged: boolean; name: string; isDemo: boolean; seen: boolean;
}) {
  const router = useRouter();
  const marked = useRef(seen);
  // Kept on the account, per role: guests too, since each guest workspace is its own guest account.
  const remember = useCallback(() => {
    if (marked.current) return;
    marked.current = true;
    void api("profile/tour-seen", { method: "POST" }).catch(() => { marked.current = false; });
  }, []);
  const [open, setOpen] = useState(false);
  /** -1 is the boarding pass; 0.. are the stops. */
  const [index, setIndex] = useState(-1);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const steps = stepsFor(role, pages, roleChanged ? fresh : [], isDemo);
  const step = index >= 0 ? steps[Math.min(index, steps.length - 1)]! : null;
  const minutes = Math.max(1, Math.round(((steps.length - 1) * 7) / 60));

  const close = useCallback(() => {
    setOpen(false);
    remember();
  }, [remember]);

  // The first time in this role: start once. Automated browsers are skipped so the tour never blocks tests.
  useEffect(() => {
    const start = () => { setIndex(-1); setOpen(true); };
    window.addEventListener(START_EVENT, start);
    const timer = !seen && !navigator.webdriver ? setTimeout(start, 700) : undefined;
    return () => { window.removeEventListener(START_EVENT, start); if (timer) clearTimeout(timer); };
  }, [seen]);

  // Find and follow the highlighted item.
  useLayoutEffect(() => {
    if (!open) return;
    const target = step?.target;
    const find = () => {
      const el = target ? document.querySelector(`[data-tour="${target}"]`) : null;
      setRect(visible(el) ? el.getBoundingClientRect() : null);
    };
    const el = target ? document.querySelector(`[data-tour="${target}"]`) : null;
    if (visible(el)) el.scrollIntoView({ block: "nearest" });
    find();
    window.addEventListener("resize", find);
    window.addEventListener("scroll", find, true);
    return () => { window.removeEventListener("resize", find); window.removeEventListener("scroll", find, true); };
  }, [open, step?.target]);

  useEffect(() => {
    if (!open) return;
    card.current?.focus();
  }, [open, index]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight") setIndex((i) => Math.min(i + 1, steps.length - 1));
      else if (e.key === "ArrowLeft") setIndex((i) => Math.max(i - 1, -1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close, steps.length]);

  if (!open) return null;
  const last = index === steps.length - 1;
  const pad = 6;
  const width = Math.min(index === -1 ? 400 : 360, window.innerWidth - 24);
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
  // Centred without a transform: the card's entry animation uses transform and would undo it.
  let style: React.CSSProperties = { position: "fixed", width, left: Math.max(12, (window.innerWidth - width) / 2), top: Math.max(12, Math.min(window.innerHeight * 0.14, window.innerHeight - 480)) };
  if (rect) {
    const roomRight = rect.right + 16 + width <= window.innerWidth - 12;
    style = roomRight
      ? { position: "fixed", width, left: rect.right + 16, top: clamp(rect.top - 8, 12, window.innerHeight - 430) }
      : { position: "fixed", width, left: clamp(rect.left, 12, window.innerWidth - width - 12), top: rect.bottom + 440 < window.innerHeight ? rect.bottom + 12 : Math.max(12, rect.top - 440) };
  }

  const mood: Mood = index === -1 || last ? "happy" : "idle";
  const next = () => setIndex((i) => Math.min(i + 1, steps.length - 1));

  return (
    <div className="fixed inset-0 z-[70]" data-lenis-prevent>
      {rect ? (
        <div aria-hidden className="pointer-events-none fixed rounded-xl ring-2 ring-sun transition-all duration-300 motion-reduce:transition-none"
          style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2, boxShadow: "0 0 0 9999px rgba(20,18,14,0.6)" }} />
      ) : (
        <div aria-hidden className="fixed inset-0 bg-[rgba(20,18,14,0.6)]" />
      )}
      <div ref={card} role="dialog" aria-modal="true" aria-labelledby="tour-title" tabIndex={-1} style={style}
        className="rise max-h-[calc(100vh-24px)] overflow-y-auto rounded-2xl border-2 border-ink bg-surface shadow-xl outline-none">
        {index === -1 ? (
          // ── Boarding pass ──
          <div>
            <div className="flex items-center justify-between rounded-t-[14px] bg-ink px-5 py-3 text-canvas">
              <p className="flex items-center gap-2 text-xs font-bold tracking-[0.16em] uppercase"><Plane size={14} aria-hidden /> Boarding pass</p>
              <button className="-m-1 rounded p-1 text-canvas/80 hover:text-canvas" aria-label="Close the tour" onClick={close}><X size={16} /></button>
            </div>
            <div className="grid grid-cols-[1fr_auto] gap-3 p-5">
              <div>
                <p className="text-xs font-bold tracking-[0.14em] text-ink-faint uppercase">{roleChanged ? "New role" : "Passenger"} · {ROLE_NAME[role]}</p>
                <p id="tour-title" className="font-display text-2xl font-semibold">{name || "Guest pilot"}</p>
                <div className="mt-3 flex items-center gap-2 font-display text-lg font-semibold">
                  <span>CALL</span><span aria-hidden className="h-px flex-1 border-t-2 border-dashed border-line" /><Plane size={16} aria-hidden /><span aria-hidden className="h-px flex-1 border-t-2 border-dashed border-line" /><span>CRM</span>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-ink-soft">
                  {roleChanged
                    ? `You’re now ${ROLE_NAME[role]}, so your menu has changed. I’m Beam: let’s fly over the ${steps.length - 1} pages you have now${fresh.length ? "; the ones marked New are new to you" : ""}.`
                    : `I’m Beam, your co-pilot. This is the ${ROLE_NAME[role]} flight: ${steps.length - 1} stops, one for each page in your menu, and what you do there.`}
                  {isDemo ? " Use “View as” at the top to take another role’s flight." : ""} Use the arrow keys or the buttons.
                </p>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div><dt className="font-bold text-ink-faint">Stops</dt><dd className="font-semibold">{steps.length - 1}</dd></div>
                  <div><dt className="font-bold text-ink-faint">Flight time</dt><dd className="font-semibold">~{minutes} min</dd></div>
                  <div><dt className="font-bold text-ink-faint">Gate</dt><dd className="font-semibold">Sidebar</dd></div>
                </dl>
              </div>
              <div className="self-start"><Beam size={92} mood={mood} wave /></div>
            </div>
            <div className="flex items-center justify-between gap-2 border-t-2 border-dashed border-line px-5 py-3">
              <button className="btn-secondary !px-3 !py-1.5 !text-xs" onClick={close}>Not now</button>
              <button className="btn-sun !px-4 !py-1.5 !text-xs" onClick={next}>Take off</button>
            </div>
          </div>
        ) : (
          <div className="p-5">
            <div className="flex items-start justify-between gap-3">
              {/* The last card is the landing, not a stop: the boarding pass counts steps.length - 1 stops. */}
              <p className="text-xs font-bold tracking-[0.14em] text-ink-faint uppercase">{last ? "Landed" : `Stop ${index + 1} of ${steps.length - 1}`} · {step!.code}</p>
              <button className="-m-1 rounded p-1 text-ink-soft hover:text-ink" aria-label="Close the tour" onClick={close}><X size={16} /></button>
            </div>

            {/* Flight path: a plane moves along the stops; visited stops are filled in. */}
            <div className="relative mt-2 h-6" aria-hidden>
              <div className="absolute inset-x-1 top-1/2 border-t-2 border-dashed border-line" />
              {steps.map((s, i) => (
                <span key={i} className={`absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink ${i < index ? "bg-sun" : i === index ? "bg-ink" : "bg-surface"}`}
                  style={{ left: `${4 + (i / Math.max(1, steps.length - 1)) * 92}%` }} />
              ))}
              <Plane size={18} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rotate-45 text-ink transition-all duration-500 motion-reduce:transition-none"
                style={{ left: `${4 + (index / Math.max(1, steps.length - 1)) * 92}%` }} />
            </div>

            <div className="mt-2 flex items-start gap-3">
              <div className="shrink-0"><Beam size={56} mood={mood} wave={last} /></div>
              <div className="min-w-0">
                <h2 id="tour-title" className="font-display text-xl font-semibold">{step!.title}{step!.fresh && <span className="ml-2 inline-block rounded-full border border-ink bg-sun px-2 py-0.5 align-middle font-sans text-[0.65rem] font-bold tracking-wider text-[#1c1b18] uppercase">New for you</span>}</h2>
                <p className="mt-1 text-sm leading-relaxed text-ink-soft">{step!.body}</p>
              </div>
            </div>

            {last && (
              <div className="mt-3 rounded-xl border-2 border-ink bg-sun/30 p-3 text-center">
                <p className="text-xs font-bold tracking-[0.14em] uppercase">Arrived</p>
                <p className="font-display text-2xl font-semibold">{steps.length - 1} stops flown</p>
                <p className="text-sm text-ink-soft">Restart the tour any time from the Tour button at the top.</p>
              </div>
            )}

            <div className="mt-4 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink-faint tabular-nums">{last ? "" : `${index + 1} / ${steps.length - 1}`}</span>
              <div className="flex gap-2">
                <button className="btn-secondary !px-3 !py-1.5 !text-xs" onClick={() => setIndex(index - 1)}>Back</button>
                {last
                  ? <button className="btn-primary !px-3 !py-1.5 !text-xs" onClick={() => { close(); if (step!.cta) router.push(step!.cta.href); }}>{step!.cta?.label ?? "Done"}</button>
                  : <button className="btn-primary !px-3 !py-1.5 !text-xs" onClick={next}>Next stop</button>}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function TourButton() {
  return (
    <button className="btn-secondary" onClick={() => window.dispatchEvent(new Event(START_EVENT))} title="Take the tour">
      <Compass size={15} aria-hidden /> <span className="hidden sm:inline">Tour</span>
    </button>
  );
}
