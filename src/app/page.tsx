import { ArrowRight, Lock, ShieldCheck, UserCheck } from "lucide-react";
import Link from "next/link";
import { StartDemoButton } from "@/components/actions";
import { BoardingPass } from "@/components/boarding-pass";
import { HeroScene } from "@/components/hero-story";
import { BeforeAfter, Faq, Features, HowItWorks, LeadersPreview, Rise, Roles, SafetyStory, SmoothScroll, WavingBeam } from "@/components/landing";
import { ContactForm, SiteFooter, SiteHeader } from "@/components/site";
import { currentContext } from "@/lib/server/context";

export const dynamic = "force-dynamic";

const SAFETY = [
  [Lock, "Separate by design", "The database itself keeps every workspace’s records apart."],
  [UserCheck, "People hold the pen", "Analysis can propose. It cannot approve or write anything."],
  [ShieldCheck, "Careful with data", "Emails, phone and card-like numbers are masked before text is analyzed."],
] as const;

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <p className="inline-flex items-center gap-2 rounded-full border border-ink/20 bg-surface px-3 py-1 text-xs font-bold tracking-[0.12em] uppercase">
      <span aria-hidden className="size-2 rounded-full border border-ink bg-sun" />{children}
    </p>
  );
}

export default async function Landing() {
  const ctx = await currentContext();
  const start = ctx ? "/app" : "/login?tab=signup";
  return (
    <>
      <SmoothScroll />
      <SiteHeader signedIn={Boolean(ctx)} />
      <main>
        <section className="relative overflow-hidden">
          <div aria-hidden className="dot-grid absolute inset-0 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
          <div className="container-x relative grid items-center gap-16 pt-12 pb-20 sm:pt-16 lg:grid-cols-[1.08fr_1fr] lg:pt-20 lg:pb-28">
            <div>
              <Rise y={16}><Eyebrow>Before the call · after the call · every call</Eyebrow></Rise>
              <Rise delay={80} y={22}>
                <h1 className="mt-6 text-[2.75rem] leading-[1.02] font-medium sm:text-[4rem] lg:text-[4.4rem]">
                  Turn every <span className="marker marker-anim">client call</span> into a CRM you can <span className="marker marker-anim [animation-delay:0.9s]">trust.</span>
                </h1>
              </Rise>
              <Rise delay={180} y={18}>
                <p className="mt-7 max-w-xl text-lg leading-relaxed text-ink-soft">
                  SalesPilot AI writes your brief before every client call. After it, drop in the transcript: it checks every quote, drafts the follow-up and the next meeting, and lines up the CRM update for a person to approve.
                </p>
              </Rise>
              <Rise delay={280} y={14}>
                <div className="mt-9 flex flex-wrap items-center gap-3">
                  <Link href={start} className="btn-primary btn-lg">{ctx ? "Open workspace" : "Get started free"} <ArrowRight size={18} /></Link>
                  {!ctx && <StartDemoButton className="btn-secondary btn-lg">Explore with sample data</StartDemoButton>}
                </div>
              </Rise>
            </div>
            <Rise delay={200} y={30} className="pt-20 lg:pt-6"><HeroScene /></Rise>
          </div>
        </section>

        <BoardingPass />

        <section className="section container-x">
          <Rise><Eyebrow>Before and after</Eyebrow></Rise>
          <div className="mt-8"><BeforeAfter /></div>
        </section>

        <section id="loop" className="section border-y border-line bg-surface">
          <div className="container-x">
            <Rise className="max-w-2xl"><Eyebrow>How it works</Eyebrow><h2 className="section-title mt-4">One loop, every meeting.</h2><p className="mt-4 text-ink-soft">Plan → brief → call → transcript → approval → next plan. Each turn of the loop leaves the CRM a little more accurate than before.</p></Rise>
            <div className="mt-10 lg:mt-4"><HowItWorks /></div>
          </div>
        </section>

        <section id="leaders" className="section container-x grid items-center gap-14 lg:grid-cols-[0.9fr_1.1fr]">
          <Rise>
            <Eyebrow>For sales leaders</Eyebrow>
            <h2 className="section-title mt-4">See which deals will slip, and why.</h2>
            <p className="mt-5 max-w-md leading-relaxed text-ink-soft">Every open deal is checked against warning signs on its record: a close date that has passed or keeps moving, a customer who has gone quiet, no decision-maker or budget, a promise that is overdue. You get the reason, the data behind it and the next step, ranked by what needs you first.</p>
            <ul className="mt-6 space-y-2 text-sm font-medium">
              {["Filter by the next 30, 60 or 90 days", "See value at risk by reason and by owner", "Fixed, readable rules — not a black-box score"].map((t) => <li key={t} className="flex items-center gap-2.5"><span aria-hidden className="size-2 rounded-full bg-ink" />{t}</li>)}
            </ul>
          </Rise>
          <Rise delay={120}><LeadersPreview /></Rise>
        </section>

        <section id="features" className="section border-t border-line bg-surface">
          <div className="container-x">
            <Rise className="flex flex-wrap items-end justify-between gap-6">
              <div className="max-w-2xl"><Eyebrow>What you get</Eyebrow><h2 className="section-title mt-4">Your sales admin, handled. Your judgement, kept.</h2></div>
              <p className="max-w-sm text-ink-soft">The work around the call is done for you. Every decision that changes a record is still yours.</p>
            </Rise>
            <div className="mt-14"><Features /></div>
          </div>
        </section>

        <section id="roles" className="section container-x">
          <Rise className="max-w-2xl"><Eyebrow>For your team</Eyebrow><h2 className="section-title mt-4">One shared picture, three points of view.</h2></Rise>
          <Rise delay={80} className="mt-10"><Roles /></Rise>
        </section>

        <section id="safety" className="section border-t border-line bg-surface">
          <div className="container-x">
            <SafetyStory intro={<>
              <Eyebrow>Safety</Eyebrow>
              <h2 className="section-title mt-4">Safety is the product, not a footnote.</h2>
              <p className="mt-5 max-w-md leading-relaxed text-ink-soft">The application, not the model, authorizes, validates and writes. Every decision is checked again in code right before anything changes.</p>
              <Link href="/docs" className="btn-secondary mt-9">See how it works under the hood <ArrowRight size={16} /></Link>
            </>} />
            <div className="mt-16 grid gap-8 border-t border-line pt-10 sm:grid-cols-3">
              {SAFETY.map(([Icon, title, text]) => (
                <div key={title} className="flex gap-4">
                  <span className="grid size-11 shrink-0 place-items-center rounded-2xl border-2 border-ink bg-sun text-[#1c1b18]"><Icon size={20} /></span>
                  <div><h3 className="font-bold">{title}</h3><p className="mt-1 text-sm leading-relaxed text-ink-soft">{text}</p></div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="faq" className="section container-x grid gap-12 lg:grid-cols-[0.75fr_1.25fr]">
          <Rise className="lg:sticky lg:top-28 lg:self-start">
            <Eyebrow>FAQ</Eyebrow>
            <h2 className="section-title mt-4">Good questions.</h2>
            <p className="mt-4 text-ink-soft">Can’t find yours? <Link href="#contact" className="link">Write to us</Link>, or tap Beam in the corner.</p>
          </Rise>
          <Rise delay={100}>
            <Faq limit={4} />
            <Link href="/faq" className="btn-secondary mt-8">See all questions <ArrowRight size={16} /></Link>
          </Rise>
        </section>

        <section id="contact" className="section border-t border-line bg-surface">
          <div className="container-x grid items-center gap-12 lg:grid-cols-2">
            <Rise>
              <Eyebrow>Contact</Eyebrow>
              <h2 className="section-title mt-4">Say hello.</h2>
              <p className="mt-4 max-w-md leading-relaxed text-ink-soft">Questions, ideas or something that didn’t work? Send a note and it goes straight to the owner of this site.</p>
              <div className="mt-8 w-fit"><WavingBeam size={150} /></div>
            </Rise>
            <Rise delay={120}><ContactForm /></Rise>
          </div>
        </section>

        <section className="container-x py-24">
          <Rise>
            <div className="relative overflow-hidden rounded-[2rem] border-2 border-ink bg-sun px-7 py-16 text-center text-[#1c1b18] shadow-[8px_8px_0_0_var(--ink)] sm:py-20">
              <div aria-hidden className="ruled absolute inset-0 opacity-50" />
              <div className="relative">
                <div className="mx-auto mb-6 w-fit"><WavingBeam size={120} /></div>
                <h2 className="section-title mx-auto max-w-2xl">Bring your next meeting. Beam will fetch the facts.</h2>
                <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
                  <Link href={start} className="btn btn-lg border-2 border-[#1c1b18] bg-[#1c1b18] text-[#fffcf5] hover:bg-black">{ctx ? "Open workspace" : "Create your workspace"} <ArrowRight size={18} /></Link>
                  {!ctx && <Link href="/login" className="btn btn-lg border-2 border-[#1c1b18] text-[#1c1b18] hover:bg-[#1c1b18]/10">Sign in</Link>}
                </div>
              </div>
            </div>
          </Rise>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
