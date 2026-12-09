"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { consent, CONSENT_COOKIE } from "@/lib/consent";

/**
 * Asks once whether the site may remember optional preferences. The sign-in cookie is always set, because signing in
 * can't work without it; the visitor's answer is stored either way, so the question isn't asked again for a year.
 * The helpers that read the answer live in lib/consent, so this file exports only the component and edits to it
 * refresh in place during development.
 */
export function CookieConsent() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setOpen(consent() === null);
    // The site has one, light theme: a dark-mode choice saved by an earlier version is forgotten.
    try { localStorage.removeItem("sp-theme"); } catch { /* storage unavailable */ }
  }, []);
  if (!open) return null;

  function choose(answer: "accepted" | "declined") {
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${CONSENT_COOKIE}=${answer}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
    setOpen(false);
  }

  return (
    <div role="dialog" aria-modal="false" aria-labelledby="cookie-title"
      className="rise fixed bottom-3 left-3 z-[60] w-[min(26rem,calc(100vw-1.5rem))] rounded-2xl border-2 border-ink bg-surface p-4 shadow-[4px_4px_0_0_var(--ink)] sm:bottom-5 sm:left-5 print:hidden">
      <p id="cookie-title" className="font-bold">Cookies on SalesPilot</p>
      <p className="mt-1.5 text-sm text-ink-soft">
        One cookie keeps you signed in; the site can’t work without it. With your OK, we also remember on this device that you’ve seen the welcome tour.
        No advertising or analytics. <Link className="link" href="/privacy">Privacy</Link>
      </p>
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn-primary !py-1.5" onClick={() => choose("accepted")}>Accept</button>
        <button type="button" className="btn-secondary !py-1.5" onClick={() => choose("declined")}>Decline</button>
      </div>
    </div>
  );
}
