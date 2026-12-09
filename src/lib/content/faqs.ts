/** Shown in the FAQ section and offered by Beam. Keep every answer true to how the product behaves. */
export const FAQS: Array<{ q: string; a: string }> = [
  { q: "What does SalesPilot do?", a: "It helps with both sides of a sales meeting. Before it, you get a brief: questions to ask, risks, next actions and the source of every fact. After it, the transcript becomes proposed CRM updates and follow-ups, each tied to a word-for-word quote and applied only after a person approves." },
  { q: "What goes into the pre-meeting brief?", a: "What the CRM already knows about the company and deal, plus the attendees, agenda and notes you type in. Every factual line cites its source. Risks and next actions come from fixed rules, not from a model, and attendees who aren’t in the CRM yet are pointed out." },
  { q: "How does it tell which deals may slip?", a: "Managers and admins get a list of open deals scored by warning signs on the record — a close date that has passed or keeps moving, a quiet customer, no decision-maker or budget, overdue promises and more. Each deal shows the reasons and the data behind them. It’s a rule-based outlook, not a statistical forecast." },
  { q: "Can it change my CRM on its own?", a: "No. Analysis only creates a proposal. Someone with approval rights has to review it and type a confirmation code before anything is written." },
  { q: "Which CRMs does it connect to?", a: "Today it writes to SalesPilot’s built-in CRM. Connectors for Salesforce, HubSpot and Microsoft Dynamics are designed but not available yet." },
  { q: "Which files can I upload?", a: "TXT, VTT, SRT, JSON, CSV, HTML, RTF, DOCX and text-based PDF files, or you can paste the transcript. Audio and scanned images aren’t supported." },
  { q: "How is the transcript analyzed?", a: "SalesPilot AI, a language model run by our AI provider, reads the text, with emails, phone numbers and card-like numbers masked first. If it isn’t reachable or the daily allowance is used up, a simpler rule-based reader runs instead, and the result says so." },
  { q: "How do I know a value is real?", a: "Every quote must exist exactly in your transcript. Budgets, requirements and commitments also have to come from the customer, not from your own side." },
  { q: "Who can approve changes?", a: "Sales managers and administrators. Sales representatives can process meetings and review evidence." },
  { q: "Does it send the follow-up emails?", a: "No. It drafts an email and a short message from verified quotes. You send them yourself, then click to log the follow-up on the deal." },
  { q: "Can I try it without an account?", a: "Yes. “Explore with sample data” opens a private temporary workspace with fictional companies. Please don’t add confidential information to it." },
  { q: "Can I delete my data?", a: "Managers can delete any meeting along with its transcript and evidence. A temporary guest workspace can be deleted completely from Settings." },
];
