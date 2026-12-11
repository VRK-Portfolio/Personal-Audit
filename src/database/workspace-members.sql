CREATE TABLE IF NOT EXISTS workspace_members (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    "workspaceId" uuid NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
    "userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    permissions jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT workspace_members_workspace_user_unique UNIQUE ("workspaceId", "userId")
);
CREATE INDEX IF NOT EXISTS workspace_members_user_idx ON workspace_members ("userId");
ALTER TABLE workspace_members ENABLE ROW LEVEL SECURITY;
