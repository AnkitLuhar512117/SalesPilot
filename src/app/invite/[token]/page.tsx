import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { AcceptInviteButton } from "@/components/account-forms";
import { AuthPanel } from "@/app/login/auth-panel";
import { ROLE_LABELS } from "@/lib/auth/context";
import { googleConfigured } from "@/lib/auth/google";
import { describeInvite } from "@/lib/auth/team";
import { config } from "@/lib/config";
import { AppError } from "@/lib/errors";
import { currentContext } from "@/lib/server/context";

export const metadata = { title: "Invitation" };
export const dynamic = "force-dynamic";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let invite: Awaited<ReturnType<typeof describeInvite>> | null = null;
  let problem: string | null = null;
  try {
    invite = /^[A-Za-z0-9_-]{20,100}$/.test(token) ? await describeInvite(token) : null;
    if (!invite) problem = "This invitation link is not valid.";
  } catch (error) {
    problem = error instanceof AppError ? error.message : "This invitation can’t be opened right now.";
  }
  const ctx = await currentContext();
  if (!invite) {
    return (
      <AuthShell>
        <h1 className="text-3xl font-medium">Invitation</h1>
        <p role="alert" className="mt-4 rounded-xl bg-bad-soft px-4 py-3 text-sm text-bad">{problem}</p>
        <Link href="/login" className="btn-secondary mt-5">Go to sign in</Link>
      </AuthShell>
    );
  }
  const roleLabel = ROLE_LABELS[invite.role];
  if (ctx && !ctx.isDemo) {
    return (
      <AuthShell>
        <h1 className="text-3xl font-medium">Join {invite.organizationName}</h1>
        <p className="mt-2 mb-6 text-sm text-ink-soft">{invite.invitedByName} invited {invite.email} as {roleLabel}. You’re signed in as {ctx.userName}; the invitation must match your account’s email.</p>
        <AcceptInviteButton token={token} />
      </AuthShell>
    );
  }
  return (
    <AuthShell>
      <AuthPanel google={googleConfigured()} signup={config().ALLOW_SIGNUP} initialTab="up" notice={null} invite={{ token, email: invite.email, organizationName: invite.organizationName, roleLabel }} />
    </AuthShell>
  );
}
