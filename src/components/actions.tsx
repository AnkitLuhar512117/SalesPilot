"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { api, describeError } from "./client";

export function ErrorNote({ message }: { message: string | null }) {
  return message ? <p role="alert" className="rise rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad">{message}</p> : null;
}

export function StartDemoButton({ className = "btn-primary", children = "Explore with sample data" }: { className?: string; children?: ReactNode }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-start gap-2">
      <button
        className={className}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await api("demo/start", { method: "POST" });
            // The Dashboard first: the menu and the tour start from there.
            router.push("/app");
            router.refresh();
          } catch (e) {
            setError(describeError(e));
            setBusy(false);
          }
        }}
      >
        {busy ? "Preparing your workspace…" : children}
      </button>
      <ErrorNote message={error} />
    </span>
  );
}

export function ApiButton({ path, method = "POST", body, confirm, redirectTo, className = "btn-secondary", children }: {
  path: string; method?: string; body?: unknown; confirm?: string; redirectTo?: string; className?: string; children: ReactNode;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-start gap-2">
      <button
        className={className}
        disabled={busy}
        onClick={async () => {
          if (confirm && !window.confirm(confirm)) return;
          setBusy(true);
          setError(null);
          try {
            await api(path, { method, body });
            if (redirectTo) router.push(redirectTo);
            router.refresh();
          } catch (e) {
            setError(describeError(e));
          }
          setBusy(false);
        }}
      >
        {children}
      </button>
      <ErrorNote message={error} />
    </span>
  );
}

export interface Field { name: string; label: string; type?: string; required?: boolean; options?: Array<[string, string]>; textarea?: boolean; maxLength?: number }

export function ApiForm({ path, fields, submit, extra, redirectTo, done }: {
  path: string; fields: Field[]; submit: string; extra?: Record<string, unknown>; redirectTo?: string; done?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries([...new FormData(form)].filter(([, v]) => v !== ""));
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await api(path, { body: { ...extra, ...values } });
      form.reset();
      setSaved(true);
      if (redirectTo) router.push(redirectTo);
      router.refresh();
    } catch (e) {
      setError(describeError(e));
    }
    setBusy(false);
  }
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      {fields.map((f) => (
        <label key={f.name} className="block">
          <span className="label">{f.label}</span>
          {f.options ? (
            <select name={f.name} className="input" required={f.required}>{f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          ) : f.textarea ? (
            <textarea name={f.name} className="input min-h-24" required={f.required} maxLength={f.maxLength} />
          ) : (
            <input name={f.name} type={f.type ?? "text"} className="input" required={f.required} maxLength={f.maxLength} />
          )}
        </label>
      ))}
      <button className="btn-primary" disabled={busy}>{busy ? "Working…" : submit}</button>
      {saved && done && <p role="status" className="text-sm text-ok">{done}</p>}
      <ErrorNote message={error} />
    </form>
  );
}

export function RoleSwitcher({ role }: { role: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <label className="flex items-center gap-2 text-xs text-ink-soft">
      <span className="whitespace-nowrap">View as</span>
      <select
        className="input !w-auto !py-1.5 !text-xs"
        value={role}
        disabled={busy}
        onChange={async (e) => {
          setBusy(true);
          try {
            await api("demo/role", { body: { role: e.target.value } });
            // Each role has its own menu, home page and tour; the page open now may not be in the new role's menu.
            router.push("/app");
            router.refresh();
          } catch {
            /* the role stays as it was */
          }
          setBusy(false);
        }}
      >
        <option value="rep">Sales person</option>
        <option value="manager">Sales manager</option>
        <option value="leadership">Leadership</option>
        <option value="admin">Workspace admin</option>
      </select>
    </label>
  );
}
