ALTER TABLE agent_daily_usage ADD COLUMN IF NOT EXISTS reserved_usd NUMERIC NOT NULL DEFAULT 0
  CHECK (reserved_usd >= 0);

CREATE INDEX IF NOT EXISTS agent_proposals_event_id_idx ON agent_proposals (event_id);
