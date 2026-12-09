import { LeadersOnly } from "@/components/leaders-only";
import { Badge, Card, PageHeader } from "@/components/ui";
import { pageAllowed } from "@/lib/auth/pages";
import { EXTERNAL_INTEGRATIONS } from "@/lib/crm/external";
import { WRITABLE_FIELDS, type WritableField } from "@/lib/policy/engine";
import { pageContext } from "@/lib/server/context";
import { describeTools } from "@/lib/tools/registry";

export const metadata = { title: "Integrations" };

export default async function Integrations() {
  const ctx = await pageContext();
  if (!pageAllowed(ctx, "/app/integrations")) return <LeadersOnly title="Integrations" who="For workspace admins" back={{ href: "/app/settings", label: "Your own settings are in Settings" }}>Connecting SalesPilot to other tools is looked after by the people who manage the workspace.</LeadersOnly>;
  return (
    <>
      <PageHeader title="Integrations" description="SalesPilot’s built-in CRM is live. Connectors for outside CRMs aren’t available yet." />
      <Card title="SalesPilot CRM (built in)" actions={<Badge tone="ok">Active</Badge>}><p className="text-sm text-ink-soft">Reads records, validates fields, writes each approved change once, detects conflicts and reads the record back. Nothing is sent to an outside CRM.</p></Card>
      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        {EXTERNAL_INTEGRATIONS.map((i) => (
          <Card key={i.provider} title={i.name} actions={<Badge>Not available yet</Badge>}>
            <p className="text-xs text-ink-faint">Object: {i.object} · {i.authentication}</p>
            <details className="mt-2 text-sm"><summary className="cursor-pointer">Draft field mapping (untested)</summary>
              <ul className="mt-2 space-y-1 text-xs text-ink-soft">{Object.entries(i.fieldMap).map(([k, v]) => <li key={k}>{WRITABLE_FIELDS[k as WritableField].label} → <code>{v ?? "custom property required"}</code></li>)}</ul>
            </details>
          </Card>
        ))}
      </div>
      <Card title="Read-only HTTP tools (plain HTTP; the MCP server is under Settings → Access tokens)" pad={false} className="mt-5">
        <table className="table"><tbody>{describeTools().map((t) => <tr key={t.name}><td className="font-mono text-xs">POST /api/v1/tools/{t.name}</td><td className="text-ink-soft">{t.description}</td></tr>)}</tbody></table>
      </Card>
    </>
  );
}
