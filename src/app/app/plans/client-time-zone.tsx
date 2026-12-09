"use client";

import { useEffect, useMemo, useState } from "react";

/** Country web addresses that belong to a single time zone. Countries with several zones (us, ca, au, br, ru…) are left out: no guess is better than a wrong one. */
const BY_DOMAIN: Record<string, string> = {
  il: "Asia/Jerusalem", in: "Asia/Kolkata", uk: "Europe/London", ie: "Europe/Dublin", de: "Europe/Berlin", fr: "Europe/Paris", nl: "Europe/Amsterdam",
  be: "Europe/Brussels", it: "Europe/Rome", es: "Europe/Madrid", ch: "Europe/Zurich", at: "Europe/Vienna", se: "Europe/Stockholm", no: "Europe/Oslo",
  dk: "Europe/Copenhagen", fi: "Europe/Helsinki", pl: "Europe/Warsaw", gr: "Europe/Athens", tr: "Europe/Istanbul", ae: "Asia/Dubai", sa: "Asia/Riyadh",
  qa: "Asia/Qatar", kw: "Asia/Kuwait", sg: "Asia/Singapore", jp: "Asia/Tokyo", kr: "Asia/Seoul", hk: "Asia/Hong_Kong", ph: "Asia/Manila", th: "Asia/Bangkok",
  vn: "Asia/Ho_Chi_Minh", my: "Asia/Kuala_Lumpur", pk: "Asia/Karachi", bd: "Asia/Dhaka", lk: "Asia/Colombo", np: "Asia/Kathmandu", nz: "Pacific/Auckland",
  za: "Africa/Johannesburg", eg: "Africa/Cairo", ng: "Africa/Lagos", ke: "Africa/Nairobi",
};

/** A time zone guessed from the client's email addresses, only when they all point to the same one. */
export function guessZone(emails: string[]): string | null {
  const zones = new Set(emails.map((e) => BY_DOMAIN[e.trim().toLowerCase().split(".").pop() ?? ""]).filter(Boolean));
  return zones.size === 1 ? [...zones][0]! : null;
}

const FALLBACK = ["Asia/Kolkata", "Asia/Jerusalem", "Europe/London", "Europe/Berlin", "Asia/Dubai", "Asia/Singapore", "America/New_York", "America/Chicago", "America/Los_Angeles", "Australia/Sydney", "UTC"];

/** "Wed, 9 Dec, 8:00 PM India Standard Time". The zone is written out: short names clash (IST is India and Israel). */
export function timeIn(iso: string, timeZone: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  const zone = new Intl.DateTimeFormat("en-GB", { timeZone, timeZoneName: "long" }).formatToParts(d).find((p) => p.type === "timeZoneName")?.value ?? timeZone;
  return `${date}, ${time} ${zone}`;
}

/** Two zone names that show the same clock now and in six months (Asia/Calcutta and Asia/Kolkata are one place under two names). */
function sameClock(a: string, b: string): boolean {
  const at = [new Date(), new Date(Date.now() + 182 * 86_400_000)];
  try {
    return at.every((d) => d.toLocaleString("en-US", { timeZone: a }) === d.toLocaleString("en-US", { timeZone: b }));
  } catch {
    return a === b;
  }
}

/**
 * The client's time zone, kept on the company. Invitations show the meeting time in both zones, so neither side has to
 * convert it. When it isn't set, a guess from the client's email addresses is offered, and said to be a guess.
 */
export function ClientTimeZone({ value, onChange, mine, at, emails }: { value: string; onChange: (zone: string) => void; mine: string; at: string | null; emails: string[] }) {
  // The server's list of zones can differ from the browser's, so the full list is filled in once the page runs in the browser.
  const [known, setKnown] = useState<string[]>([]);
  useEffect(() => setKnown(typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : FALLBACK), []);
  const zones = useMemo(() => (value && !known.includes(value) ? [value, ...known] : known), [value, known]);
  const [touched, setTouched] = useState(Boolean(value));
  const [guessed, setGuessed] = useState(false);
  const guess = guessZone(emails);
  useEffect(() => {
    if (!touched && !value && guess) {
      onChange(guess);
      setGuessed(true);
    }
  }, [touched, value, guess, onChange]);
  // Your own zone comes from your profile. If this browser is somewhere else, say so: that is how an invitation ends up in UTC.
  const [browser, setBrowser] = useState<string | null>(null);
  useEffect(() => setBrowser(Intl.DateTimeFormat().resolvedOptions().timeZone), []);
  const valid = at && !Number.isNaN(new Date(at).getTime());
  return (
    <div>
      <label className="block"><span className="label">Client’s time zone</span>
        <select className="input" value={value} onChange={(e) => { setTouched(true); setGuessed(false); onChange(e.target.value); }}>
          <option value="">Not set: invitations show your time only</option>
          {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
        </select>
      </label>
      {guessed && value && <p className="mt-1 text-xs text-ink-faint">Guessed from the client’s email address. Change it if they work somewhere else.</p>}
      {valid && value && !sameClock(value, mine) && (
        <p className="mt-1 text-xs text-ink-soft">For you: <strong>{timeIn(at, mine)}</strong>. For them: <strong>{timeIn(at, value)}</strong>. Invitations show both.</p>
      )}
      {browser && !sameClock(browser, mine) && (
        <p className="mt-1 text-xs text-warn">Your profile’s time zone is {mine.replace(/_/g, " ")}, but this browser is on {browser.replace(/_/g, " ")}. Invitations use your profile’s. <a className="link" href="/app/settings">Change it in Settings</a> if it’s wrong.</p>
      )}
    </div>
  );
}
