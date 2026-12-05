-- CyberPulse MySQL schema (MySQL 8 / MariaDB 10.4+). All times are UTC.
CREATE TABLE IF NOT EXISTS cp_organizations (
  id CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(200) NOT NULL,
  entity_type ENUM('Essential','Important','Unknown') NOT NULL,
  ai_use ENUM('Yes','No','Unsure') NOT NULL,
  ot_iot_iomt_use ENUM('Yes','No','Unsure') NOT NULL,
  software_development ENUM('Yes','No','Unsure') NOT NULL,
  cloud_dependency ENUM('Low','Medium','High') NOT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cp_assessments (
  id CHAR(36) NOT NULL PRIMARY KEY,
  organization_id CHAR(36) NOT NULL,
  model_key VARCHAR(80) NOT NULL,
  model_version VARCHAR(20) NOT NULL,
  access_token_hash CHAR(64) NOT NULL,
  sensitive_payload LONGTEXT NULL,
  status ENUM('draft','completed') NOT NULL DEFAULT 'draft',
  started_at DATETIME NOT NULL,
  completed_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX ix_cp_assessments_org (organization_id),
  CONSTRAINT fk_cp_assessments_org FOREIGN KEY (organization_id) REFERENCES cp_organizations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cp_sessions (
  id CHAR(36) NOT NULL PRIMARY KEY,
  session_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  assessment_id CHAR(36) NULL UNIQUE,
  created_at DATETIME NOT NULL,
  INDEX ix_cp_sessions_expiry (expires_at),
  CONSTRAINT fk_cp_sessions_assessment FOREIGN KEY (assessment_id) REFERENCES cp_assessments(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cp_open_attempts (
  id CHAR(36) NOT NULL PRIMARY KEY,
  ip_hash CHAR(64) NOT NULL,
  attempted_at DATETIME NOT NULL,
  INDEX ix_cp_open_attempts_ip_time (ip_hash, attempted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cp_meta (
  meta_key VARCHAR(80) NOT NULL PRIMARY KEY,
  meta_value TEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cp_rate_events (
  id CHAR(36) NOT NULL PRIMARY KEY,
  rate_key CHAR(64) NOT NULL,
  action VARCHAR(40) NOT NULL,
  attempted_at DATETIME NOT NULL,
  INDEX ix_cp_rate_events_key_action_time (rate_key, action, attempted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cp_assessment_answers (
  assessment_id CHAR(36) NOT NULL,
  question_code CHAR(3) NOT NULL,
  option_code CHAR(1) NOT NULL,
  answered_at DATETIME NOT NULL,
  PRIMARY KEY (assessment_id, question_code),
  CONSTRAINT fk_cp_answers_assessment FOREIGN KEY (assessment_id) REFERENCES cp_assessments(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cp_assessment_control_results (
  assessment_id CHAR(36) NOT NULL,
  control_code VARCHAR(12) NOT NULL,
  applicable TINYINT(1) NOT NULL,
  applicability_uncertain TINYINT(1) NOT NULL DEFAULT 0,
  estimate DECIMAL(6,2) NULL,
  PRIMARY KEY (assessment_id, control_code),
  CONSTRAINT fk_cp_control_results_assessment FOREIGN KEY (assessment_id) REFERENCES cp_assessments(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cp_assessment_domain_results (
  assessment_id CHAR(36) NOT NULL,
  domain_code VARCHAR(4) NOT NULL,
  score DECIMAL(6,2) NULL,
  applicable TINYINT(1) NOT NULL,
  is_strength TINYINT(1) NOT NULL DEFAULT 0,
  is_gap TINYINT(1) NOT NULL DEFAULT 0,
  needs_recommendation TINYINT(1) NOT NULL DEFAULT 0,
  is_critical_gap TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (assessment_id, domain_code),
  CONSTRAINT fk_cp_domain_results_assessment FOREIGN KEY (assessment_id) REFERENCES cp_assessments(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cp_assessment_results (
  assessment_id CHAR(36) NOT NULL PRIMARY KEY,
  model_version VARCHAR(20) NOT NULL,
  score DECIMAL(6,2) NOT NULL,
  range_low DECIMAL(6,2) NOT NULL,
  range_high DECIMAL(6,2) NOT NULL,
  raw_p10 DECIMAL(6,2) NULL,
  raw_p90 DECIMAL(6,2) NULL,
  iterations INT NOT NULL,
  seed BIGINT NOT NULL,
  confidence ENUM('High','Medium','Low') NOT NULL,
  high_share DECIMAL(7,5) NOT NULL,
  unresolved_share DECIMAL(7,5) NOT NULL,
  readiness_label VARCHAR(80) NOT NULL,
  critical_gap TINYINT(1) NOT NULL DEFAULT 0,
  critical_gap_summary TEXT NULL,
  strengths LONGTEXT NOT NULL,
  gaps LONGTEXT NOT NULL,
  recommendations LONGTEXT NOT NULL,
  calculated_at DATETIME NOT NULL,
  CONSTRAINT fk_cp_results_assessment FOREIGN KEY (assessment_id) REFERENCES cp_assessments(id) ON DELETE CASCADE,
  CONSTRAINT chk_cp_result_range CHECK (0 <= range_low AND range_low <= score AND score <= range_high AND range_high <= 100)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
