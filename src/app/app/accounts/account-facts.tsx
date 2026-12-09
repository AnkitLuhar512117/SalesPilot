"use client";

import { Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorNote } from "@/components/actions";
import { api, describeError } from "@/components/client";

/**
 * A client's industry or region in the accounts table. What the CRM holds is shown as is; a guess is shown with where it
 * came from; a person can set it, which makes it part of the CRM.
 */
export function FactCell({ accountId, field, value, guess, canEdit }: {
  accountId: string; field: "industry" | "region"; value: string | null; guess: { value: string; from: string } | null; canEdit: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value ?? guess?.value ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = field === "industry" ? "Industry" : "Region";

  if (editing) {
    return (
      <form className="flex min-w-44 flex-col gap-1.5" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await api(`accounts/${accountId}`, { method: "PATCH", body: { [field]: text } });
          setEditing(false);
          router.refresh();
        } catch (err) {
          setError(describeError(err));
        }
        setBusy(false);
      }}>
        <input className="input !py-1 text-sm" aria-label={label} maxLength={80} value={text} autoFocus onChange={(e) => setText(e.target.value)}
          placeholder={field === "industry" ? "e.g. Pharmaceuticals" : "e.g. Israel"} />
        <span className="flex gap-1.5">
          <button className="btn-primary !px-2.5 !py-1 !text-xs" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
          <button type="button" className="btn-secondary !px-2.5 !py-1 !text-xs" onClick={() => { setEditing(false); setText(value ?? guess?.value ?? ""); }}>Cancel</button>
        </span>
        <ErrorNote message={error} />
      </form>
    );
  }

  const edit = canEdit && (
    <button type="button" className="ml-1 inline-flex align-middle text-ink-faint hover:text-ink" aria-label={`Set ${label.toLowerCase()}`} title={`Set ${label.toLowerCase()}`} onClick={() => setEditing(true)}>
      <Pencil size={13} aria-hidden />
    </button>
  );
  if (value) return <span>{value}{edit}</span>;
  if (guess) return <span>{guess.value}{edit}<span className="block text-xs text-ink-faint">Guessed from {guess.from}</span></span>;
  return <span className="text-ink-faint">Not known yet{edit}</span>;
}
