import { SiteFooter, SiteHeader } from "@/components/site";
import { Card } from "@/components/ui";
import { currentContext } from "@/lib/server/context";

export const dynamic = "force-dynamic";
export const metadata = { title: "How it works" };

const SECTIONS: Array<[string, string[]]> = [
  ["Transcript to CRM", [
    "Input is validated (type, size, encoding), parsed into speaker turns and scanned for injected instructions.",
    "A language model, or the rules-only reader, returns strict structured data. Anything that doesn’t match is discarded.",
    "Each quote is matched against its cited segment. Money and dates are re-parsed from the quote by code.",
    "Changes are proposed only where evidence supports them. Nothing is written yet.",
  ]],
  ["Business rules enforced in code", [
    "Budgets, requirements, commitments and buying intent need customer-originated quotes.",
    "A deal advances one stage at a time, only when exit criteria are met.",
    "Closed Won requires a customer statement that a contract is already signed, or a verified signed contract.",
    "Conflicting values block approval until a person resolves them.",
    "Replaying a transcript creates nothing new.",
  ]],
  ["Approval", [
    "Requires the manager or admin role, an explicit confirmation and a one-time code valid for 30 minutes.",
    "Editing a proposal creates a new revision, voids earlier codes and re-runs every rule.",
    "Success is reported only after the CRM record is read back. Analysis components and tools cannot approve.",
  ]],
  ["Data handling", [
    "Model analysis sends the transcript (with emails, phone numbers and card-like numbers masked, and flagged lines withheld) to the AI provider named in the Privacy page. Names and business details are included.",
    "Guest workspaces expire and are removed. Signed-in organizations have a transcript retention period. Both can delete data sooner.",
    "Logs and processing records hold identifiers and counts, not transcript text.",
    "No GDPR, SOC 2 or other certification is claimed.",
  ]],
];

export default async function Docs() {
  const ctx = await currentContext();
  return (
    <>
      <SiteHeader signedIn={Boolean(ctx)} />
      <main className="container-x section max-w-3xl space-y-5">
        <h1 className="text-4xl font-medium">Under the hood</h1>
        <p className="text-ink-soft">The rules SalesPilot follows, enforced in code.</p>
        {SECTIONS.map(([title, items]) => (
          <Card key={title} title={title}><ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-ink-soft">{items.map((i) => <li key={i}>{i}</li>)}</ul></Card>
        ))}
      </main>
      <SiteFooter />
    </>
  );
}
