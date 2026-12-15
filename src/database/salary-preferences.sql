BEGIN;

CREATE TABLE IF NOT EXISTS salary_preferences (
    "userId" uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    "financialYear" varchar(7) NOT NULL,
    inputs jsonb NOT NULL,
    "updatedAt" timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE salary_preferences ENABLE ROW LEVEL SECURITY;

COMMIT;
