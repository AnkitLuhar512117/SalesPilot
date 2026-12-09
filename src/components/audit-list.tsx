import type { AuditEvent } from "@/lib/audit/service";
import { Badge, Empty, when } from "./ui";

const TYPE = { user: "brand", ai: "brand", demo_engine: "warn", system: "neutral" } as const;
const TYPE_LABEL = { user: "person", ai: "model", demo_engine: "rules", system: "system" } as const;
const readable = (action: string) => action.replace(/^demo./, "guest.");

export function AuditList({ events }: { events: AuditEvent[] }) {
  if (!events.length) return <Empty title="No activity yet" />;
  return (
    <table className="table">
      <thead><tr><th>#</th><th>When</th><th>Who</th><th>What</th><th className="hidden md:table-cell">Details</th></tr></thead>
      <tbody>
        {events.map((e) => (
          <tr key={e.seq}>
            <td className="tabular-nums text-ink-faint">{e.seq}</td>
            <td className="whitespace-nowrap text-ink-soft">{when(e.createdAt)}</td>
            <td><span className="block">{e.actorName}</span><Badge tone={TYPE[e.actorType]}>{TYPE_LABEL[e.actorType]}</Badge></td>
            <td className="font-mono text-xs">{readable(e.action)}</td>
            <td className="hidden max-w-sm text-xs break-words text-ink-faint md:table-cell">{Object.entries(e.metadata).filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`).join(" · ")}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
