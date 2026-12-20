BEGIN;

-- Empty arrays preserve legacy snapshots and never infer or prorate past actuals.
ALTER TABLE recurring_templates ADD COLUMN IF NOT EXISTS "categoryAllocations" jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE recurring_allotments ADD COLUMN IF NOT EXISTS "categoryAllocations" jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE recurring_allotments ADD COLUMN IF NOT EXISTS "appliedCategoryPayments" jsonb;

-- Only unsplit defaults are capped by the parent allotment. Split partial status
-- is validated per member by the service, and can include member overpayments.
ALTER TABLE recurring_templates DROP CONSTRAINT IF EXISTS recurring_template_payment_defaults_check;
ALTER TABLE recurring_templates ADD CONSTRAINT recurring_template_payment_defaults_check CHECK (
    ("defaultPaymentStatus" = 'partial' AND "defaultPartialAmount" > 0
        AND (jsonb_array_length("categoryAllocations") > 0 OR "defaultPartialAmount" < amount))
    OR ("defaultPaymentStatus" IN ('unpaid', 'paid') AND "defaultPartialAmount" = 0)
);

COMMIT;
