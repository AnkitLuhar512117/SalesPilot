"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { RolePicker } from "@/app/login/auth-panel";
import { ErrorNote } from "./actions";
import { api, describeError } from "./client";

function useSubmit(run: (values: Record<string, string>) => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = Object.fromEntries([...new FormData(event.currentTarget)].map(([k, v]) => [k, String(v)]));
    setBusy(true);
    setError(null);
    try {
      await run(values);
    } catch (e) {
      setError(describeError(e));
      setBusy(false);
    }
  };
  return { busy, error, onSubmit };
}

export function WelcomeForm({ firstName }: { firstName: string }) {
  const router = useRouter();
  const [role, setRole] = useState("rep");
  const { busy, error, onSubmit } = useSubmit(async (v) => {
    await api("auth/google/complete", { body: { organizationName: v.organizationName, role } });
    router.push("/app");
    router.refresh();
  });
  return (
    <form onSubmit={onSubmit} className="rise space-y-4">
      <label className="block"><span className="label">Company or team</span><input name="organizationName" className="input" required maxLength={100} autoComplete="organization" defaultValue={`${firstName}’s team`} /></label>
      <RolePicker value={role} onChange={setRole} />
      <button className="btn-primary btn-lg w-full" disabled={busy}>{busy ? "Creating your workspace…" : "Create my workspace"}</button>
      <ErrorNote message={error} />
    </form>
  );
}

export function AcceptInviteButton({ token }: { token: string }) {
  const router = useRouter();
  const { busy, error, onSubmit } = useSubmit(async () => {
    await api("invites/accept", { body: { token } });
    router.push("/app");
    router.refresh();
  });
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <button className="btn-primary btn-lg w-full" disabled={busy}>{busy ? "Joining…" : "Join this workspace"}</button>
      <ErrorNote message={error} />
    </form>
  );
}

/** Sends the confirmation email again and says so. */
export function ResendVerification() {
  const [state, setState] = useState<"idle" | "busy" | "sent" | "off">("idle");
  const [error, setError] = useState<string | null>(null);
  if (state === "sent") return <p role="status" className="text-sm font-bold text-ok">Sent. Check your inbox (and spam).</p>;
  if (state === "off") return <p role="status" className="text-sm text-ink-soft">Email isn’t set up on this server, so no email could be sent. Use Continue with Google instead.</p>;
  return (
    <span className="inline-flex flex-col items-start gap-2">
      <button className="btn-secondary" disabled={state === "busy"} onClick={async () => {
        setState("busy"); setError(null);
        try {
          const { sent } = await api<{ sent: boolean }>("auth/verify/resend", { method: "POST" });
          setState(sent ? "sent" : "off");
        } catch (e) { setError(describeError(e)); setState("idle"); }
      }}>{state === "busy" ? "Sending…" : "Send the email again"}</button>
      <ErrorNote message={error} />
    </span>
  );
}

export function VerifyEmail({ token }: { token: string }) {
  const [state, setState] = useState<"working" | "done" | string>("working");
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    api("auth/verify", { body: { token } }).then(() => setState("done")).catch((e) => setState(describeError(e)));
  }, [token]);
  if (state === "working") return <p role="status" className="text-sm text-ink-soft">Checking your link…</p>;
  if (state === "done") return <p role="status" className="rounded-xl bg-ok-soft px-4 py-3 text-sm text-ok">Your email is verified. You can close this page or <a className="underline" href="/app">open SalesPilot</a>.</p>;
  return <ErrorNote message={state} />;
}

export function ResetRequestForm() {
  const [sent, setSent] = useState(false);
  const { busy, error, onSubmit } = useSubmit(async (v) => {
    await api("auth/reset/request", { body: { email: v.email } });
    setSent(true);
  });
  if (sent) return <p role="status" className="rounded-xl bg-ok-soft px-4 py-3 text-sm text-ok">If an account uses that email, a reset link is on its way. It works for 30 minutes.</p>;
  return (
    <form onSubmit={onSubmit} className="space-y-3.5">
      <label className="block"><span className="label">Email</span><input name="email" type="email" className="input" required autoComplete="email" /></label>
      <button className="btn-primary w-full" disabled={busy}>{busy ? "Sending…" : "Email me a reset link"}</button>
      <ErrorNote message={error} />
    </form>
  );
}

export function ResetConfirmForm({ token }: { token: string }) {
  const router = useRouter();
  const { busy, error, onSubmit } = useSubmit(async (v) => {
    if (v.password !== v.repeat) throw new Error("The two passwords don’t match.");
    await api("auth/reset/confirm", { body: { token, password: v.password } });
    router.push("/login?error=reset_done");
  });
  return (
    <form onSubmit={onSubmit} className="space-y-3.5">
      <label className="block"><span className="label">New password (at least 10 characters)</span><input name="password" type="password" className="input" required minLength={10} autoComplete="new-password" /></label>
      <label className="block"><span className="label">Repeat it</span><input name="repeat" type="password" className="input" required minLength={10} autoComplete="new-password" /></label>
      <button className="btn-primary w-full" disabled={busy}>{busy ? "Saving…" : "Set new password"}</button>
      <ErrorNote message={error} />
    </form>
  );
}
