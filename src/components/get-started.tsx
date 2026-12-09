"use client";

import Link from "next/link";
import { Beam } from "./beam";

/**
 * First screen of an empty workspace, for what this person's role can do: people who plan meetings and add calls
 * start there; leadership, who doesn't, invites the team (and, as the workspace owner, may take a sales role).
 */
export function GetStarted({ canWork = true, canInvite = false, isOwner = false }: { canWork?: boolean; canInvite?: boolean; isOwner?: boolean }) {
  return (
    <div className="card pop px-6 py-12 text-center">
      <div className="mx-auto w-fit"><Beam size={120} wave /></div>
      <h2 className="mt-4 text-2xl font-medium">Let’s set up your workspace</h2>
      {canWork ? (
        <>
          <p className="mx-auto mt-2 max-w-md text-sm text-ink-soft">Plan your next client meeting, add a call you’ve already had, or add a deal.</p>
          <div className="mt-6 flex flex-wrap items-start justify-center gap-3">
            <Link href="/app/plans/new" className="btn-primary">Plan a meeting</Link>
            <Link href="/app/workspace" className="btn-secondary">Add a call transcript</Link>
            <Link href="/app/deals" className="btn-secondary">Add a deal</Link>
          </div>
        </>
      ) : (
        <>
          <p className="mx-auto mt-2 max-w-md text-sm text-ink-soft">
            Your sales team plans meetings and adds their calls; you see the pipeline, the risks and every update waiting for approval.
            {canInvite ? " Start by inviting them." : ""}{isOwner ? " Running the calls yourself? Change your own role to Sales manager in Settings → Team." : ""}
          </p>
          {canInvite && <div className="mt-6 flex justify-center"><Link href="/app/settings" className="btn-primary">Invite your team</Link></div>}
        </>
      )}
    </div>
  );
}
