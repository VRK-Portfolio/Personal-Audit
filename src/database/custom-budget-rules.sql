ALTER TYPE budget_rule_enum ADD VALUE IF NOT EXISTS 'custom';
ALTER TABLE workspace ADD COLUMN IF NOT EXISTS custom_budget_percentages jsonb;
