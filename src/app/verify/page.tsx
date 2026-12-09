import { AuthShell } from "@/components/auth-shell";
import { VerifyEmail } from "@/components/account-forms";

export const metadata = { title: "Verify your email" };
export const dynamic = "force-dynamic";

export default async function Verify({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <AuthShell>
      <h1 className="mb-5 text-3xl font-medium">Verify your email</h1>
      {token && /^[A-Za-z0-9_-]{20,100}$/.test(token) ? <VerifyEmail token={token} /> : <p role="alert" className="rounded-xl bg-bad-soft px-4 py-3 text-sm text-bad">This link is incomplete. Open the newest email from SalesPilot and use its button.</p>}
    </AuthShell>
  );
}
