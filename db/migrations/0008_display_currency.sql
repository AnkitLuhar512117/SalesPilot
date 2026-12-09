-- Money in more than one currency. Amounts are always stored as said in the meeting; these settings only change how totals and
-- converted figures are shown. Rates are typed by a workspace admin: nothing is fetched from outside.
ALTER TABLE organizations ADD COLUMN base_currency text NOT NULL DEFAULT 'USD' CHECK (base_currency ~ '^[A-Z]{3}$');
-- { "USD": 84.2, "EUR": 91.1 }: what one unit of each currency is worth in base_currency.
ALTER TABLE organizations ADD COLUMN fx_rates jsonb NOT NULL DEFAULT '{}';
ALTER TABLE organizations ADD COLUMN fx_updated_at timestamptz;
ALTER TABLE organizations ADD COLUMN fx_updated_by text;
-- NULL: show money in the workspace currency.
ALTER TABLE users ADD COLUMN display_currency text CHECK (display_currency ~ '^[A-Z]{3}$');
-- A deal value carries its own currency, so changing the workspace currency never changes what an amount means.
-- Until now deal values were shown as US dollars unless the deal had a budget currency.
ALTER TABLE deals ADD COLUMN amount_currency text CHECK (amount_currency ~ '^[A-Z]{3}$');
UPDATE deals SET amount_currency = coalesce(budget_currency, 'USD') WHERE amount IS NOT NULL;
