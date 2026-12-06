-- P4 Tasks dua arah: task bebas (AI <-> manusia) + saklar per company.
-- Semua saklar mati bawaan; tanpa backfill. Tasks chat lama (conversation_routing) tidak berubah.
ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS ai_task_create BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_task_run BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_task_daily_limit SMALLINT;

CREATE TABLE IF NOT EXISTS tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  assignee_kind TEXT NOT NULL CHECK (assignee_kind IN ('user', 'department', 'ai')),
  assignee_id UUID,
  chat_id TEXT,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  due_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'cancelled')),
  created_by_kind TEXT NOT NULL CHECK (created_by_kind IN ('user', 'ai')),
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  result TEXT,
  completed_by_kind TEXT CHECK (completed_by_kind IN ('user', 'ai')),
  completed_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  completed_at TIMESTAMPTZ,
  -- Hanya untuk task AI: queued -> running -> sent | needs_human | failed.
  exec_status TEXT CHECK (exec_status IN ('queued', 'running', 'sent', 'needs_human', 'failed')),
  exec_attempts SMALLINT NOT NULL DEFAULT 0,
  exec_started_at TIMESTAMPTZ,
  overdue_notified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tasks_assignee_shape CHECK (
    (assignee_kind = 'ai' AND assignee_id IS NULL) OR (assignee_kind <> 'ai' AND assignee_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS tasks_company_status_idx ON tasks (company_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS tasks_assignee_idx ON tasks (company_id, assignee_kind, assignee_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS tasks_ai_due_idx ON tasks (due_at) WHERE assignee_kind = 'ai' AND status = 'open';
