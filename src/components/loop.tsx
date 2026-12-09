import clsx from "clsx";
import { Check } from "lucide-react";

export const LOOP_STEPS = ["Plan the meeting", "Read the brief", "Have the call", "Add the transcript", "Approve the CRM update", "Plan the next one"] as const;

/** Where a deal is in the meeting loop. `done` is how many steps are complete. */
export function LoopTrail({ done, className }: { done: number; className?: string }) {
  return (
    <ol className={clsx("flex flex-wrap items-center gap-x-1.5 gap-y-2 text-xs font-semibold", className)} aria-label="Meeting loop">
      {LOOP_STEPS.map((step, i) => {
        const state = i < done ? "done" : i === done ? "now" : "later";
        return (
          <li key={step} className="flex items-center gap-1.5">
            <span className={clsx("flex items-center gap-1.5 rounded-full border px-2.5 py-1",
              state === "done" && "border-ink/15 bg-surface text-ink-soft",
              state === "now" && "border-ink bg-sun text-[#1c1b18]",
              state === "later" && "border-dashed border-ink/25 text-ink-faint")}
              aria-current={state === "now" ? "step" : undefined}>
              {state === "done" ? <Check size={12} strokeWidth={3} aria-hidden /> : <span className="font-mono text-[0.65rem]" aria-hidden>{i + 1}</span>}
              {step}
            </span>
            {i < LOOP_STEPS.length - 1 && <span aria-hidden className="text-ink-faint">→</span>}
          </li>
        );
      })}
    </ol>
  );
}

/** How far a plan has travelled round the loop. */
export function planProgress(plan: { hasBrief: boolean; meetingId: string | null; proposalId: string | null; proposalStatus: string | null }): number {
  if (plan.meetingId) return !plan.proposalId || plan.proposalStatus === "applied" || plan.proposalStatus === "rejected" ? 5 : 4;
  return plan.hasBrief ? 2 : 1;
}
