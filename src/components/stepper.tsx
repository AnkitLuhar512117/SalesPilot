import clsx from "clsx";
import { Check } from "lucide-react";

export const WORKFLOW = ["Upload", "Analyze", "Verify evidence", "Review proposal", "Approve", "Apply", "Audit"];

/** `current` is the index of the step in progress; earlier steps are complete. */
export function Stepper({ current, blocked }: { current: number; blocked?: boolean }) {
  return (
    <ol aria-label="Workflow progress" className="card mb-5 flex gap-1 overflow-x-auto p-2">
      {WORKFLOW.map((step, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={step} aria-current={active ? "step" : undefined}
            className={clsx("flex flex-1 items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs whitespace-nowrap",
              active && (blocked ? "bg-bad-soft font-semibold text-bad" : "bg-brand-soft font-semibold text-brand-dark"),
              done && "text-ok", !done && !active && "text-ink-faint")}>
            <span className={clsx("grid size-5 shrink-0 place-items-center rounded-full text-[11px]", done ? "bg-ok-soft" : "bg-surface ring-1 ring-line")}>
              {done ? <Check size={12} aria-label="done" /> : i + 1}
            </span>
            {step}
          </li>
        );
      })}
    </ol>
  );
}
