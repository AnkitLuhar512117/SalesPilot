import { Check } from "lucide-react";
import { redirect } from "next/navigation";
import { Logo } from "@/components/logo";
import { LoginGreeting } from "@/components/login-greeting";
import { googleConfigured } from "@/lib/auth/google";
import { config } from "@/lib/config";
import { currentContext } from "@/lib/server/context";
import { AuthPanel } from "./auth-panel";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

// Only these fixed messages can be shown; the query string never supplies text.
const NOTICES: Record<string, string> = {
  google_team: "This email was added to a team. Sign in with the password your team administrator gave you.",
  google_failed: "Google sign-in could not be completed. Please try again.",
  google_unavailable: "Google sign-in isn’t switched on for this site yet.",
  signup_closed: "New accounts are closed on this site.",
  invite_failed: "That invitation couldn’t be used. Check you signed in with the invited email, or ask for a new link.",
  reset_done: "Your password was changed. Sign in with the new one.",
};

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string; tab?: string }> }) {
  const ctx = await currentContext();
  if (ctx && !ctx.isDemo) redirect("/app");
  const params = await searchParams;
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden border-r border-line bg-sun p-12 text-[#1c1b18] lg:flex lg:flex-col lg:justify-between">
        <div aria-hidden className="ruled absolute inset-0 opacity-60" />
        <div className="relative w-fit"><Logo ink /></div>
        <div className="relative">
          <LoginGreeting size={170} />
          <p className="mt-8 max-w-md font-display text-[2.6rem] leading-[1.08] font-medium">Turn every client call into a CRM you can trust.</p>
          <ul className="mt-7 space-y-3 text-[0.95rem] font-medium">
            {["A brief before every meeting, with sources", "Quotes checked word for word after it", "A manager approves every CRM change"].map((t, i) => (
              <li key={t} className="rise flex items-center gap-3" style={{ animationDelay: `${200 + i * 130}ms` }}><span className="grid size-6 place-items-center rounded-full bg-[#1c1b18] text-[#ffd43b]"><Check size={14} strokeWidth={3} /></span>{t}</li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs font-medium text-[#1c1b18]/60">Your workspace is private to your team.</p>
      </aside>
      <main className="relative flex flex-col px-5 py-6 sm:px-10">
        <div className="flex items-center justify-between"><span className="lg:invisible"><Logo /></span></div>
        <div className="flex flex-1 flex-col items-center justify-center py-10">
          <LoginGreeting size={76} className="mb-6 w-full max-w-md lg:hidden" />
          <AuthPanel google={googleConfigured()} signup={config().ALLOW_SIGNUP} initialTab={params.tab === "signup" ? "up" : "in"} notice={NOTICES[params.error ?? ""] ?? null} />
        </div>
      </main>
    </div>
  );
}
