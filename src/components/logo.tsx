import Link from "next/link";

/**
 * The SalesPilot mark: an S drawn as a flight path. It sets off from a dot (the planned meeting) and ends in an
 * arrow (the next step) — Sales, piloted from one meeting to the next.
 */
export function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className="shrink-0">
      <rect x="1" y="1" width="46" height="46" rx="13" fill="#ffd43b" stroke="#1c1b18" strokeWidth="2" />
      <path d="M14 35.5c4 2.6 13.5 2.4 16.6-2.6c3.3-5.4-2.5-8.4-6.6-9.9c-4.2-1.6-9.4-3.9-7.4-8.8c1.8-4.4 8.6-4.8 13.2-2.9" fill="none" stroke="#1c1b18" strokeWidth="4.6" strokeLinecap="round" />
      <path d="M38.2 14.6L27.9 15.8L31.9 6.4Z" fill="#1c1b18" stroke="#1c1b18" strokeWidth="1.8" strokeLinejoin="round" />
      <circle cx="13.4" cy="35" r="3.7" fill="#fffcf5" stroke="#1c1b18" strokeWidth="2.6" />
    </svg>
  );
}

/** The wordmark: “Pilot” carries the highlighter stroke. */
export function Wordmark({ ink = false }: { ink?: boolean }) {
  return (
    <span aria-hidden className={`font-display text-[1.32rem] font-semibold tracking-[-0.03em] ${ink ? "text-[#1c1b18]" : "text-ink"}`}>
      Sales<span className="relative">Pilot<span className={`absolute inset-x-0 bottom-[0.12em] -z-10 h-[0.32em] rounded-sm ${ink ? "bg-sun" : "bg-marker"}`} /></span>
    </span>
  );
}

/** `ink` keeps the wordmark dark when it sits on a yellow panel in either theme. */
export function Logo({ href = "/", size = 36, ink = false }: { href?: string; size?: number; ink?: boolean }) {
  return (
    <Link href={href} className="group isolate flex items-center gap-2.5" aria-label="SalesPilot home">
      <span className="transition-transform duration-300 ease-out group-hover:-rotate-6"><LogoMark size={size} /></span>
      <Wordmark ink={ink} /><span className="sr-only">SalesPilot</span>
    </Link>
  );
}
