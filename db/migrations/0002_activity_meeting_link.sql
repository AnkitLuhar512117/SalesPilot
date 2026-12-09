-- Activities created from a transcript can contain quoted text, so they must be removed with their meeting
-- (explicit deletion and retention expiry both delete the meeting row).
ALTER TABLE activities ADD COLUMN meeting_id uuid;
ALTER TABLE activities ADD CONSTRAINT activities_meeting_fk
  FOREIGN KEY (organization_id, meeting_id) REFERENCES meetings(organization_id, id) ON DELETE CASCADE;
CREATE INDEX activities_meeting_idx ON activities (organization_id, meeting_id);
