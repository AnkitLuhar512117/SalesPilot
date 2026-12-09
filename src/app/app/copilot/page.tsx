import { Card, PageHeader } from "@/components/ui";
import { can, ROLE_LABELS } from "@/lib/auth/context";
import { aiStatus } from "@/lib/ratelimit/service";
import { pageContext } from "@/lib/server/context";
import { Copilot } from "./copilot";

export const metadata = { title: "Rep Copilot" };

export default async function CopilotPage() {
  const ctx = await pageContext();
  const approver = can(ctx, "proposal.approve");
  const suggestions = ctx.role === "rep"
    ? ["What should I do next?", "Which of my deals are at risk?", "What meetings do I have this week?", "What’s waiting for approval?"]
    : ctx.role === "leadership"
      ? ["Give me the pipeline overview", "Which deals are at risk?", "What’s waiting for approval?", "What meetings are coming up?"]
      : ["What’s waiting for my approval?", "Which deals are at risk?", "Team pipeline overview", "What meetings are coming up?"];
  return (
    <>
      <PageHeader title="Rep Copilot" description={`Ask what’s going on: clients, status, risks, meetings and approvals. You’re a ${ROLE_LABELS[ctx.role].toLowerCase()}, so you see ${can(ctx, "pipeline.oversee") ? "the whole team’s pipeline" : "your workspace’s deals"}.`} />
      <div className="grid gap-5 lg:grid-cols-[1fr_18rem]">
        <Copilot suggestions={suggestions} configured={(await aiStatus()).configured} firstName={ctx.isDemo ? "there" : ctx.userName.split(" ")[0]!} />
        <Card title="What it can and can’t do" className="lg:self-start">
          <ul className="space-y-2.5 text-sm text-ink-soft">
            <li>It reads this workspace only, with your role’s access.</li>
            <li>It never changes the CRM, sends email or books meetings by itself.</li>
            <li>{approver ? "It can show an approval card. You approve by typing a one-time code, the same as in the Approval center." : "Only sales managers and leadership can approve CRM updates. The Copilot will tell you who needs to."}</li>
            <li>Without AI, simple rules answer the common questions, and say so.</li>
          </ul>
        </Card>
      </div>
    </>
  );
}
