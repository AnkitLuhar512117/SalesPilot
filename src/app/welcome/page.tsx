import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { WelcomeForm } from "@/components/account-forms";
import type { GoogleIdentity } from "@/lib/auth/google";
import { readSigned } from "@/lib/crypto";

export const metadata = { title: "Welcome" };
export const dynamic = "force-dynamic";

export default async function Welcome() {
  const identity = readSigned<GoogleIdentity>((await cookies()).get("sp_google_new")?.value);
  if (!identity) redirect("/login");
  const first = identity.name.split(" ")[0] ?? identity.name;
  return (
    <AuthShell>
      <h1 className="text-3xl font-medium sm:text-4xl">Welcome, {first}</h1>
      <p className="mt-2 mb-6 text-sm text-ink-soft">Signed in with Google as {identity.email}. Two quick choices and your workspace is ready. To join a team instead, ask its manager for an invitation link.</p>
      <WelcomeForm firstName={first} />
    </AuthShell>
  );
}
