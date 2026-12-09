import { Badge, Card, type Tone } from "@/components/ui";
import type { ContactDetail } from "@/lib/transcripts/contacts";

const ASKED: Record<ContactDetail["intent"], [Tone, string]> = {
  change: ["warn", "Asked to change"],
  invite: ["brand", "Asked to invite"],
  share: ["neutral", "Shared"],
};

/**
 * Email addresses and phone numbers said in the call, read from the transcript by code, exactly as written. They fill
 * the follow-up's recipients and the draft of the next meeting; CRM contacts are never changed from here.
 */
export function ContactDetails({ details }: { details: Array<ContactDetail & { crm: string | null }> }) {
  return (
    <Card title="Contact details from the call">
      <p className="mb-3 text-xs text-ink-faint">
        Read from the transcript exactly as said, not by the AI. The follow-up and the draft of the next meeting already use them. CRM contacts are not changed automatically.
      </p>
      <ul className="divide-y divide-line">
        {details.map((d) => {
          const [tone, label] = d.outdated ? (["neutral", "Replaced"] as [Tone, string]) : ASKED[d.intent];
          return (
            <li key={`${d.kind}:${d.value}`} className="space-y-1 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className={d.outdated ? "font-mono text-ink-faint line-through" : "font-mono font-semibold"}>{d.value}</span>
                <span className="text-ink-soft">{d.person ? `${d.person}${d.role ? ` · ${d.role}` : ""}` : d.kind === "email" ? "Shared address" : "Number not tied to a person"}</span>
                <Badge tone={tone}>{label}</Badge>
                {d.kind === "phone" && <Badge>Phone</Badge>}
              </div>
              {d.replaces && <p className="text-xs text-ink-soft">Replaces <span className="font-mono">{d.replaces}</span></p>}
              {d.crm && <p className="text-xs text-ink-soft">{d.crm}</p>}
              <p className="text-xs text-ink-faint">S{d.seq}{d.speaker ? ` · ${d.speaker}` : ""}: “{d.quote}”</p>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
