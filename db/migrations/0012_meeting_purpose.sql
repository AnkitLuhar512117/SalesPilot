-- Why the meeting is held, in a sentence or two. It is what the invitation says; the full agenda stays in SalesPilot.
ALTER TABLE meeting_plans ADD COLUMN purpose text;
