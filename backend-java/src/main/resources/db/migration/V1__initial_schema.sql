-- =============================================================================
-- EduSec PostgreSQL Baseline Schema (Flyway V1)
-- Canonical schema for PostgreSQL / Neon production deployment
-- =============================================================================

-- 1. Security Events Table
CREATE TABLE IF NOT EXISTS security_events (
    id VARCHAR(64) PRIMARY KEY,
    event_type VARCHAR(100) NOT NULL,
    timestamp VARCHAR(35) NOT NULL,
    source_ip VARCHAR(45),
    username VARCHAR(150),
    outcome VARCHAR(20) NOT NULL,
    asset_id VARCHAR(100),
    details TEXT NOT NULL,
    created_at VARCHAR(35) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_events_timestamp ON security_events(timestamp);
CREATE INDEX IF NOT EXISTS idx_events_event_type ON security_events(event_type);
CREATE INDEX IF NOT EXISTS idx_events_source_ip ON security_events(source_ip);

-- 2. Security Alerts Table
CREATE TABLE IF NOT EXISTS alerts (
    id VARCHAR(64) PRIMARY KEY,
    rule_id VARCHAR(64) NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    severity VARCHAR(20) NOT NULL,
    related_event_ids TEXT NOT NULL,
    evidence TEXT NOT NULL DEFAULT '{}',
    fingerprint VARCHAR(128),
    status VARCHAR(20) NOT NULL DEFAULT 'open',
    created_at VARCHAR(35) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_alerts_created_at ON alerts(created_at);
CREATE INDEX IF NOT EXISTS idx_alerts_severity ON alerts(severity);
CREATE INDEX IF NOT EXISTS idx_alerts_status ON alerts(status);
CREATE INDEX IF NOT EXISTS idx_alerts_rule_id ON alerts(rule_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_alerts_fingerprint ON alerts(fingerprint);

-- 3. Security Incidents Table
CREATE TABLE IF NOT EXISTS incidents (
    id VARCHAR(64) PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    severity VARCHAR(20) NOT NULL CHECK(severity IN ('low', 'medium', 'high', 'critical')),
    status VARCHAR(20) NOT NULL CHECK(status IN ('open', 'investigating', 'contained', 'resolved', 'closed')),
    assignee VARCHAR(150),
    created_at VARCHAR(35) NOT NULL,
    updated_at VARCHAR(35) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status);
CREATE INDEX IF NOT EXISTS idx_incidents_severity ON incidents(severity);
CREATE INDEX IF NOT EXISTS idx_incidents_created_at ON incidents(created_at);

-- 4. Incident to Alert Association Table (Cascade Delete)
CREATE TABLE IF NOT EXISTS incident_alerts (
    incident_id VARCHAR(64) NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
    alert_id VARCHAR(64) NOT NULL REFERENCES alerts(id) ON DELETE CASCADE,
    linked_at VARCHAR(35) NOT NULL,
    PRIMARY KEY (incident_id, alert_id)
);

CREATE INDEX IF NOT EXISTS idx_incident_alerts_incident_id ON incident_alerts(incident_id);
CREATE INDEX IF NOT EXISTS idx_incident_alerts_alert_id ON incident_alerts(alert_id);

-- 5. Incident Investigation Notes Table (Cascade Delete)
CREATE TABLE IF NOT EXISTS incident_notes (
    id VARCHAR(64) PRIMARY KEY,
    incident_id VARCHAR(64) NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
    author VARCHAR(150) NOT NULL,
    content TEXT NOT NULL,
    created_at VARCHAR(35) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_incident_notes_incident_id ON incident_notes(incident_id);

-- 6. Incident Audit Timeline Table (Cascade Delete)
CREATE TABLE IF NOT EXISTS incident_timeline (
    id VARCHAR(64) PRIMARY KEY,
    incident_id VARCHAR(64) NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
    timestamp VARCHAR(35) NOT NULL,
    action VARCHAR(100) NOT NULL,
    actor VARCHAR(150) NOT NULL,
    details TEXT
);

CREATE INDEX IF NOT EXISTS idx_incident_timeline_incident_id ON incident_timeline(incident_id);
