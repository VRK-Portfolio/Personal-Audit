BEGIN;

ALTER TYPE budget_rule_enum ADD VALUE IF NOT EXISTS '70-20-10';
ALTER TYPE budget_rule_enum ADD VALUE IF NOT EXISTS '30-20-40-10';
ALTER TABLE workspace ADD COLUMN IF NOT EXISTS debt_partial_payment numeric(10, 2);

CREATE TABLE finance_entries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    "workspaceId" uuid NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    name text NOT NULL,
    kind varchar(10) NOT NULL,
    amount numeric(16, 2) NOT NULL,
    "budgetGroup" varchar(10) NOT NULL,
    notes text NOT NULL DEFAULT '',
    date date NOT NULL,
    "recurringTemplateId" uuid,
    "recurringCycleStart" date
);
CREATE INDEX finance_entries_workspace_idx ON finance_entries ("workspaceId");

CREATE TABLE recurring_templates (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    "workspaceId" uuid NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    name text NOT NULL,
    kind varchar(10) NOT NULL,
    amount numeric(16, 2) NOT NULL,
    "budgetGroup" varchar(10) NOT NULL,
    notes text NOT NULL DEFAULT '',
    "isActive" boolean NOT NULL DEFAULT true
);
CREATE INDEX recurring_templates_workspace_idx ON recurring_templates ("workspaceId");

CREATE TABLE recurring_applications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    "workspaceId" uuid NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    "templateId" uuid NOT NULL,
    "cycleStart" date NOT NULL,
    UNIQUE ("workspaceId", "templateId", "cycleStart")
);
CREATE INDEX recurring_applications_workspace_idx ON recurring_applications ("workspaceId");

ALTER TABLE finance_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE recurring_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE recurring_applications ENABLE ROW LEVEL SECURITY;

COMMIT;
