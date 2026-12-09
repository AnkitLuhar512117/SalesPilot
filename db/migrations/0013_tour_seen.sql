-- When the person first finished or skipped the welcome tour. Kept on the account, so it shows once per person,
-- whichever browser they use.
ALTER TABLE users ADD COLUMN tour_seen_at timestamptz;
