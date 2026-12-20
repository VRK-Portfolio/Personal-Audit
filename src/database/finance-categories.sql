BEGIN;

CREATE TABLE IF NOT EXISTS finance_categories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    "workspaceId" uuid NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    name varchar(100) NOT NULL,
    kind varchar(10) NOT NULL,
    CONSTRAINT finance_category_kind_check CHECK (kind IN ('income', 'expense', 'savings')),
    CONSTRAINT finance_category_name_check CHECK (char_length(name) BETWEEN 1 AND 100 AND name = btrim(name))
);
CREATE INDEX IF NOT EXISTS finance_categories_workspace_idx ON finance_categories ("workspaceId");
CREATE UNIQUE INDEX IF NOT EXISTS finance_categories_name_kind_idx
    ON finance_categories ("workspaceId", kind, lower(name));
ALTER TABLE finance_categories ENABLE ROW LEVEL SECURITY;

ALTER TABLE finance_entries ADD COLUMN IF NOT EXISTS "categoryId" uuid
    REFERENCES finance_categories(id) ON DELETE SET NULL;
ALTER TABLE recurring_templates ADD COLUMN IF NOT EXISTS "categoryId" uuid
    REFERENCES finance_categories(id) ON DELETE SET NULL;
-- Snapshot identity survives deletion of the live category.
ALTER TABLE recurring_allotments ADD COLUMN IF NOT EXISTS "categoryId" uuid;
ALTER TABLE recurring_allotments ADD COLUMN IF NOT EXISTS "categoryName" varchar(100);

COMMIT;
