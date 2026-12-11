BEGIN;

CREATE TABLE IF NOT EXISTS users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    "fullName" varchar(100) NOT NULL,
    email varchar(100) NOT NULL UNIQUE,
    "phoneNumber" varchar(10) UNIQUE,
    password_hash varchar(100) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE t.typname = 'budget_rule_enum' AND n.nspname = current_schema()
    ) THEN
        CREATE TYPE budget_rule_enum AS ENUM (
            '50-30-20', '70-20-10', '60-20-20',
            '50-20-20-10', '30-20-40-10', 'custom'
        );
    END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS workspace (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name varchar(100) NOT NULL,
    "ownerId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    currency varchar(3) NOT NULL DEFAULT 'INR',
    "budgetRule" budget_rule_enum NOT NULL DEFAULT '50-30-20',
    custom_budget_percentages jsonb,
    cycle_start_date smallint NOT NULL DEFAULT 1,
    income_per_month numeric(10, 2),
    essential_expense_target_per_month numeric(10, 2),
    savings_contribution_per_month numeric(10, 2),
    having_liabilities boolean NOT NULL DEFAULT false,
    total_liabilities numeric(10, 2),
    debt_partial_payment numeric(10, 2),
    life_style_expense_target_per_month numeric(10, 2),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workspace_owner_idx ON workspace ("ownerId");

CREATE TABLE IF NOT EXISTS revoked_tokens (
    token_hash varchar(64) PRIMARY KEY,
    expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS revoked_tokens_expires_idx ON revoked_tokens (expires_at);

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace ENABLE ROW LEVEL SECURITY;
ALTER TABLE revoked_tokens ENABLE ROW LEVEL SECURITY;

COMMIT;
