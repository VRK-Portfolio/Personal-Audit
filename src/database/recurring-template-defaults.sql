BEGIN;

ALTER TABLE recurring_templates
    ADD COLUMN IF NOT EXISTS "defaultPaymentStatus" varchar(10) NOT NULL DEFAULT 'unpaid',
    ADD COLUMN IF NOT EXISTS "defaultPartialAmount" numeric(16, 2) NOT NULL DEFAULT 0;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'recurring_templates'::regclass
          AND conname = 'recurring_template_payment_defaults_check'
    ) THEN
        ALTER TABLE recurring_templates
            ADD CONSTRAINT recurring_template_payment_defaults_check CHECK (
                ("defaultPaymentStatus" = 'partial' AND "defaultPartialAmount" > 0 AND "defaultPartialAmount" < amount)
                OR ("defaultPaymentStatus" IN ('unpaid', 'paid') AND "defaultPartialAmount" = 0)
            );
    END IF;
END $$;

COMMIT;
