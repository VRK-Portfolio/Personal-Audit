BEGIN;

CREATE TABLE IF NOT EXISTS travel_trips (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    "workspaceId" uuid NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    name varchar(100) NOT NULL CHECK (name = btrim(name) AND char_length(name) > 0),
    destination varchar(200) NOT NULL CHECK (destination = btrim(destination) AND char_length(destination) > 0),
    "startDate" date,
    "endDate" date,
    budget numeric(16, 2),
    CONSTRAINT travel_trip_dates_check CHECK ("startDate" IS NULL OR "endDate" IS NULL OR "startDate" <= "endDate"),
    CONSTRAINT travel_trip_budget_check CHECK (budget IS NULL OR budget >= 0),
    UNIQUE ("workspaceId", id)
);
CREATE INDEX IF NOT EXISTS travel_trips_workspace_idx ON travel_trips ("workspaceId");

ALTER TABLE finance_entries ADD COLUMN IF NOT EXISTS "tripId" uuid;
ALTER TABLE finance_entries ADD COLUMN IF NOT EXISTS "travelSplit" jsonb;
CREATE INDEX IF NOT EXISTS finance_entries_trip_idx ON finance_entries ("workspaceId", "tripId");

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'finance_entries'::regclass AND conname = 'finance_entry_trip_workspace_fk') THEN
        ALTER TABLE finance_entries ADD CONSTRAINT finance_entry_trip_workspace_fk
            FOREIGN KEY ("workspaceId", "tripId") REFERENCES travel_trips ("workspaceId", id) ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'finance_entries'::regclass AND conname = 'finance_entry_travel_check') THEN
        ALTER TABLE finance_entries ADD CONSTRAINT finance_entry_travel_check CHECK (
            ("tripId" IS NULL AND "travelSplit" IS NULL) OR
            ("tripId" IS NOT NULL AND kind = 'expense' AND "recurringTemplateId" IS NULL AND "recurringCycleStart" IS NULL)
        );
    END IF;
END $$;

-- Also retain finance records when trips are deleted directly through SQL.
CREATE OR REPLACE FUNCTION detach_travel_trip_expenses() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
    UPDATE finance_entries SET "tripId" = NULL, "travelSplit" = NULL
        WHERE "workspaceId" = OLD."workspaceId" AND "tripId" = OLD.id;
    RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS detach_travel_trip_expenses ON travel_trips;
CREATE TRIGGER detach_travel_trip_expenses BEFORE DELETE ON travel_trips
    FOR EACH ROW EXECUTE FUNCTION detach_travel_trip_expenses();

ALTER TABLE travel_trips ENABLE ROW LEVEL SECURITY;

COMMIT;
