import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { ResetConfirmForm, ResetRequestForm } from "@/components/account-forms";
import { mailConfigured } from "@/lib/email/mailer";

export const metadata = { title: "Reset your password" };
export const dynamic = "force-dynamic";

export default async function Reset({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  const valid = token && /^[A-Za-z0-9_-]{20,100}$/.test(token);
  return (
    <AuthShell>
      <h1 className="text-3xl font-medium">{valid ? "Choose a new password" : "Reset your password"}</h1>
      <p className="mt-2 mb-6 text-sm text-ink-soft">{valid ? "Signing in again will be needed on every device." : "We’ll email you a link. If you signed up with Google, use Continue with Google instead."}</p>
      {valid ? <ResetConfirmForm token={token} /> : mailConfigured() ? <ResetRequestForm /> : <p className="rounded-xl bg-warn-soft px-4 py-3 text-sm text-warn">Email isn’t set up on this site, so reset links can’t be sent. Ask your workspace admin.</p>}
      <p className="mt-6 text-sm"><Link href="/login" className="text-ink-soft underline-offset-2 hover:underline">Back to sign in</Link></p>
    </AuthShell>
  );
}
