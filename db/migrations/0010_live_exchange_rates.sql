-- Live exchange rates. One shared row of "units per 1 US dollar", fetched at most a few times a day from a free,
-- keyless public source; every workspace derives its own rates from it. Exchange rates are public data, not tenant data.
CREATE TABLE fx_live (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  per_usd jsonb NOT NULL,
  source text NOT NULL,
  source_url text NOT NULL,
  published_at timestamptz NOT NULL,
  fetched_at timestamptz NOT NULL
);
-- 'live': use the fetched rates (the workspace's own rates are the fallback when none could be fetched).
-- 'manual': use only the rates an admin typed. Workspaces that already typed rates keep using them.
ALTER TABLE organizations ADD COLUMN fx_mode text NOT NULL DEFAULT 'live' CHECK (fx_mode IN ('live','manual'));
UPDATE organizations SET fx_mode = 'manual' WHERE fx_rates <> '{}'::jsonb;
