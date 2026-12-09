-- Phone authenticator (TOTP, RFC 6238) for approvals. Secrets are stored sealed with the app key, never in plain text.
ALTER TABLE users ADD COLUMN totp_secret text;
ALTER TABLE users ADD COLUMN totp_pending text;
ALTER TABLE users ADD COLUMN totp_enabled_at timestamptz;
-- The last 30-second step accepted, so one code cannot be used twice.
ALTER TABLE users ADD COLUMN totp_last_step bigint;

-- A workspace can require every approver to use an authenticator.
ALTER TABLE organizations ADD COLUMN require_approval_mfa boolean NOT NULL DEFAULT false;

-- How a confirmation was issued: a code shown on screen, or the approver's authenticator.
ALTER TABLE approval_tokens ADD COLUMN method text NOT NULL DEFAULT 'screen' CHECK (method IN ('screen','authenticator'));
