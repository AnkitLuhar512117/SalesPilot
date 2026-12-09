-- Teams, Google Calendar, the orchestrator's run log and personal access tokens for the MCP server.

-- ---------- roles ----------
INSERT INTO roles (key, description) VALUES ('leadership', 'Sales leadership');
INSERT INTO permissions (key, description) VALUES ('team.invite', 'Invite people to the workspace');
INSERT INTO role_permissions (role_key, permission_key) VALUES
  ('leadership','crm.read'), ('leadership','transcript.process'), ('leadership','proposal.edit'), ('leadership','proposal.approve'),
  ('leadership','data.delete'), ('leadership','pipeline.oversee'), ('leadership','team.invite'),
  ('manager','team.invite'), ('admin','team.invite');

-- The person who created a workspace manages it, whatever sales role they chose.
ALTER TABLE organization_members ADD COLUMN is_owner boolean NOT NULL DEFAULT false;
UPDATE organization_members SET is_owner = true WHERE role_key = 'admin';

ALTER TABLE users ADD COLUMN time_zone text NOT NULL DEFAULT 'Asia/Kolkata';

-- ---------- invitations, email verification and password reset (global: read before a tenant is known) ----------
CREATE TABLE organization_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email text NOT NULL,
  role_key text NOT NULL REFERENCES roles(key),
  token_hash text NOT NULL UNIQUE,
  invited_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invited_by_name text NOT NULL,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX organization_invites_org_idx ON organization_invites (organization_id, created_at DESC);

CREATE TABLE email_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('verify','reset')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- personal access tokens for the MCP server (global: resolved before the tenant is known) ----------
CREATE TABLE access_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  prefix text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  scope text NOT NULL CHECK (scope IN ('read','read_write')),
  expires_at timestamptz NOT NULL,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX access_tokens_user_idx ON access_tokens (user_id, created_at DESC);

-- ---------- Google Calendar connection, one per person per workspace (tokens encrypted with APP_SECRET) ----------
CREATE TABLE google_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  google_email text NOT NULL,
  refresh_token_enc text NOT NULL,
  access_token_enc text,
  access_expires_at timestamptz,
  scopes text NOT NULL,
  status text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected','needs_reconnect')),
  connected_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, user_id)
);

-- ---------- meeting plans: drafts, attendee emails (inside attendees), client context and calendar booking ----------
ALTER TABLE meeting_plans DROP CONSTRAINT meeting_plans_status_check;
ALTER TABLE meeting_plans ADD CONSTRAINT meeting_plans_status_check CHECK (status IN ('draft','planned','held','cancelled'));
-- { goals, investment, other } typed or pasted by the person; untrusted text, screened before use.
ALTER TABLE meeting_plans ADD COLUMN client_context jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE meeting_plans ADD COLUMN source_meeting_id uuid;
ALTER TABLE meeting_plans ADD COLUMN calendar_event_id text;
ALTER TABLE meeting_plans ADD COLUMN calendar_link text;
ALTER TABLE meeting_plans ADD COLUMN meet_link text;
ALTER TABLE meeting_plans ADD COLUMN invites_sent_at timestamptz;
ALTER TABLE meeting_plans ADD COLUMN booked_by_name text;

-- Follow-ups say who they are for.
ALTER TABLE follow_up_emails ADD COLUMN recipients jsonb NOT NULL DEFAULT '{"to":[],"cc":[]}'::jsonb;

-- ---------- orchestrator run log: which steps ran, with which engine, and what happened ----------
CREATE TABLE pipeline_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('brief','debrief','approval','copilot','transcription')),
  subject_id uuid,
  status text NOT NULL CHECK (status IN ('running','succeeded','degraded','failed')),
  steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  started_by uuid,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX pipeline_runs_subject_idx ON pipeline_runs (organization_id, subject_id, started_at DESC);

-- Shared AI quota is tracked per model, since Groq's free limits are per model.
ALTER TABLE ai_reservations ADD COLUMN model text NOT NULL DEFAULT 'openai/gpt-oss-120b';
CREATE INDEX ai_reservations_model_idx ON ai_reservations (model, created_at);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['google_connections','pipeline_runs'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I TO salespilot_app USING (organization_id = nullif(current_setting(''app.org_id'', true), '''')::uuid) WITH CHECK (organization_id = nullif(current_setting(''app.org_id'', true), '''')::uuid)', t);
    EXECUTE format('CREATE POLICY owner_access ON %I TO CURRENT_USER USING (true) WITH CHECK (true)', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO salespilot_app', t);
  END LOOP;
END $$;
