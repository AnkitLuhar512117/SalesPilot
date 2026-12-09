import { SalesTeamOnly } from "@/components/leaders-only";
import { Stepper } from "@/components/stepper";
import { pageAllowed } from "@/lib/auth/pages";
import { PageHeader } from "@/components/ui";
import { config } from "@/lib/config";
import { listDeals } from "@/lib/crm/repository";
import { withTenant } from "@/lib/db/client";
import { SAMPLES } from "@/lib/demo/samples";
import { SAMPLE_DEAL_NAMES } from "@/lib/demo/seed";
import { aiStatus } from "@/lib/ratelimit/service";
import { pageContext } from "@/lib/server/context";
import { listPlans } from "@/lib/services/plans";
import { ACCEPTED_EXTENSIONS } from "@/lib/transcripts/files";
import { Workspace } from "./workspace";

export const metadata = { title: "After the call" };

export default async function Page({ searchParams }: { searchParams: Promise<{ plan?: string }> }) {
  const ctx = await pageContext();
  if (!pageAllowed(ctx, "/app/workspace")) return <SalesTeamOnly title="After the call">Your sales team adds call transcripts here. You see what came of each call, and approve its CRM update.</SalesTeamOnly>;
  // Drafts too: the next meeting is drafted after each debrief, and people often hold it without confirming the draft first.
  const plans = (await listPlans(ctx)).filter((p) => p.status === "planned" || p.status === "draft").sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  // With no plan in the link, pick the one meeting that started in the last day, if there is exactly one: that is almost always the call just held.
  const now = Date.now();
  const recent = plans.filter((p) => { const t = new Date(p.scheduledAt).getTime(); return t <= now + 3_600_000 && t >= now - 86_400_000; });
  const requested = (await searchParams).plan ?? null;
  const deals = await withTenant(ctx.orgId, (q) => listDeals(q));
  const samples = SAMPLES.flatMap((s) => {
    const deal = deals.find((d) => d.name === SAMPLE_DEAL_NAMES[s.dealKey]);
    return deal ? [{ id: s.id, title: s.title, description: s.description, transcript: s.transcript, dealId: deal.id }] : [];
  });
  return (
    <>
      <PageHeader title="After the call" description="Upload or paste the transcript. Every quote is checked, then you get a CRM update to review and follow-ups to send. Nothing reaches the CRM until someone approves it." />
      <Stepper current={0} />
      <Workspace
        deals={deals.map((d) => ({ id: d.id, label: `${d.accountName} — ${d.name}`, accountId: d.accountId }))}
        samples={samples}
        ai={await aiStatus()}
        accept={ACCEPTED_EXTENSIONS.join(",")}
        maxChars={config().MAX_TRANSCRIPT_CHARS}
        isDemo={ctx.isDemo}
        plans={plans.map((p) => ({
          id: p.id, title: p.title, dealId: p.dealId, heldAt: p.scheduledAt,
          label: `${p.title} · ${p.accountName} · ${new Date(p.scheduledAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}${p.status === "draft" ? " (draft)" : ""}`,
          sides: Object.fromEntries(p.attendees.map((a) => [a.name, a.side])),
        }))}
        initialPlan={requested ?? (recent.length === 1 ? recent[0]!.id : null)}
        audioMax={config().GROQ_ENABLED && config().GROQ_API_KEY ? config().MAX_AUDIO_BYTES : 0}
      />
    </>
  );
}
