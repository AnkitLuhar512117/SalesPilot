"use client";

import { Briefcase, Eye, EyeOff, LineChart, Mail, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ErrorNote, StartDemoButton } from "@/components/actions";
import { api, describeError } from "@/components/client";

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path fill="#4285F4" d="M17.6 9.2c0-.6-.1-1.2-.2-1.7H9v3.3h4.8a4.1 4.1 0 0 1-1.8 2.7v2.2h2.9c1.7-1.6 2.7-3.9 2.7-6.5Z" />
      <path fill="#34A853" d="M9 18c2.4 0 4.5-.8 6-2.3l-2.9-2.2c-.8.5-1.8.9-3.1.9-2.3 0-4.3-1.6-5-3.7H1v2.3A9 9 0 0 0 9 18Z" />
      <path fill="#FBBC05" d="M4 10.7a5.4 5.4 0 0 1 0-3.4V5H1a9 9 0 0 0 0 8l3-2.3Z" />
      <path fill="#EA4335" d="M9 3.6c1.3 0 2.5.5 3.4 1.3L15 2.3A9 9 0 0 0 1 5l3 2.3c.7-2.1 2.7-3.7 5-3.7Z" />
    </svg>
  );
}

export const SIGNUP_ROLES = [
  ["rep", "Sales person", "Plan meetings, debrief calls, send follow-ups.", UserRound],
  ["manager", "Sales manager", "All of that, plus check and approve CRM updates.", Briefcase],
  ["leadership", "Leadership", "See the whole pipeline and risks; approve updates.", LineChart],
] as const;

/** Three cards, one choice: the sales role this person has in the workspace they create. */
export function RolePicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <fieldset>
      <legend className="label">Your role</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {SIGNUP_ROLES.map(([key, label, hint, Icon]) => (
          <label key={key} className={`cursor-pointer rounded-xl border px-3 py-2.5 text-sm transition-colors ${value === key ? "border-ink bg-sun text-[#1c1b18]" : "border-line bg-surface hover:bg-brand-soft"}`}>
            <input type="radio" name="role" value={key} checked={value === key} onChange={() => onChange(key)} className="sr-only" />
            <span className="flex items-center gap-1.5 font-semibold"><Icon size={15} aria-hidden /> {label}</span>
            <span className={`mt-0.5 block text-xs ${value === key ? "text-[#1c1b18]/75" : "text-ink-faint"}`}>{hint}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function AuthPanel({ google, signup, initialTab, notice, invite }: {
  google: boolean; signup: boolean; initialTab: "in" | "up"; notice: string | null;
  /** Set when the person arrived from an invitation link: they join that workspace with the role it names. */
  invite?: { token: string; email: string; organizationName: string; roleLabel: string } | null;
}) {
  const router = useRouter();
  const [tab, setTab] = useState(initialTab);
  const [role, setRole] = useState("rep");
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(notice);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries([...new FormData(event.currentTarget)].filter(([, v]) => v !== ""));
    setBusy(true);
    setError(null);
    try {
      if (tab === "up" && invite) Object.assign(values, { inviteToken: invite.token });
      await api(tab === "in" ? "auth/login" : "auth/register", { body: values });
      if (tab === "in" && invite) await api("invites/accept", { body: { token: invite.token } });
      router.push("/app");
      router.refresh();
    } catch (e) {
      setError(describeError(e));
      setBusy(false);
    }
  }

  const field = (name: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <label className="block"><span className="label">{label}</span><input name={name} className="input" required {...props} /></label>
  );

  return (
    <div className="w-full max-w-md">
      <h1 className="text-3xl font-medium sm:text-4xl">{invite ? `Join ${invite.organizationName}` : tab === "in" ? "Welcome back" : "Create your workspace"}</h1>
      <p className="mt-2 text-sm text-ink-soft">
        {invite ? `You were invited as ${invite.roleLabel}. Use ${invite.email} to ${tab === "in" ? "sign in" : "create your account"}.`
          : tab === "in" ? "Sign in to pick up where your pipeline left off." : "It takes less than a minute. Pick your role, and invite your team after."}
      </p>

      <div role="tablist" aria-label="Sign in or create an account" className="relative mt-7 grid grid-cols-2 rounded-full border border-line bg-surface p-1">
        <span aria-hidden className="absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-brand-soft transition-transform duration-300" style={{ transform: tab === "up" ? "translateX(100%)" : "none" }} />
        {(["in", "up"] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => { setTab(t); setError(null); }}
            className={`relative cursor-pointer rounded-full py-2 text-sm font-semibold ${tab === t ? "text-brand-dark" : "text-ink-soft"}`}>
            {t === "in" ? "Sign in" : "Sign up"}
          </button>
        ))}
      </div>

      <div className="mt-6">
        {google ? (
          // A full page navigation: the server sends the browser on to Google.
          <a href={invite ? `/api/auth/google?invite=${encodeURIComponent(invite.token)}` : "/api/auth/google"} className="btn-secondary w-full !py-3"><GoogleIcon /> Continue with Google</a>
        ) : (
          <>
            <button type="button" disabled className="btn-secondary w-full !py-3"><GoogleIcon /> Continue with Google</button>
            <p className="mt-2 text-center text-xs text-ink-faint">Google sign-in isn’t switched on for this site yet. Email works now.</p>
          </>
        )}
      </div>
      <div className="my-5 flex items-center gap-3 text-xs text-ink-faint"><span className="h-px flex-1 bg-line" />or with email<span className="h-px flex-1 bg-line" /></div>

      {tab === "up" && !signup && !invite ? (
        <p className="rounded-xl bg-warn-soft px-4 py-3 text-sm text-warn">New accounts are closed on this site.</p>
      ) : null}

      <form key={tab} onSubmit={submit} className="rise space-y-3.5">
        {tab === "up" && (invite ? field("displayName", "Your name", { maxLength: 80, autoComplete: "name" }) : (
          <>
            <div className="grid gap-3.5 sm:grid-cols-2">
              {field("displayName", "Your name", { maxLength: 80, autoComplete: "name" })}
              {field("organizationName", "Company or team", { maxLength: 100, autoComplete: "organization" })}
            </div>
            <RolePicker value={role} onChange={setRole} />
          </>
        ))}
        {field("email", "Email", { type: "email", autoComplete: "email", ...(invite ? { defaultValue: invite.email } : {}) })}
        <label className="block">
          <span className="label">{tab === "up" ? "Password (at least 10 characters)" : "Password"}</span>
          <span className="relative block">
            <input name="password" className="input !pr-11" required type={show ? "text" : "password"} minLength={tab === "up" ? 10 : 1} autoComplete={tab === "up" ? "new-password" : "current-password"} />
            <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"} className="absolute inset-y-0 right-0 cursor-pointer px-3.5 text-ink-faint hover:text-ink">{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
          </span>
        </label>
        {tab === "in" && <p className="-mt-1 text-right text-xs"><Link href="/reset" className="text-ink-faint underline-offset-2 hover:text-ink hover:underline">Forgot your password?</Link></p>}
        <button className="btn-primary btn-lg w-full" disabled={busy}><Mail size={17} /> {busy ? "One moment…" : tab === "in" ? "Sign in with email" : "Create account"}</button>
        <ErrorNote message={error} />
      </form>

      {!invite && <div className="mt-7 border-t border-line pt-5 text-center">
        <p className="mb-3 text-sm text-ink-soft">Just looking around?</p>
        <StartDemoButton className="btn-secondary">Explore with sample data</StartDemoButton>
      </div>}
    </div>
  );
}
