# Client info: Saranvi Pharma Distribution (sample deal)

> **Made up.** Saranvi Pharma Distribution, its people, numbers, incidents and plans are invented for testing SalesPilot AI. Any resemblance to a real company is not intended. The email addresses end in `.example`, a domain reserved for examples, so no invitation can reach a real inbox. The competitor "Ledgerline WMS" is invented too.

Four transcripts go with this sheet, each about half an hour:

| File | Meeting | When (IST) | Length |
|---|---|---|---|
| [06-first-meeting-saranvi-pharma.txt](06-first-meeting-saranvi-pharma.txt) | Discovery call | Mon 30 Nov 2026, 11:00 | ~29 min |
| [07-second-meeting-saranvi-pharma.txt](07-second-meeting-saranvi-pharma.txt) | Technical deep-dive and business case | Thu 3 Dec 2026, 15:00 | ~29 min |
| [08-third-meeting-saranvi-pharma.txt](08-third-meeting-saranvi-pharma.txt) | Proposal review | Sat 5 Dec 2026, 11:00 (today) | ~27 min |
| [09-final-call-saranvi-pharma.txt](09-final-call-saranvi-pharma.txt) | Final call | Sat 5 Dec 2026, 18:00 (today) | ~26 min |

What happens in each, and what SalesPilot should find, is in [PIPELINE_CHECKLIST.md](PIPELINE_CHECKLIST.md#third-full-deal-saranvi-pharma).

## The company

| | |
|---|---|
| Legal name | Saranvi Pharma Distribution Pvt Ltd |
| Website | saranvipharma.example |
| Industry | Pharmaceutical distribution |
| Head office | Pune, Maharashtra |
| Founded | 1994, as a single depot in Pune |
| Customers | About 6,500 pharmacies and 180 hospitals in Maharashtra, Gujarat, Goa and Karnataka |
| Warehouses | 11. Cold rooms (2–8 °C) at Pune, Bhiwandi and Nashik. Two sites, Goa and Hubballi, came through acquisitions |
| Products | About 38,000 SKUs. Bhiwandi ships about 9,000 order lines a day, up to 12,000 in the monsoon peak |
| People | About 1,450 employees. Around 110 pickers and packers at Bhiwandi, about 40% through two agencies |
| Systems | Microsoft Dynamics 365 Business Central (finance, purchasing, sales orders), an in-house barcode app for receiving, printed pick lists, 240 Zebra TC26 scanners on Android, Microsoft Entra ID |
| Known numbers | ₹6.8 crore of expired stock written off last financial year. ₹42 lakh of insulin lost at Nashik when a compressor tripped. 11 temperature excursions and 14 recalls last year |

## People

Their side:

| Name | Role | Email | Side | In which meetings |
|---|---|---|---|---|
| Priya Raghavan | Head of Supply Chain | priya.raghavan@saranvipharma.example | Customer | all four |
| Nikhil Joshi | Warehouse Operations Manager | nikhil.joshi@saranvipharma.example | Customer | 1, 2, final call (late) |
| Farah Sheikh | IT Manager | farah.sheikh@saranvipharma.example | Customer | all four |
| Anand Kulkarni | CFO, gives the final sign-off | anand.kulkarni@saranvipharma.example | Customer | 2 (last part), 3, final call |
| Sunita Rao | Head of Procurement | sunita.rao@saranvipharma.example | Customer | 3, final call |
| Dr. Kavita Menon | Quality Manager | (mentioned only) | Customer | not in any meeting |

Your side (leave the email empty, or use your own team's addresses):

| Name | Role | Side | In which meetings |
|---|---|---|---|
| Ishaan Kapoor | Account Executive (the salesperson) | Our team | all four |
| Meera Nair | Solutions Engineer | Our team | all four |
| Rohan Desai | Customer Success Lead | Our team | final call only |

Rohan's title contains the word "Customer", but he is on your side. Add him to the final call's plan as **Our team** and the transcript is read that way.

## Run it step by step

Today is Saturday 5 December 2026. Meetings 1 and 2 are in the past, and meetings 3 and 4 are today, so plan each one at the time below. A meeting can't be analysed as held in the future: if you analyse the final call before 18:00 IST, it is recorded as held "now".

### 1. Plan the discovery call

**Before the meeting → Plan a meeting → A new company**:

| Field | Type this |
|---|---|
| Company name | Saranvi Pharma Distribution Pvt Ltd |
| Website | saranvipharma.example |
| Industry | Pharmaceutical distribution |
| Deal name | Batch tracking and cold-chain monitoring |
| Meeting title | Discovery call |
| Date and time | 30 Nov 2026, 11:00 |
| Length | 30 minutes |
| Agenda | `How the warehouses run today` / `What prompted the conversation` / `Timing, budget and who decides`, one per line |
| Attendees | Priya Raghavan, Nikhil Joshi, Farah Sheikh (Customer); Meera Nair (Our team) |

**About the client.** This is what you knew before the first call. Copy it as it is:

**Their goals**

```
Bring down expiry write-offs across 11 warehouses and get live alerts for the three cold rooms (Pune, Bhiwandi, Nashik). Priya was asked by her management to reduce the write-offs this year.
```

**Budget or investment**

```
Not known yet. Farah said on the intro call that their CFO will want a business case before any number is discussed.
```

**Anything else**

```
Farah Sheikh (IT Manager) met our team at a supply chain meetup in Pune in the summer and asked for a call. Runs Microsoft Dynamics 365 Business Central and about 240 Zebra TC26 scanners. Three cold rooms, 2–8 °C. They have probably seen other warehouse vendors already.
```

Click **Save and prepare brief**.

### 2. Add the sources

Once the plan is saved, the company exists. Go to **Insights → Deal brief**. Under **Add a source**, choose **Saranvi Pharma Distribution Pvt Ltd** as the account and add the three sources below, one at a time. Then open the plan and click **Refresh the brief**. The sources appear in the brief's account overview, each with its own source tag (N, D or W).

Sources feed the **brief before a call**. They don't change what is read from a transcript: the facts proposed for the CRM come only from what was said in the meeting.

**Source 1.** Type: **Note (N)**. Title: `Intro call with Farah, 20 Nov`

```
Short intro call with Farah Sheikh, IT Manager, on 20 November. She found us after our talk on cold-room monitoring at a supply chain meetup in Pune.

What she told us:
- Saranvi runs 11 warehouses; three have cold rooms (Pune, Bhiwandi, Nashik).
- Business Central is the main system. Receiving runs on a small barcode app built in-house by a developer who has since left. Picking uses printed lists.
- About 240 Zebra TC26 scanners across the sites. She does not want to buy new hardware.
- The cold-room loggers are read with a USB cable once a week.
- Priya Raghavan, Head of Supply Chain, owns the topic. Farah will bring Priya and Nikhil Joshi (warehouse operations) to a first call.
- Any cloud system needs an IT security review before it goes live. Business data has to stay in India.

Our take: the cold-room alerts are the easy first win; expiry is the bigger story.
```

**Source 2.** Type: **Document (D)**. Title: `Company profile (from their website and intro deck)`

```
Saranvi Pharma Distribution Pvt Ltd, Pune. Founded 1994 as a single depot; 11 warehouses today, two of them (Goa, Hubballi) through acquisitions.

Customers: about 6,500 pharmacies and 180 hospitals across Maharashtra, Gujarat, Goa and Karnataka. Same-day delivery within city limits for orders before 11:00; four-hour emergency deliveries for hospitals.

Range: about 38,000 SKUs, including vaccines, insulin and some biologics kept at 2–8 °C. About 1,450 employees.

Leadership named on the website: Anand Kulkarni (CFO), Priya Raghavan (Head of Supply Chain), Sunita Rao (Head of Procurement).
```

**Source 3.** Type: **External research you pasted (W)**. Title: `Our notes on pharma distribution`

```
General notes from our own past projects, not about Saranvi specifically.

- Distributors usually let pharmacies return goods some months before expiry and issue a credit note. Whether the manufacturer takes those goods back, and for how much credit, differs by manufacturer. Batches that miss the return window are often a large part of the write-off.
- Picking by bin instead of by batch means the nearest carton gets picked, not the one that expires first.
- Cold rooms with standalone loggers usually find out about a temperature excursion days later. Every excursion needs an investigation report for the manufacturer.
- Recalls need a trace from the batch to every customer who received it. Without batch capture at dispatch this is done by searching invoices.
- Floor adoption depends on training every shift, including nights, and on screens in the pickers' own language.
```

**After meeting 1 (optional).** Add one more source before you refresh meeting 2's brief. Type: **Document (D)**. Title: `Write-off and recall summary (shared by Priya)`

```
Summary of the write-off report and recall log Priya shared after the discovery call.

- Expiry write-off last financial year: ₹6.8 crore.
- About 62% of it came from roughly 400 SKUs, mostly held in Nashik and Goa while demand was in Pune and Mumbai.
- For about a third of the expired batches, a newer batch of the same product was dispatched first.
- About ₹1.1 crore of the written-off batches could have gone back to the manufacturer for full credit if returned three months before expiry.
- Temperature excursions needing a full report: 11. The Nashik compressor failure lost ₹42 lakh of insulin.
- Recalls: 14, each traced by searching invoices; about two days per recall.
```

### 3. Analyse each meeting, then approve

On the plan page click **The call is done — add the transcript**. On **After the call**, the plan is already chosen: paste or upload the file and click **Analyze transcript**. Check the speaker sides card says **All set**, read the proposed CRM update, then approve it.

Each analysis also drafts the next meeting. Open it with **Review the next meeting**, change it as below and confirm it, then add the next transcript.

| Meeting | Draft to change | What to change |
|---|---|---|
| 1. Discovery call | (you planned it in step 1) | Nothing. Analyse `06-first-meeting-saranvi-pharma.txt` |
| 2. Technical deep-dive | Drafted from meeting 1 | Title "Technical deep-dive and business case". Time **3 Dec 2026, 15:00**. Add **Anand Kulkarni** (CFO, Customer). Confirm, then analyse `07-second-meeting-saranvi-pharma.txt` |
| 3. Proposal review | Drafted from meeting 2 | Title "Proposal review". Time **5 Dec 2026, 11:00**. Add **Sunita Rao** (Head of Procurement, Customer). Confirm, then analyse `08-third-meeting-saranvi-pharma.txt` |
| 4. Final call | Drafted from meeting 3 | Title "Final call". Time **5 Dec 2026, 18:00**. Add **Rohan Desai** (Customer Success Lead, **Our team**). Confirm, then analyse `09-final-call-saranvi-pharma.txt` |

The final call drafts the kickoff (the call agreed 9 Dec 2026). Keep it or cancel it.

**Why you set the times by hand:** a draft takes its date from the transcript only if that date is still in the future when you analyse it, and it uses the time of day of the first meeting. Every date agreed in meetings 1–3 has already passed today, and "6 pm today" names no date, so each draft gets a suggested time and you set the real one.

## Using SalesPilot AI on these transcripts

Each transcript is 26,000–30,000 characters. The free AI plan analyses up to 11,000 characters, so in AI mode SalesPilot says the transcript is too long for AI analysis and uses the rules engine instead, with a label saying so. Nothing is charged. The expected results in the checklist come from the rules engine, so they are the same either way. To try the AI on this deal, paste a shorter part of a call, for example the last ten minutes of meeting 2, where the budget and the proposal request are.
