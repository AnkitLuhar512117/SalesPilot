-- The meeting loop: plan an upcoming meeting, prepare from sources, then link the held meeting back to its plan.
CREATE TABLE meeting_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  deal_id uuid NOT NULL,
  title text NOT NULL,
  scheduled_at timestamptz NOT NULL,
  duration_minutes integer NOT NULL DEFAULT 30 CHECK (duration_minutes BETWEEN 5 AND 480),
  -- [{ name, role, side }] as typed by the user; never inferred.
  attendees jsonb NOT NULL DEFAULT '[]'::jsonb,
  agenda text,
  company_notes text,
  company_notes_flagged boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','held','cancelled')),
  brief jsonb,
  brief_engine text CHECK (brief_engine IN ('groq','demo')),
  brief_generated_at timestamptz,
  meeting_id uuid,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, deal_id) REFERENCES deals(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, meeting_id) REFERENCES meetings(organization_id, id) ON DELETE SET NULL (meeting_id)
);
CREATE INDEX meeting_plans_deal_idx ON meeting_plans (organization_id, deal_id, scheduled_at);
CREATE UNIQUE INDEX meeting_plans_meeting_idx ON meeting_plans (organization_id, meeting_id) WHERE meeting_id IS NOT NULL;

ALTER TABLE meeting_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE meeting_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON meeting_plans TO salespilot_app
  USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);
CREATE POLICY owner_access ON meeting_plans TO CURRENT_USER USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON meeting_plans TO salespilot_app;

-- Follow-ups: a short chat-style message beside the email, and a record of when a person logged it to the CRM.
ALTER TABLE follow_up_emails ADD COLUMN short_message text NOT NULL DEFAULT '';
ALTER TABLE follow_up_emails ADD COLUMN logged_at timestamptz;
ALTER TABLE follow_up_emails ADD COLUMN logged_by_name text;

-- Leaders can see which deals may slip and why.
INSERT INTO permissions (key, description) VALUES ('pipeline.oversee', 'See deals at risk of slipping across the team');
INSERT INTO role_permissions (role_key, permission_key) VALUES ('manager','pipeline.oversee'), ('admin','pipeline.oversee');
