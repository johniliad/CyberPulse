-- CyberPulse v1.2 migration for existing MySQL installations.
-- Adds generic rate-limit accounting and encrypted sensitive-payload storage.
-- Run once only. If sensitive_payload already exists, omit the ALTER TABLE statement.
ALTER TABLE cp_assessments
  ADD COLUMN sensitive_payload LONGTEXT NULL AFTER access_token_hash;

CREATE TABLE IF NOT EXISTS cp_rate_events (
  id CHAR(36) NOT NULL PRIMARY KEY,
  rate_key CHAR(64) NOT NULL,
  action VARCHAR(40) NOT NULL,
  attempted_at DATETIME NOT NULL,
  INDEX ix_cp_rate_events_key_action_time (rate_key, action, attempted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cp_meta (
  meta_key VARCHAR(80) NOT NULL PRIMARY KEY,
  meta_value TEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

