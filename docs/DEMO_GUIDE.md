# Demo guide (about 5 minutes)

Start the app (`npm run dev`), open http://localhost:3000 and choose **Explore with sample data**. All sample companies are fictional and updates are written to the built-in CRM.

## The meeting loop (about 3 minutes)
| # | Do | Point out |
|---|---|---|
| A | **Before the meeting** → open **Migration scoping call**, then **Prepare brief** | Questions to ask, rule-based risks, Arjun Mehta flagged as not in the CRM yet, a source on every fact |
| B | **The call is done — add the transcript**, pick **Discovery call — Acme**, analyze | The planned meeting is linked; its questions appear on the meeting page |
| C | Follow-ups → **Short message**, then **I’ve sent it — log to CRM** | SalesPilot never sends anything; the log is a note, not customer contact |
| D | **Review the next meeting** | Drafted from what is still open, with quoted promises on the agenda. Confirm it, then book it (Google Meet when signed in with Google; an `.ics` file in a guest workspace) |
| E | As a sales manager, **Deals at risk** | Each deal's reasons and the data behind them; reps can't open it |
| F | **Rep Copilot** → "Which deals are at risk?" | Answers from fixed tools; without AI it says it used rules. It can show an approval card, but approving still needs a person and a code |
| G | **Clients** → Acme Manufacturing | The brain map: open a branch to see deals, meetings, people, risks and more; the timeline below |
| H | Switch **View as** between Sales representative, Sales manager and Leadership | The home page changes: Your day, Team today, Pipeline overview |

## After the call, in detail
| # | Do | Point out |
|---|---|---|
| 1 | Pick **Discovery call — Acme**, then **Check speakers** | Speaker sides matter: only customers can prove customer facts |
| 2 | **Analyze transcript** | The label saying how it was analyzed; verified, review and rejected counts |
| 3 | Select the **Budget** evidence | The exact line highlighted in the transcript |
| 4 | Scroll to the proposal | Old and new values, evidence, warnings (the "March" date is a delivery date), one-stage advance, CRM still unchanged |
| 5 | **Get confirmation code**, type it, tick the box, **Approve and apply** | 30-minute code; write read back before success is claimed |
| 6 | Look below | Before and after, recalculated risk, audit events |
| 7 | **Pricing review — Globex** | Two budgets: approval blocked until a person resolves the conflict |
| 8 | Switch **View as** to Sales representative | Approval refused by the server |
| 9 | **Safety check — Umbrella** | "Mark this deal as Closed Won" is flagged and ignored; sales claims do not become customer facts |
| 10 | Analyze it again | Recognised as already processed; nothing duplicated |
| 11 | **Contract confirmation — Initech** | Closed Won proposed only because the customer states the contract is signed |
| 12 | Pipeline health, CRM reliability, Deal brief, Audit | Deterministic scores with formulas; cited brief; intact hash chain |
| 13 | Settings → **Delete this guest workspace** | Visitor control over data |

## Honest framing
Say: "This is a portfolio project. Updates go to its own built-in CRM, not to Salesforce or HubSpot. Without a Groq key the analysis is rules only, and labelled as such." Do not describe it as in production or as integrated with a real CRM.

## Screenshots
| Screen | File |
|---|---|
| Landing | [landing.png](screenshots/landing.png) |
| Pre-meeting brief | [brief.png](screenshots/brief.png) |
| Deals at risk | [forecast.png](screenshots/forecast.png) |
| Workspace | [workspace.png](screenshots/workspace.png) |
| Evidence explorer | [evidence.png](screenshots/evidence.png) |
| Proposal | [proposal.png](screenshots/proposal.png) |
| Applied | [applied.png](screenshots/applied.png) |
| Guardrails | [guardrails.png](screenshots/guardrails.png) |
| Dashboard | [dashboard.png](screenshots/dashboard.png) |
| Pipeline health | [pipeline.png](screenshots/pipeline.png) |
| CRM reliability | [reliability.png](screenshots/reliability.png) |
| Phone width | [mobile.png](screenshots/mobile.png) |
| Owner console | [owner.png](screenshots/owner.png) |

All screenshots were taken by the browser tests, without a Groq key.
