import { Plane } from "lucide-react";
import { PassCode } from "./pass-code";

/** The four product properties, laid out as a boarding pass: from the call to a CRM you can trust. Properties, not usage figures. */
const LEGS = [
  ["Brief", "Before", "questions, risks and a source for every fact"],
  ["Debrief", "After", "every quote checked word for word"],
  ["Gate", "Human", "a manager approves each CRM change"],
  ["Log", "Every", "step written to the audit trail"],
] as const;

export function BoardingPass() {
  return (
    <section className="border-y-2 border-ink bg-sun py-10 text-[#1c1b18] sm:py-12">
      <div className="container-x">
        <div className="rise relative grid overflow-hidden rounded-[1.6rem] border-2 border-[#1c1b18] bg-[#fffcf5] shadow-[6px_6px_0_#1c1b18] lg:grid-cols-[1fr_15rem]">
          <div className="p-6 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-3 text-[0.68rem] font-bold tracking-[0.2em] uppercase">
              <span>SalesPilot · boarding pass</span>
              <span className="rounded-full border-2 border-[#1c1b18] bg-sun px-2.5 py-0.5">Human in the loop</span>
            </div>
            <div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-6">
              <div>
                <p className="text-[0.68rem] font-bold tracking-[0.2em] text-[#1c1b18]/60 uppercase">From</p>
                <p className="font-display text-2xl leading-tight font-medium sm:text-4xl">Before the call</p>
              </div>
              <div className="flex items-center gap-2" aria-hidden>
                <span className="hidden h-0 w-10 border-t-2 border-dashed border-[#1c1b18] sm:block" />
                <span className="grid size-10 place-items-center rounded-full border-2 border-[#1c1b18] bg-sun"><Plane size={18} /></span>
                <span className="hidden h-0 w-10 border-t-2 border-dashed border-[#1c1b18] sm:block" />
              </div>
              <div className="text-right">
                <p className="text-[0.68rem] font-bold tracking-[0.2em] text-[#1c1b18]/60 uppercase">To</p>
                <p className="font-display text-2xl leading-tight font-medium sm:text-4xl">A CRM you can trust</p>
              </div>
            </div>
            <dl className="mt-7 grid grid-cols-2 gap-x-5 gap-y-5 border-t-2 border-dashed border-[#1c1b18]/40 pt-6 lg:grid-cols-4">
              {LEGS.map(([field, value, detail]) => (
                <div key={field}>
                  <dt className="text-[0.68rem] font-bold tracking-[0.2em] text-[#1c1b18]/60 uppercase">{field}</dt>
                  <dd className="font-display text-2xl font-medium">{value}</dd>
                  <dd className="text-sm font-medium">{detail}</dd>
                </div>
              ))}
            </dl>
          </div>
          {/* Perforation with punched notches, then the stub. */}
          <div className="relative border-t-2 border-dashed border-[#1c1b18] p-6 sm:p-8 lg:border-t-0 lg:border-l-2">
            <span aria-hidden className="absolute -top-3.5 -left-3.5 hidden size-7 rounded-full border-2 border-[#1c1b18] bg-sun lg:block" />
            <span aria-hidden className="absolute -bottom-3.5 -left-3.5 hidden size-7 rounded-full border-2 border-[#1c1b18] bg-sun lg:block" />
            <p className="text-[0.68rem] font-bold tracking-[0.2em] text-[#1c1b18]/60 uppercase">Unapproved CRM changes</p>
            <p className="font-display text-6xl leading-none font-medium">0</p>
            <p className="mt-2 text-sm font-medium">Nothing reaches the CRM until a person checks the facts and says yes.</p>
            <PassCode />
          </div>
        </div>
      </div>
    </section>
  );
}
