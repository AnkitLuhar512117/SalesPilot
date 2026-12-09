"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { ErrorNote } from "./actions";
import { api, describeError } from "./client";
import { Logo } from "./logo";

const LINKS = [["/#loop", "How it works"], ["/#leaders", "For leaders"], ["/#safety", "Safety"], ["/faq", "FAQ"], ["/#contact", "Contact"]] as const;

export function SiteHeader({ signedIn }: { signedIn: boolean }) {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  const account = signedIn ? (
    <Link href="/app" className="btn-primary">Open workspace</Link>
  ) : (
    <>
      <Link href="/login" className="btn-secondary">Sign in</Link>
      <Link href="/login?tab=signup" className="btn-primary">Get started</Link>
    </>
  );
  return (
    <header className={`sticky top-0 z-40 border-b bg-canvas transition-colors duration-300 ${scrolled || open ? "border-line" : "border-transparent"}`}>
      <div className="container-x flex h-[4.5rem] items-center justify-between gap-4">
        <Logo />
        <nav aria-label="Sections" className="hidden items-center gap-0.5 lg:flex">
          {LINKS.map(([href, label]) => (
            <Link key={href} href={href} className="group relative rounded-full px-3.5 py-2 text-sm font-semibold text-ink-soft transition-colors hover:text-ink">
              {label}
              <span aria-hidden className="absolute inset-x-3 bottom-1.5 -z-10 h-2 origin-left scale-x-0 rounded-sm bg-sun transition-transform duration-300 group-hover:scale-x-100" />
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <span className="hidden items-center gap-2 md:flex">{account}</span>
          <button type="button" className="btn-secondary size-10 !p-0 lg:hidden" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X size={18} /> : <Menu size={18} />}</button>
        </div>
      </div>
      {open && (
        <div className="rise container-x flex flex-col gap-1 pb-5 lg:hidden">
          {LINKS.map(([href, label]) => <Link key={href} href={href} onClick={() => setOpen(false)} className="rounded-xl px-3 py-2.5 text-sm font-semibold hover:bg-brand-soft">{label}</Link>)}
          <div className="mt-2 flex flex-wrap gap-2 md:hidden">{account}</div>
        </div>
      )}
    </header>
  );
}

export function SiteFooter() {
  const column = (title: string, links: ReadonlyArray<readonly [string, string]>) => (
    <div>
      <h3 className="text-xs font-bold tracking-[0.16em] text-ink-faint uppercase">{title}</h3>
      <ul className="mt-4 space-y-2.5 text-sm">{links.map(([href, label]) => <li key={href}><Link href={href} className="text-ink-soft transition-colors hover:text-ink hover:underline hover:decoration-sun hover:decoration-2 hover:underline-offset-4">{label}</Link></li>)}</ul>
    </div>
  );
  return (
    <footer className="relative overflow-hidden border-t border-line bg-surface">
      <div className="container-x grid gap-10 pt-16 pb-10 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1fr]">
        <div>
          <Logo />
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-ink-soft">From customer conversations to verified CRM intelligence.</p>
        </div>
        {column("Product", [["/#loop", "How it works"], ["/#leaders", "For leaders"], ["/#roles", "For your team"]])}
        {column("Trust", [["/docs", "Under the hood"], ["/#safety", "Safety"], ["/privacy", "Privacy"]])}
        {column("Help", [["/faq", "FAQ"], ["/#contact", "Contact"], ["/login", "Sign in"]])}
      </div>
      <p aria-hidden className="pointer-events-none container-x -mb-[0.22em] font-display text-[clamp(4rem,15vw,12.5rem)] leading-none font-semibold tracking-[-0.05em] text-ink/[0.06] select-none">SalesPilot</p>
      <div className="relative border-t border-line">
        <div className="container-x flex flex-wrap justify-between gap-2 py-6 pb-28 text-xs text-ink-faint sm:pb-6">
          <span>SalesPilot · plan the call, have the call, keep the CRM honest.</span>
          <Link href="/privacy" className="hover:text-ink">Privacy</Link>
        </div>
      </div>
    </footer>
  );
}

export function ContactForm() {
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries([...new FormData(event.currentTarget)].filter(([, v]) => v !== ""));
    setState("busy");
    setError(null);
    try {
      await api("contact", { body: values });
      setState("sent");
    } catch (e) {
      setError(describeError(e));
      setState("idle");
    }
  }
  if (state === "sent") {
    return (
      <div className="pop card grid min-h-80 place-items-center p-8 text-center">
        <div>
          <p className="font-display text-2xl">Message received</p>
          <p className="mt-2 text-sm text-ink-soft">Thank you. It’s with the SalesPilot team, and we’ll reply to the email you gave.</p>
          <button type="button" className="btn-secondary mt-5" onClick={() => setState("idle")}>Send another</button>
        </div>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="card space-y-4 p-6 sm:p-8">
      <div className="grid gap-4 sm:grid-cols-2">
        <label><span className="label">Name</span><input name="name" required maxLength={80} autoComplete="name" className="input" /></label>
        <label><span className="label">Email</span><input name="email" type="email" required maxLength={200} autoComplete="email" className="input" /></label>
      </div>
      <label className="block"><span className="label">Message</span><textarea name="message" required maxLength={2000} className="input min-h-36" /></label>
      <label className="hidden" aria-hidden="true">Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
      <button className="btn-primary btn-lg w-full sm:w-auto" disabled={state === "busy"}>{state === "busy" ? "Sending…" : "Send message"}</button>
      <ErrorNote message={error} />
    </form>
  );
}
