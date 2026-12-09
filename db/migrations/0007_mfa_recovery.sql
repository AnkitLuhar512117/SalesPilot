-- Recovery for the approval phone code: one-time backup codes (stored as keyed hashes only), and a flag that an
-- admin reset someone's phone code, so they must set it up again before approving (a reset never lowers protection).
ALTER TABLE users ADD COLUMN totp_recovery text[] NOT NULL DEFAULT '{}';
ALTER TABLE users ADD COLUMN totp_must_enroll boolean NOT NULL DEFAULT false;
