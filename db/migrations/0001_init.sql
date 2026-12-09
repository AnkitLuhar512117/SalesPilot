-- SalesPilot AI schema. Portable PostgreSQL (Neon, Supabase, self-hosted, PGlite).
-- Tenant isolation: every tenant-owned table carries organization_id and has row-level security.
-- Application queries run as role salespilot_app with app.org_id set per transaction.

-- ---------- identity & tenancy ----------
CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'standard' CHECK (kind IN ('standard','demo')),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  display_name text NOT NULL,
  password_hash text,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE roles (
  key text PRIMARY KEY,
  description text NOT NULL
);

CREATE TABLE permissions (
  key text PRIMARY KEY,
  description text NOT NULL
);

CREATE TABLE role_permissions (
  role_key text NOT NULL REFERENCES roles(key) ON DELETE CASCADE,
  permission_key text NOT NULL REFERENCES permissions(key) ON DELETE CASCADE,
  PRIMARY KEY (role_key, permission_key)
);

CREATE TABLE organization_members (
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_key text NOT NULL REFERENCES roles(key),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, user_id)
);

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE demo_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  ip_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- global protection tables (no tenant data) ----------
CREATE TABLE rate_limit_buckets (
  bucket_key text NOT NULL,
  window_start timestamptz NOT NULL,
  count integer NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket_key, window_start)
);

CREATE TABLE ai_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_key text NOT NULL,
  ip_hash text NOT NULL,
  user_key text,
  tokens integer NOT NULL,
  active boolean NOT NULL DEFAULT true,
  lease_expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_reservations_created_idx ON ai_reservations (created_at);

CREATE TABLE system_flags (
  key text PRIMARY KEY,
  value text NOT NULL,
  expires_at timestamptz
);

-- ---------- CRM ----------
CREATE TABLE deal_stages (
  key text PRIMARY KEY,
  label text NOT NULL,
  position integer NOT NULL,
  is_closed boolean NOT NULL DEFAULT false
);

CREATE TABLE accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  industry text,
  region text,
  website text,
  employee_count integer,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, id)
);

CREATE TABLE contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  account_id uuid NOT NULL,
  full_name text NOT NULL,
  title text,
  email text,
  buying_role text,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, account_id) REFERENCES accounts(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE deals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  account_id uuid NOT NULL,
  name text NOT NULL,
  stage_key text NOT NULL REFERENCES deal_stages(key),
  amount numeric(14,2),
  budget_amount numeric(14,2),
  budget_currency text,
  expected_close_date date,
  implementation_timeline text,
  decision_maker text,
  next_step text,
  next_step_due date,
  next_meeting_at timestamptz,
  competitor text,
  customer_requirements text,
  pain_points text,
  procurement_notes text,
  owner_name text,
  proposal_sent_at timestamptz,
  stage_entered_at timestamptz NOT NULL DEFAULT now(),
  last_customer_activity_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, account_id) REFERENCES accounts(organization_id, id) ON DELETE CASCADE
);
CREATE INDEX deals_account_idx ON deals (organization_id, account_id);

CREATE TABLE deal_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  deal_id uuid NOT NULL,
  field text NOT NULL,
  old_value text,
  new_value text,
  source text NOT NULL,
  proposal_id uuid,
  changed_by text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, deal_id) REFERENCES deals(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  deal_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('call','email','meeting','note','commitment','task')),
  summary text NOT NULL,
  owner_side text CHECK (owner_side IN ('customer','vendor')),
  due_date date,
  completed_at timestamptz,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, deal_id) REFERENCES deals(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  account_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('note','document','research')),
  title text NOT NULL,
  content text NOT NULL,
  injection_flagged boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, account_id) REFERENCES accounts(organization_id, id) ON DELETE CASCADE
);

-- ---------- meetings & transcripts ----------
CREATE TABLE meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  deal_id uuid NOT NULL,
  title text NOT NULL,
  held_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, deal_id) REFERENCES deals(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE meeting_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  meeting_id uuid NOT NULL,
  speaker_name text NOT NULL,
  side text NOT NULL CHECK (side IN ('customer','vendor','unknown')),
  role_label text,
  UNIQUE (meeting_id, speaker_name),
  FOREIGN KEY (organization_id, meeting_id) REFERENCES meetings(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE transcripts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  meeting_id uuid NOT NULL,
  deal_id uuid NOT NULL,
  source_format text NOT NULL,
  content_hash text NOT NULL,
  char_count integer NOT NULL,
  injection_flags jsonb NOT NULL DEFAULT '[]',
  warnings jsonb NOT NULL DEFAULT '[]',
  retention_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, deal_id, content_hash),
  FOREIGN KEY (organization_id, meeting_id) REFERENCES meetings(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE transcript_segments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  transcript_id uuid NOT NULL,
  seq integer NOT NULL,
  speaker_name text,
  speaker_side text NOT NULL CHECK (speaker_side IN ('customer','vendor','unknown')),
  timestamp_label text,
  content text NOT NULL,
  injection_flagged boolean NOT NULL DEFAULT false,
  UNIQUE (transcript_id, seq),
  FOREIGN KEY (organization_id, transcript_id) REFERENCES transcripts(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE evidence_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('transcript','signed_contract_artifact')),
  transcript_id uuid,
  label text NOT NULL,
  verified_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, transcript_id) REFERENCES transcripts(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE evidence_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  source_id uuid NOT NULL,
  transcript_id uuid NOT NULL,
  segment_seq integer,
  ref text NOT NULL,
  category text NOT NULL,
  statement text NOT NULL,
  value text,
  certainty text NOT NULL DEFAULT 'explicit',
  cited_segment text NOT NULL,
  quote text NOT NULL,
  speaker_name text,
  speaker_side text NOT NULL,
  timestamp_label text,
  status text NOT NULL CHECK (status IN ('verified','needs_review','unknown','rejected','not_applicable')),
  reasons jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, source_id) REFERENCES evidence_sources(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, transcript_id) REFERENCES transcripts(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE meeting_summaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  meeting_id uuid NOT NULL,
  transcript_id uuid NOT NULL,
  engine text NOT NULL CHECK (engine IN ('groq','demo')),
  engine_note text,
  summary jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, transcript_id),
  FOREIGN KEY (organization_id, transcript_id) REFERENCES transcripts(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE follow_up_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  transcript_id uuid NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  origin text NOT NULL CHECK (origin IN ('groq','template')),
  edited boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, transcript_id),
  FOREIGN KEY (organization_id, transcript_id) REFERENCES transcripts(organization_id, id) ON DELETE CASCADE
);

-- ---------- proposals & approvals ----------
CREATE TABLE crm_proposals (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  deal_id uuid NOT NULL,
  transcript_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('pending','applying','applied','rejected','failed','conflict')),
  revision integer NOT NULL DEFAULT 1,
  content_hash text NOT NULL,
  base_deal_version integer NOT NULL,
  engine text NOT NULL CHECK (engine IN ('groq','demo')),
  warnings jsonb NOT NULL DEFAULT '[]',
  created_by uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, deal_id, transcript_id),
  FOREIGN KEY (organization_id, deal_id) REFERENCES deals(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, transcript_id) REFERENCES transcripts(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE proposal_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  proposal_id uuid NOT NULL,
  field text NOT NULL,
  current_value text,
  proposed_value text NOT NULL,
  original_proposed_value text NOT NULL,
  evidence_quote_id uuid,
  reason text NOT NULL,
  status text NOT NULL CHECK (status IN ('verified','needs_review','rejected')),
  warnings jsonb NOT NULL DEFAULT '[]',
  human_edited boolean NOT NULL DEFAULT false,
  included boolean NOT NULL DEFAULT true,
  position integer NOT NULL DEFAULT 0,
  UNIQUE (proposal_id, field),
  FOREIGN KEY (organization_id, proposal_id) REFERENCES crm_proposals(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  proposal_id uuid NOT NULL,
  decision text NOT NULL CHECK (decision IN ('approved','rejected')),
  decided_by uuid NOT NULL,
  decided_by_name text NOT NULL,
  role_key text NOT NULL,
  revision integer NOT NULL,
  content_hash text NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, proposal_id) REFERENCES crm_proposals(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE approval_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  proposal_id uuid NOT NULL,
  user_id uuid NOT NULL,
  code_hash text NOT NULL,
  revision integer NOT NULL,
  content_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, proposal_id) REFERENCES crm_proposals(organization_id, id) ON DELETE CASCADE
);

-- ---------- integrations ----------
CREATE TABLE crm_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('simulated','salesforce','hubspot','dynamics')),
  status text NOT NULL CHECK (status IN ('connected','not_implemented')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, provider)
);

CREATE TABLE crm_sync_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  proposal_id uuid NOT NULL,
  provider text NOT NULL,
  idempotency_key text NOT NULL,
  status text NOT NULL CHECK (status IN ('queued','succeeded','failed','conflict')),
  attempts integer NOT NULL DEFAULT 0,
  provider_reference text,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  UNIQUE (organization_id, idempotency_key),
  FOREIGN KEY (organization_id, proposal_id) REFERENCES crm_proposals(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE crm_sync_conflicts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  proposal_id uuid NOT NULL,
  field text NOT NULL,
  expected_value text,
  actual_value text,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, proposal_id) REFERENCES crm_proposals(organization_id, id) ON DELETE CASCADE
);

-- ---------- governance, intelligence, audit ----------
CREATE TABLE agent_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  correlation_id uuid NOT NULL,
  task text NOT NULL,
  provider text NOT NULL,
  model text NOT NULL,
  prompt_version text NOT NULL,
  input_tokens integer,
  output_tokens integer,
  duration_ms integer NOT NULL,
  validation_outcome text NOT NULL,
  guardrail_violations jsonb NOT NULL DEFAULT '[]',
  retries integer NOT NULL DEFAULT 0,
  fallback_reason text,
  human_review_outcome text,
  transcript_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  kind text NOT NULL,
  quantity integer NOT NULL DEFAULT 1,
  duration_ms integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE risk_signals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  deal_id uuid NOT NULL,
  rule_id text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('high','medium','low')),
  explanation text NOT NULL,
  supporting_data jsonb NOT NULL DEFAULT '{}',
  recommended_action text NOT NULL,
  detected_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  FOREIGN KEY (organization_id, deal_id) REFERENCES deals(organization_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX risk_signals_open_idx ON risk_signals (organization_id, deal_id, rule_id) WHERE resolved_at IS NULL;

CREATE TABLE next_best_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  deal_id uuid NOT NULL,
  rule_id text NOT NULL,
  title text NOT NULL,
  rationale text NOT NULL,
  priority integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, deal_id) REFERENCES deals(organization_id, id) ON DELETE CASCADE,
  UNIQUE (organization_id, deal_id, rule_id)
);

CREATE TABLE audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  seq bigint NOT NULL,
  actor_id uuid,
  actor_name text NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('user','system','ai','demo_engine')),
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  metadata jsonb NOT NULL DEFAULT '{}',
  prev_hash text NOT NULL,
  hash text NOT NULL,
  created_at timestamptz NOT NULL,
  UNIQUE (organization_id, seq)
);

-- Audit rows cannot be changed. Deletion is only possible during an explicit tenant purge.
CREATE FUNCTION forbid_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_events is append-only';
END $$;
CREATE TRIGGER audit_events_immutable BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION forbid_audit_mutation();

-- ---------- reference data ----------
INSERT INTO roles (key, description) VALUES
  ('rep','Sales representative'), ('manager','Sales manager'), ('admin','Organization administrator');

INSERT INTO permissions (key, description) VALUES
  ('crm.read','Read CRM records'),
  ('transcript.process','Upload and analyze transcripts'),
  ('proposal.edit','Edit proposals'),
  ('proposal.approve','Approve or reject proposals'),
  ('data.delete','Delete workspace data'),
  ('org.manage','Manage organization');

INSERT INTO role_permissions (role_key, permission_key) VALUES
  ('rep','crm.read'), ('rep','transcript.process'),
  ('manager','crm.read'), ('manager','transcript.process'), ('manager','proposal.edit'), ('manager','proposal.approve'), ('manager','data.delete'),
  ('admin','crm.read'), ('admin','transcript.process'), ('admin','proposal.edit'), ('admin','proposal.approve'), ('admin','data.delete'), ('admin','org.manage');

INSERT INTO deal_stages (key, label, position, is_closed) VALUES
  ('discovery','Discovery',1,false),
  ('qualification','Qualification',2,false),
  ('proposal','Proposal',3,false),
  ('negotiation','Negotiation',4,false),
  ('closed_won','Closed Won',5,true),
  ('closed_lost','Closed Lost',6,true);

-- ---------- row-level security ----------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'salespilot_app') THEN
    CREATE ROLE salespilot_app NOLOGIN;
  END IF;
END $$;
GRANT salespilot_app TO CURRENT_USER;
GRANT USAGE ON SCHEMA public TO salespilot_app;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'accounts','contacts','deals','deal_history','activities','documents','meetings','meeting_participants',
    'transcripts','transcript_segments','evidence_sources','evidence_quotes','meeting_summaries','follow_up_emails',
    'crm_proposals','proposal_changes','approvals','approval_tokens','crm_connections','crm_sync_jobs',
    'crm_sync_conflicts','agent_runs','usage_events','risk_signals','next_best_actions','audit_events'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I TO salespilot_app USING (organization_id = nullif(current_setting(''app.org_id'', true), '''')::uuid) WITH CHECK (organization_id = nullif(current_setting(''app.org_id'', true), '''')::uuid)', t);
    -- The owning role performs migrations, session lookup and tenant purge.
    EXECUTE format('CREATE POLICY owner_access ON %I TO CURRENT_USER USING (true) WITH CHECK (true)', t);
    IF t IN ('audit_events','approvals','deal_history') THEN
      EXECUTE format('GRANT SELECT, INSERT ON %I TO salespilot_app', t);
    ELSE
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO salespilot_app', t);
    END IF;
  END LOOP;
END $$;

GRANT SELECT ON deal_stages, roles, permissions, role_permissions TO salespilot_app;
