/** Tells managers and leaders that a CRM update is waiting for them. The email names the client only; details stay in the app. */
import type { AuthContext } from "../auth/context";
import { siteUrl } from "../auth/team";
import { asSystem } from "../db/client";
import { layout, mailConfigured, sendMail } from "../email/mailer";

export async function notifyApprovers(ctx: AuthContext, input: { meetingId: string; accountName: string; dealName: string }, origin?: string): Promise<{ emailed: boolean; note: string }> {
  if (ctx.isDemo) return { emailed: false, note: "Guest workspaces don't send email." };
  if (!mailConfigured() && !process.env.VITEST) return { emailed: false, note: "Email is not set up; the update is waiting in the Approval center." };
  const approvers = await asSystem((q) => q.query<{ email: string; display_name: string }>(
    `SELECT u.email, u.display_name FROM organization_members m JOIN users u ON u.id = m.user_id
      WHERE m.organization_id = $1 AND m.user_id <> $2 AND m.role_key IN ('manager','leadership','admin') AND u.email_verified AND NOT u.is_demo`, [ctx.orgId, ctx.userId]));
  if (!approvers.length) return { emailed: false, note: "No other approver in this workspace; the update is waiting in the Approval center." };
  const url = `${siteUrl(origin)}/app/meetings/${input.meetingId}`;
  let sent = 0;
  for (const a of approvers.slice(0, 20)) {
    const body = layout(`A CRM update for ${input.accountName} is waiting for you`, [
      `Hi ${a.display_name.split(" ")[0]}, ${ctx.userName} added a meeting for ${input.dealName}. SalesPilot checked every quote and proposed changes to the CRM.`,
      "Nothing is written until you review the evidence and approve.",
    ], { label: "Review and approve", url });
    if (await sendMail({ to: a.email, subject: `Approval needed: ${input.accountName}`, ...body }, "approval_waiting")) sent++;
  }
  return { emailed: sent > 0, note: `Emailed ${sent} approver${sent === 1 ? "" : "s"}.` };
}
