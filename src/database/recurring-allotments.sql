BEGIN;

CREATE TABLE IF NOT EXISTS recurring_allotments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    "workspaceId" uuid NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    "templateId" uuid NOT NULL,
    "cycleStart" date NOT NULL,
    name text NOT NULL,
    kind varchar(10) NOT NULL CHECK (kind IN ('income', 'expense', 'savings')),
    amount numeric(16, 2) NOT NULL CHECK (amount > 0),
    "budgetGroup" varchar(10) NOT NULL CHECK ("budgetGroup" IN ('needs', 'wants', 'savings', 'debt')),
    notes text NOT NULL DEFAULT '',
    "actualAmount" numeric(16, 2) NOT NULL DEFAULT 0,
    "appliedAmount" numeric(16, 2),
    UNIQUE ("workspaceId", "templateId", "cycleStart")
);
ALTER TABLE recurring_allotments
    DROP CONSTRAINT IF EXISTS recurring_allotments_check,
    DROP CONSTRAINT IF EXISTS recurring_allotments_check1,
    DROP CONSTRAINT IF EXISTS "recurring_allotments_actualAmount_check",
    DROP CONSTRAINT IF EXISTS "recurring_allotments_appliedAmount_check",
    ADD CONSTRAINT "recurring_allotments_actualAmount_check" CHECK ("actualAmount" >= 0),
    ADD CONSTRAINT "recurring_allotments_appliedAmount_check" CHECK ("appliedAmount" >= 0);
CREATE INDEX IF NOT EXISTS recurring_allotments_workspace_idx ON recurring_allotments ("workspaceId");
ALTER TABLE recurring_allotments ENABLE ROW LEVEL SECURITY;

COMMIT;
