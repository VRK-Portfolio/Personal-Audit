BEGIN;

ALTER TABLE finance_categories
    ADD COLUMN IF NOT EXISTS "isTravel" boolean NOT NULL DEFAULT false;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'finance_categories'::regclass
          AND conname = 'finance_category_travel_check'
    ) THEN
        ALTER TABLE finance_categories
            ADD CONSTRAINT finance_category_travel_check
            CHECK (NOT "isTravel" OR kind = 'expense');
    END IF;
END $$;

COMMIT;
