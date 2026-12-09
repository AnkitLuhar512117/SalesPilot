/**
 * Showcase data: ten FICTIONAL client companies with meetings in every phase, for demonstrating SalesPilot.
 * Loaded only when a person presses "Load showcase data"; never automatically.
 *
 * Every company, person and figure here is invented. Each account says so in its description. Held meetings are not
 * typed into the database: their transcripts go through the real pipeline (rules engine only, so no AI quota is used),
 * so the facts, evidence and proposals you see are what the product actually produced. Nothing is approved here:
 * proposals wait in the Approval center for a person, as they always do.
 */
import { actor, recordAudit } from "../audit/service";
import { requirePermission, type AuthContext } from "../auth/context";
import { withTenant } from "../db/client";
import { AppError } from "../errors";
import { refreshDealIntelligence } from "../intelligence/service";
import { enforce } from "../ratelimit/service";
import { processTranscript } from "../services/workflow";

const DAY = 86_400_000;

type Line = [speaker: string, text: string];
type Meeting =
  | { kind: "held"; title: string; day: number; hour: number; minutes: number; with: string[]; lines: Line[] }
  | { kind: "planned" | "draft"; title: string; day: number; hour: number; minutes: number; with: string[]; agenda: string; movedFrom?: { day: number; reason: string } }
  | { kind: "cancelled"; title: string; day: number; hour: number; minutes: number; with: string[]; agenda: string; reason: string };

interface Client {
  name: string; industry: string; region: string; employees: number; about: string;
  people: Array<[name: string, title: string, buyingRole: string | null]>;
  rep: [name: string, title: string];
  deal: { name: string; stage: string; amount: number; currency: string; closeIn: number; fields?: Record<string, unknown> };
  meetings: Meeting[];
}

const AE: [string, string] = ["Ishaan Kapoor", "Account Executive"];
const AE2: [string, string] = ["Clara Jensen", "Account Executive"];
const AE3: [string, string] = ["Daniel Osei", "Account Executive"];

export const SHOWCASE: Client[] = [
  {
    name: "Haldenvale Foods", industry: "Food processing", region: "India", employees: 2100,
    about: "Packaged-food maker with three plants, looking to cut unplanned line stoppages.",
    people: [["Rhea Iyer", "Head of Operations", "Champion"], ["Vikram Shah", "CFO", "Decision-maker"], ["Anita Desai", "IT Manager", "Technical evaluator"]],
    rep: AE, deal: { name: "Haldenvale Plant Analytics", stage: "qualification", amount: 4_200_000, currency: "INR", closeIn: 70 },
    meetings: [
      { kind: "held", title: "Discovery call", day: -30, hour: 5, minutes: 40, with: ["Rhea Iyer", "Anita Desai"], lines: [
        ["Ishaan Kapoor", "Thanks for making time, Rhea. What made you look at plant analytics now?"],
        ["Rhea Iyer", "We are struggling with unplanned line stoppages, and our shift reports are compiled by hand every morning."],
        ["Anita Desai", "The platform must connect to our existing plant historian without new hardware."],
        ["Rhea Iyer", "We would like the first plant live by 30 June, before the festive production peak."],
        ["Rhea Iyer", "To be transparent, we are also evaluating Brightline Systems for this."],
        ["Ishaan Kapoor", "That helps. We will send a short reference architecture by Friday."],
        ["Ishaan Kapoor", "Let's schedule a scoping workshop with your plant team as the next step."],
      ] },
      { kind: "held", title: "Budget and scope review", day: -9, hour: 6, minutes: 45, with: ["Rhea Iyer", "Vikram Shah", "Anita Desai"], lines: [
        ["Ishaan Kapoor", "Last time the budget was still being worked out. Where has it landed?"],
        ["Vikram Shah", "We have set aside ₹42 lakh for the first phase this financial year."],
        ["Vikram Shah", "As CFO I give the final sign-off, once the plant head agrees."],
        ["Rhea Iyer", "Please send us a proposal for two plants by 20 December."],
        ["Anita Desai", "Our security review takes about two weeks, so share the data-flow diagram early."],
        ["Ishaan Kapoor", "We will share the diagram tomorrow and the proposal next week."],
      ] },
      { kind: "planned", title: "Proposal walkthrough", day: 3, hour: 6, minutes: 45, with: ["Rhea Iyer", "Vikram Shah"], agenda: "Walk through the two-plant proposal\nAgree the pilot plant\nSecurity review timeline" },
    ],
  },
  {
    name: "Corvane Freight", industry: "Logistics", region: "United Arab Emirates", employees: 900,
    about: "Regional freight operator running 340 trucks across the Gulf.",
    people: [["Omar Haddad", "Managing Director", "Decision-maker"], ["Layla Nasser", "Fleet Operations Manager", "Champion"]],
    rep: AE3, deal: { name: "Corvane Fleet Visibility", stage: "proposal", amount: 600_000, currency: "AED", closeIn: 45, fields: { budget_amount: 600_000, budget_currency: "AED", decision_maker: "Omar Haddad" } },
    meetings: [
      { kind: "held", title: "Discovery: fleet tracking", day: -21, hour: 8, minutes: 30, with: ["Omar Haddad", "Layla Nasser"], lines: [
        ["Daniel Osei", "What does a bad day look like for your dispatch team today?"],
        ["Layla Nasser", "Our dispatchers track every truck on spreadsheets, and late deliveries are costing us penalties."],
        ["Omar Haddad", "Our budget for this is AED 600,000, approved by the board."],
        ["Layla Nasser", "The system must work offline on desert routes and sync later."],
        ["Omar Haddad", "As Managing Director I make the final decision on vendors."],
        ["Daniel Osei", "Let's schedule a demo with your dispatch team as the next step."],
      ] },
      { kind: "held", title: "Proposal review", day: -6, hour: 9, minutes: 45, with: ["Omar Haddad", "Layla Nasser"], lines: [
        ["Daniel Osei", "You have had the proposal for a few days. What did you think?"],
        ["Omar Haddad", "It looks good, but we need a discount on the second year and better payment terms."],
        ["Layla Nasser", "We want to move forward if the pilot can start by 15 January."],
        ["Omar Haddad", "Our procurement team will send you a vendor registration form this week."],
        ["Daniel Osei", "We will send revised terms on Sunday."],
      ] },
      { kind: "planned", title: "Commercial terms call", day: 6, hour: 8, minutes: 30, with: ["Omar Haddad"], agenda: "Revised second-year pricing\nPayment terms\nPilot start date", movedFrom: { day: 2, reason: "Omar is travelling to Riyadh that week." } },
    ],
  },
  {
    name: "Brightwater Clinics", industry: "Healthcare", region: "United Kingdom", employees: 1300,
    about: "Group of outpatient clinics replacing phone-only appointment booking.",
    people: [["Hannah Clarke", "COO", "Decision-maker"], ["James Whitfield", "Head of Digital", "Champion"]],
    rep: AE2, deal: { name: "Brightwater Patient Scheduling", stage: "negotiation", amount: 85_000, currency: "GBP", closeIn: 20, fields: { budget_amount: 85_000, budget_currency: "GBP", decision_maker: "Hannah Clarke", pain_points: "Patients wait on hold; bookings are re-keyed by hand." } },
    meetings: [
      { kind: "held", title: "Terms and redlines", day: -18, hour: 10, minutes: 45, with: ["Hannah Clarke", "James Whitfield"], lines: [
        ["Clara Jensen", "Thanks both. Where are we on the contract?"],
        ["Hannah Clarke", "We need a discount for a three-year term, and our legal review will look at the liability clause."],
        ["James Whitfield", "We are keen to have the booking app live by 1 March for the spring clinics."],
        ["Clara Jensen", "We will come back with three-year pricing by Thursday."],
      ] },
      { kind: "held", title: "Contract confirmation", day: -2, hour: 11, minutes: 20, with: ["Hannah Clarke", "James Whitfield"], lines: [
        ["Clara Jensen", "Lovely to see you both. Any news from legal?"],
        ["Hannah Clarke", "Yes. We have signed the contract this morning and procurement has released the purchase order."],
        ["James Whitfield", "Our booking team will need access before 10 January for training."],
        ["Clara Jensen", "Excellent. We will arrange the kickoff meeting next week."],
      ] },
      { kind: "planned", title: "Implementation kickoff", day: 9, hour: 10, minutes: 60, with: ["Hannah Clarke", "James Whitfield"], agenda: "Introductions and roles\nTraining plan for the booking team\nGo-live checklist" },
    ],
  },
  {
    name: "Lumora Stores", industry: "Retail", region: "Singapore", employees: 2600,
    about: "Homeware chain with 48 stores, consolidating store reporting.",
    people: [["Wei Ling Tan", "Director of Merchandising", "Champion"], ["Arif Rahman", "Finance Manager", "Influencer"]],
    rep: AE3, deal: { name: "Lumora Store Insights", stage: "discovery", amount: 140_000, currency: "SGD", closeIn: 100 },
    meetings: [
      { kind: "held", title: "Intro call", day: -5, hour: 3, minutes: 30, with: ["Wei Ling Tan", "Arif Rahman"], lines: [
        ["Daniel Osei", "Tell me how store reporting works today."],
        ["Wei Ling Tan", "Our weekly stock reports take three days to assemble manually."],
        ["Arif Rahman", "We have roughly S$140k set aside for analytics next year."],
        ["Wei Ling Tan", "We need store-level dashboards refreshed every morning."],
        ["Wei Ling Tan", "We are also looking at Datawell for this."],
        ["Daniel Osei", "We will share two customer stories from retail this week."],
      ] },
      { kind: "draft", title: "Merchandising workshop", day: 12, hour: 3, minutes: 60, with: ["Wei Ling Tan"], agenda: "Which reports matter most\nStore data sources\nSuccess measures for a pilot" },
      { kind: "cancelled", title: "Store visit", day: 4, hour: 2, minutes: 90, with: ["Wei Ling Tan"], agenda: "Walk the flagship store\nSee the stock-count process", reason: "The flagship store refit moved to January." },
    ],
  },
  {
    name: "Teskar Steelworks", industry: "Manufacturing", region: "India", employees: 5400,
    about: "Integrated steel producer piloting predictive maintenance on its blast furnaces.",
    people: [["Suresh Menon", "VP of Operations", "Decision-maker"], ["Kavya Pillai", "Maintenance Lead", "Champion"]],
    rep: AE, deal: { name: "Teskar Predictive Maintenance", stage: "proposal", amount: 12_000_000, currency: "INR", closeIn: 60, fields: { budget_amount: 12_000_000, budget_currency: "INR", decision_maker: "Suresh Menon" } },
    meetings: [
      { kind: "held", title: "Discovery", day: -25, hour: 5, minutes: 45, with: ["Suresh Menon", "Kavya Pillai"], lines: [
        ["Ishaan Kapoor", "What started this conversation on your side?"],
        ["Kavya Pillai", "A single furnace outage last quarter cost us four days of output."],
        ["Suresh Menon", "We have approved a budget of ₹1.2 crore for predictive maintenance."],
        ["Kavya Pillai", "It must alert our engineers on mobile, in Hindi and English."],
        ["Suresh Menon", "I'm the final decision-maker on this."],
        ["Ishaan Kapoor", "Let's schedule a technical workshop with your maintenance team."],
      ] },
      { kind: "held", title: "Technical workshop", day: -12, hour: 5, minutes: 60, with: ["Suresh Menon", "Kavya Pillai"], lines: [
        ["Ishaan Kapoor", "Thanks for the sensor data. The vibration signals look usable."],
        ["Kavya Pillai", "Please send us a proposal covering both blast furnaces by 15 December."],
        ["Suresh Menon", "We are concerned about the implementation timeline during the annual shutdown."],
        ["Ishaan Kapoor", "We will prepare a phased plan and share it with the proposal."],
      ] },
      { kind: "planned", title: "Proposal presentation", day: 2, hour: 5, minutes: 60, with: ["Suresh Menon", "Kavya Pillai"], agenda: "Present the two-furnace proposal\nPhased plan around the shutdown\nCommercials" },
    ],
  },
  {
    name: "Novikk Mutual", industry: "Insurance", region: "Germany", employees: 1800,
    about: "Mutual insurer automating first-notice-of-loss claims handling.",
    people: [["Katrin Vogel", "Head of Claims", "Champion"], ["Lukas Brandt", "CIO", "Decision-maker"]],
    rep: AE2, deal: { name: "Novikk Claims Automation", stage: "qualification", amount: 95_000, currency: "EUR", closeIn: 90 },
    meetings: [
      { kind: "held", title: "Discovery", day: -15, hour: 9, minutes: 45, with: ["Katrin Vogel", "Lukas Brandt"], lines: [
        ["Clara Jensen", "How does a claim reach your handlers today?"],
        ["Katrin Vogel", "Claims handlers spend half their day copying data between systems manually."],
        ["Lukas Brandt", "All claims data must stay in an EU region, and the platform has to pass our security review."],
        ["Lukas Brandt", "The CIO signs off on every new platform, and that is me."],
        ["Katrin Vogel", "Our budget is about €95,000 per year."],
        ["Katrin Vogel", "We are comparing you with Claimsure at the moment."],
      ] },
      { kind: "planned", title: "Security and data residency review", day: 5, hour: 9, minutes: 60, with: ["Lukas Brandt"], agenda: "Hosting region and sub-processors\nAccess controls and audit log\nPen-test summary" },
      { kind: "cancelled", title: "Claims team demo", day: 1, hour: 10, minutes: 45, with: ["Katrin Vogel"], agenda: "Demo for six claims handlers", reason: "Katrin’s team is in year-end close; we will re-plan in January." },
    ],
  },
  {
    name: "Pellucid Bio Labs", industry: "Life sciences", region: "United States", employees: 420,
    about: "Contract research lab moving instrument data off shared drives.",
    people: [["Maya Patel", "Director of Research", "Decision-maker"], ["Ethan Brooks", "Lab Systems Manager", "Champion"]],
    rep: AE3, deal: { name: "Pellucid Lab Data Platform", stage: "negotiation", amount: 120_000, currency: "USD", closeIn: 30, fields: { budget_amount: 120_000, budget_currency: "USD", decision_maker: "Maya Patel" } },
    meetings: [
      { kind: "held", title: "Proposal review", day: -14, hour: 15, minutes: 45, with: ["Maya Patel", "Ethan Brooks"], lines: [
        ["Daniel Osei", "What feedback do you have on the proposal?"],
        ["Ethan Brooks", "Our scientists still lose hours finding instrument files on shared drives."],
        ["Maya Patel", "The scope is right, but we need better payment terms before we sign."],
        ["Daniel Osei", "We will send revised terms by Monday."],
      ] },
      { kind: "held", title: "Redlines call", day: -3, hour: 16, minutes: 30, with: ["Maya Patel", "Ethan Brooks"], lines: [
        ["Daniel Osei", "Did legal get through the agreement?"],
        ["Maya Patel", "We sent our redlines on the liability clause yesterday."],
        ["Ethan Brooks", "We are ready to proceed once legal signs off, hopefully by 18 December."],
        ["Maya Patel", "The Director of Research has the final say, and I am comfortable with the scope."],
      ] },
      { kind: "planned", title: "Final terms", day: 7, hour: 16, minutes: 30, with: ["Maya Patel"], agenda: "Close out the liability redlines\nConfirm the start date", movedFrom: { day: 4, reason: "Legal needs another week on the redlines." } },
    ],
  },
  {
    name: "Kaitomo Robotics", industry: "Robotics", region: "Japan", employees: 650,
    about: "Maker of warehouse robots, building a service portal for field engineers.",
    people: [["Haruto Sato", "Head of Service", "Champion"], ["Yui Nakamura", "Procurement Manager", "Influencer"]],
    rep: AE2, deal: { name: "Kaitomo Service Portal", stage: "discovery", amount: 18_000_000, currency: "JPY", closeIn: 120 },
    meetings: [
      { kind: "held", title: "Intro call", day: -4, hour: 1, minutes: 30, with: ["Haruto Sato", "Yui Nakamura"], lines: [
        ["Clara Jensen", "Thank you for joining so early. What should we know first?"],
        ["Haruto Sato", "Our field engineers lose time because service history is scattered across three systems."],
        ["Haruto Sato", "We need a portal in Japanese and English, launched by April."],
        ["Yui Nakamura", "We have set aside roughly ¥18 million for this project."],
        ["Yui Nakamura", "Our procurement process requires a formal RFP."],
      ] },
      { kind: "planned", title: "Service team workshop", day: 10, hour: 1, minutes: 60, with: ["Haruto Sato"], agenda: "Map the service-history sources\nPortal must-haves\nRFP timeline" },
    ],
  },
  {
    name: "Ridgeway College Group", industry: "Education", region: "Australia", employees: 1100,
    about: "Vocational college group answering student enquiries across five channels.",
    people: [["Olivia Grant", "Director of Admissions", "Champion"], ["Noah Fitzgerald", "CFO", "Decision-maker"]],
    rep: AE, deal: { name: "Ridgeway Enrolment CRM", stage: "qualification", amount: 70_000, currency: "AUD", closeIn: 55 },
    meetings: [
      { kind: "held", title: "Discovery", day: -20, hour: 23, minutes: 40, with: ["Olivia Grant"], lines: [
        ["Ishaan Kapoor", "How do enquiries reach your admissions team?"],
        ["Olivia Grant", "Enquiries come in through five channels and we answer them by hand."],
        ["Olivia Grant", "We need it live before the intake on 2 February."],
        ["Olivia Grant", "Our budget is A$70,000 for this year."],
      ] },
      { kind: "held", title: "Budget conversation", day: -7, hour: 23, minutes: 30, with: ["Olivia Grant", "Noah Fitzgerald"], lines: [
        ["Ishaan Kapoor", "Where does the budget stand after your planning round?"],
        ["Noah Fitzgerald", "The CFO approves anything above A$50,000, and that is me."],
        ["Noah Fitzgerald", "There might be a budget freeze until the new term, so this could be delayed."],
        ["Olivia Grant", "I will share our enquiry volumes with you this week."],
      ] },
      { kind: "draft", title: "Admissions team demo", day: 14, hour: 23, minutes: 45, with: ["Olivia Grant"], agenda: "Demo for the admissions team\nEnquiry routing\nReporting for the CFO" },
    ],
  },
  {
    name: "Mapleforge Power", industry: "Energy", region: "Canada", employees: 3000,
    about: "Utility moving field safety reporting from paper to mobile.",
    people: [["Grace Thompson", "Head of Safety", "Champion"], ["Liam Ouellette", "VP of Operations", "Decision-maker"]],
    rep: AE3, deal: { name: "Mapleforge Field Safety App", stage: "proposal", amount: 160_000, currency: "CAD", closeIn: 40, fields: { budget_amount: 160_000, budget_currency: "CAD", decision_maker: "Liam Ouellette" } },
    meetings: [
      { kind: "held", title: "Discovery", day: -16, hour: 15, minutes: 45, with: ["Grace Thompson", "Liam Ouellette"], lines: [
        ["Daniel Osei", "Walk me through what happens after an incident on site."],
        ["Grace Thompson", "Incident reports are filed on paper and take a week to reach head office."],
        ["Liam Ouellette", "We have budgeted C$160,000 for field safety this year."],
        ["Grace Thompson", "The app must work without signal on remote sites."],
        ["Liam Ouellette", "The VP of Operations makes the final decision, and that is me."],
      ] },
      { kind: "held", title: "Pilot results", day: -8, hour: 15, minutes: 30, with: ["Grace Thompson", "Liam Ouellette"], lines: [
        ["Daniel Osei", "How did the two-site pilot go?"],
        ["Grace Thompson", "The pilot cut reporting time from a week to a day."],
        ["Liam Ouellette", "We want to move forward. Please send us a proposal for all four regions by 12 December."],
        ["Daniel Osei", "We will send the four-region proposal next week."],
      ] },
      { kind: "planned", title: "Proposal Q&A", day: 4, hour: 15, minutes: 45, with: ["Grace Thompson", "Liam Ouellette"], agenda: "Questions on the four-region proposal\nRollout order\nTraining" },
      { kind: "planned", title: "Executive sponsor call", day: 15, hour: 16, minutes: 30, with: ["Liam Ouellette"], agenda: "Confirm sponsorship\nDecision timeline" },
    ],
  },
];

export const SHOWCASE_COUNTS = {
  clients: SHOWCASE.length,
  meetings: SHOWCASE.reduce((n, c) => n + c.meetings.length, 0),
  held: SHOWCASE.reduce((n, c) => n + c.meetings.filter((m) => m.kind === "held").length, 0),
};

const email = (name: string, company: string) => `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@${company.toLowerCase().replace(/[^a-z]+/g, "")}.example.com`;
const stamp = (i: number) => { const s = 20 + i * 47; return `[00:${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}]`; };

export interface ShowcaseResult { clients: number; meetings: number; held: number; upcoming: number; drafts: number; cancelled: number; proposals: number }

export async function loadShowcase(ctx: AuthContext): Promise<ShowcaseResult> {
  requirePermission(ctx, "transcript.process");
  await enforce(`showcase:${ctx.orgId}`, 3, 3600);
  // Meetings fall on weekdays: past ones move a day earlier, future ones a day later, until they do.
  const at = (day: number, hour: number) => {
    const d = new Date(Date.now() + day * DAY);
    while ([0, 6].includes(d.getUTCDay())) d.setTime(d.getTime() + (day < 0 ? -DAY : DAY));
    d.setUTCHours(hour, 0, 0, 0);
    return d.toISOString();
  };

  // 1. Companies, people, deals and the plans, in one transaction.
  const held: Array<{ dealId: string; planId: string; client: Client; meeting: Extract<Meeting, { kind: "held" }> }> = [];
  const dealIds: string[] = [];
  const result: ShowcaseResult = { clients: 0, meetings: 0, held: 0, upcoming: 0, drafts: 0, cancelled: 0, proposals: 0 };
  await withTenant(ctx.orgId, async (q) => {
    await q.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`showcase:${ctx.orgId}`]);
    const [taken] = await q.query<{ name: string }>("SELECT name FROM accounts WHERE lower(name) = ANY($1::text[]) LIMIT 1", [SHOWCASE.map((c) => c.name.toLowerCase())]);
    if (taken) throw new AppError("conflict", `Showcase data is already loaded (${taken.name} is in the CRM).`);
    const insert = async (table: string, row: Record<string, unknown>) => {
      const entries = Object.entries({ organization_id: ctx.orgId, ...row });
      const [r] = await q.query<{ id: string }>(`INSERT INTO ${table} (${entries.map(([k]) => k).join(",")}) VALUES (${entries.map((_, i) => `$${i + 1}`).join(",")}) RETURNING id`, entries.map(([, v]) => v));
      return r!.id;
    };
    for (const c of SHOWCASE) {
      const accountId = await insert("accounts", { name: c.name, industry: c.industry, region: c.region, employee_count: c.employees, description: `Fictional company for the showcase. ${c.about}` });
      for (const [full_name, title, buying_role] of c.people) await insert("contacts", { account_id: accountId, full_name, title, buying_role, email: email(full_name, c.name) });
      const firstMeeting = Math.min(...c.meetings.map((m) => m.day));
      const dealId = await insert("deals", {
        account_id: accountId, name: c.deal.name, stage_key: c.deal.stage, amount: c.deal.amount, amount_currency: c.deal.currency,
        expected_close_date: at(c.deal.closeIn, 0).slice(0, 10), owner_name: c.rep[0], stage_entered_at: at(Math.min(firstMeeting, -1) - 5, 9),
        last_customer_activity_at: at(Math.max(...c.meetings.filter((m) => m.day < 0).map((m) => m.day), -30), 12), ...c.deal.fields,
      });
      dealIds.push(dealId);
      result.clients++;
      for (const m of c.meetings) {
        const attendees = [
          ...m.with.map((name) => ({ name, role: c.people.find((p) => p[0] === name)?.[1] ?? null, side: "customer", email: email(name, c.name) })),
          { name: c.rep[0], role: c.rep[1], side: "vendor", email: null },
        ];
        const base = { deal_id: dealId, title: m.title, scheduled_at: at(m.day, m.hour), duration_minutes: m.minutes, attendees: JSON.stringify(attendees), created_by: ctx.userId };
        result.meetings++;
        if (m.kind === "held") {
          held.push({ dealId, client: c, meeting: m, planId: await insert("meeting_plans", { ...base, agenda: null, status: "planned" }) });
        } else if (m.kind === "cancelled") {
          await insert("meeting_plans", { ...base, agenda: m.agenda, status: "cancelled", cancelled_at: at(-1, 8), change_reason: m.reason, ics_sequence: 1 });
          result.cancelled++;
        } else {
          await insert("meeting_plans", {
            ...base, agenda: m.agenda, status: m.kind,
            ...(m.movedFrom ? { previous_scheduled_at: at(m.movedFrom.day, m.hour), reschedule_count: 1, change_reason: m.movedFrom.reason, ics_sequence: 1 } : {}),
          });
          if (m.kind === "draft") result.drafts++;
          else result.upcoming++;
        }
      }
    }
    await recordAudit(q, ctx.orgId, { ...actor(ctx), action: "crm.showcase_added", entityType: "organization", entityId: ctx.orgId, metadata: { clients: SHOWCASE.length } });
  });

  // 2. Each held meeting's transcript goes through the real pipeline, oldest first, on the rules engine.
  held.sort((a, b) => a.meeting.day - b.meeting.day);
  for (const h of held) {
    const text = h.meeting.lines.map(([speaker, line], i) => {
      const person = h.client.people.find((p) => p[0] === speaker);
      const label = person ? `${speaker} (${h.client.name}, ${person[1]})` : `${speaker} (${h.client.rep[1]})`;
      return `${stamp(i)} ${label}: ${line}`;
    }).join("\n");
    const r = await processTranscript(ctx, { dealId: h.dealId, planId: h.planId, format: "txt", text, title: h.meeting.title, mode: "demo", quiet: true });
    result.held++;
    if (r.proposalId) result.proposals++;
  }
  // Each held call drafts "the next meeting", as it always does. In a real week the next call would use that draft; here
  // the showcase planned its meetings itself, so the drafts would pile up. Keep only the latest draft, and only for a client
  // with nothing else coming up.
  await withTenant(ctx.orgId, async (q) => {
    await q.query(
      `DELETE FROM meeting_plans p WHERE p.deal_id = ANY($1::uuid[]) AND p.status = 'draft' AND p.source_meeting_id IS NOT NULL
         AND (EXISTS (SELECT 1 FROM meeting_plans o WHERE o.deal_id = p.deal_id AND o.source_meeting_id IS NULL AND o.status IN ('planned','draft') AND o.scheduled_at > now())
              OR EXISTS (SELECT 1 FROM meeting_plans n WHERE n.deal_id = p.deal_id AND n.status = 'draft' AND n.source_meeting_id IS NOT NULL AND n.created_at > p.created_at))`,
      [dealIds]);
    for (const id of dealIds) await refreshDealIntelligence(q, ctx.orgId, id);
  });
  return result;
}
