/**
 * Flight SP-101's script: each cartoon scene's title, length and subtitle. Kept apart from the drawings so the page can
 * also print the story as text. Every company and person in it is invented.
 */
export const STORY = [
  { title: "Kestrel & Vale", seconds: 4.5, caption: "Meet Kestrel & Vale, a B2B consulting firm. Their sales team is brilliant with clients, and buried in admin." },
  { title: "Buried in admin", seconds: 6, caption: "Before every call: hours of research and a brief from scratch. After it: notes, follow-up emails and CRM updates." },
  { title: "The miss", seconds: 6, caption: "Then the one thing that mattered slipped: a budget sign-off date, lost in old notes. The deal went to someone else." },
  { title: "Enter SalesPilot", seconds: 4.5, caption: "So the team brought in SalesPilot, with Beam in the cockpit." },
  { title: "Before the call", seconds: 6, caption: "Before the call, Maya gets a brief: who’s coming, their goals, questions to ask and risks. Every line shows its source." },
  { title: "After the call", seconds: 7, caption: "After the call, the transcript becomes facts: the budget, the deadline, the decision-maker. Each one is checked against the exact words." },
  { title: "The follow-up", seconds: 5, caption: "SalesPilot drafts the follow-up. Maya reads it and sends it herself." },
  { title: "The approval", seconds: 6.5, caption: "The CRM change waits for a manager. Dev checks it against the quote and approves it with a one-time code. Then it’s written and audited." },
  { title: "On time", seconds: 5.5, caption: "The deadline goes onto the next meeting’s agenda, so nothing slips. Flight SP-101: on time." },
  { title: "Landing", seconds: 5, caption: "SalesPilot. Walk in prepared. Walk out with proof." },
] as const;
