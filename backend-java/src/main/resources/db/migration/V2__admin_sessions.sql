-- =============================================================================
-- EduSec PostgreSQL Session Schema Migration (Flyway V2)
-- Additive table for single-administrator server-side sessions.
-- Preserves all V1 SIEM tables and existing records untouched.
-- =============================================================================

CREATE TABLE IF NOT EXISTS admin_sessions (
    id VARCHAR(64) PRIMARY KEY,
    username VARCHAR(150) NOT NULL,
    token_hash VARCHAR(128) NOT NULL,
    csrf_token_hash VARCHAR(128) NOT NULL,
    created_at VARCHAR(35) NOT NULL,
    last_seen_at VARCHAR(35) NOT NULL,
    expires_at VARCHAR(35) NOT NULL,
    revoked_at VARCHAR(35)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_sessions_token_hash ON admin_sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires_at ON admin_sessions(expires_at);
