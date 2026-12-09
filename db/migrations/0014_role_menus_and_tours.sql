-- Leadership oversees: it sees the pipeline, approves and reads every meeting, but planning meetings and adding
-- transcripts belong to sales people and sales managers.
DELETE FROM role_permissions WHERE role_key = 'leadership' AND permission_key = 'transcript.process';

-- The tour differs by role, so it is remembered per role: someone promoted from sales person to sales manager sees
-- the sales manager's tour once. People who already finished the tour are counted as having seen it for the roles
-- they hold now.
ALTER TABLE users ADD COLUMN tour_seen_roles text[] NOT NULL DEFAULT '{}';
UPDATE users u SET tour_seen_roles = ARRAY(SELECT DISTINCT m.role_key FROM organization_members m WHERE m.user_id = u.id)
 WHERE u.tour_seen_at IS NOT NULL;

-- A role change is a request until someone senior enough confirms it: a sales person's by a sales manager or
-- leadership, a sales manager's by leadership, leadership's by an admin, an admin's by the workspace owner. Nothing
-- changes before that, and every request keeps its outcome and who decided.
CREATE TABLE role_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name text NOT NULL,
  from_role text NOT NULL REFERENCES roles(key),
  to_role text NOT NULL REFERENCES roles(key),
  hand_over_to uuid REFERENCES users(id) ON DELETE SET NULL,
  reason text,
  requested_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requested_by_name text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled','expired','outdated')),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_by_name text,
  decision_note text,
  self_approved boolean NOT NULL DEFAULT false,
  decided_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX role_change_requests_org_idx ON role_change_requests (organization_id, created_at DESC);
-- One open request per person at a time.
CREATE UNIQUE INDEX role_change_requests_open_idx ON role_change_requests (organization_id, user_id) WHERE status = 'pending';
