-- Rescheduling and cancelling a planned meeting, with the reason shown to the team and sent to attendees.
ALTER TABLE meeting_plans ADD COLUMN previous_scheduled_at timestamptz;
ALTER TABLE meeting_plans ADD COLUMN reschedule_count integer NOT NULL DEFAULT 0;
ALTER TABLE meeting_plans ADD COLUMN change_reason text;
ALTER TABLE meeting_plans ADD COLUMN cancelled_at timestamptz;
-- Each calendar update sent by email carries a higher sequence, so calendars replace the old invitation.
ALTER TABLE meeting_plans ADD COLUMN ics_sequence integer NOT NULL DEFAULT 0;
