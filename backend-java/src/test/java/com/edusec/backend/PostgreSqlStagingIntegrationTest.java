package com.edusec.backend;

import com.edusec.backend.model.*;
import com.edusec.backend.storage.AlertRepository;
import com.edusec.backend.storage.IncidentRepository;
import com.edusec.backend.storage.SecurityEventRepository;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.TestPropertySource;

import java.time.Instant;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Stage 3 Live PostgreSQL Staging & Integration Test Suite.
 *
 * Executes exclusively against the isolated, disposable Neon PostgreSQL staging database
 * when EDUSEC_POSTGRES_STAGING_TEST=true is set in the environment.
 * Uses only synthetic records prefixed with "staging-test-" and cleans them up after testing.
 */
@SpringBootTest
@TestPropertySource(properties = {
    "spring.datasource.url=${EDUSEC_DB_URL}",
    "spring.datasource.username=${EDUSEC_DB_USERNAME}",
    "spring.datasource.password=${EDUSEC_DB_PASSWORD}",
    "spring.datasource.hikari.maximum-pool-size=3",
    "spring.flyway.enabled=true"
})
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
@EnabledIfEnvironmentVariable(named = "EDUSEC_POSTGRES_STAGING_TEST", matches = "true")
class PostgreSqlStagingIntegrationTest {

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private SecurityEventRepository securityEventRepository;

    @Autowired
    private AlertRepository alertRepository;

    @Autowired
    private IncidentRepository incidentRepository;

    private static final String PREFIX = "staging-test-";
    private static final String EVENT_ID = PREFIX + "evt-1";
    private static final String ALERT_ID = PREFIX + "alt-1";
    private static final String INCIDENT_ID = PREFIX + "inc-1";
    private static final String NOTE_ID = PREFIX + "not-1";
    private static final String TIMELINE_ID = PREFIX + "tim-1";

    @BeforeEach
    void cleanSyntheticRecordsBefore() {
        cleanupSyntheticRecords();
    }

    @AfterEach
    void cleanSyntheticRecordsAfter() {
        cleanupSyntheticRecords();
    }

    private void cleanupSyntheticRecords() {
        try {
            jdbcTemplate.update("DELETE FROM incident_timeline WHERE incident_id LIKE ?", PREFIX + "%");
            jdbcTemplate.update("DELETE FROM incident_notes WHERE incident_id LIKE ?", PREFIX + "%");
            jdbcTemplate.update("DELETE FROM incident_alerts WHERE incident_id LIKE ? OR alert_id LIKE ?", PREFIX + "%", PREFIX + "%");
            jdbcTemplate.update("DELETE FROM incidents WHERE id LIKE ?", PREFIX + "%");
            jdbcTemplate.update("DELETE FROM alerts WHERE id LIKE ?", PREFIX + "%");
            jdbcTemplate.update("DELETE FROM security_events WHERE id LIKE ?", PREFIX + "%");
        } catch (Exception e) {
            // Ignore if tables not yet populated
        }
    }

    @Test
    @Order(1)
    void verifyFlywayMigrationHistory() {
        Integer historyCount = jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM flyway_schema_history WHERE version = '1' AND success = true",
            Integer.class
        );
        assertNotNull(historyCount, "Flyway schema history must exist");
        assertEquals(1, historyCount, "Flyway Version 1 migration must be recorded as successful");

        String scriptName = jdbcTemplate.queryForObject(
            "SELECT script FROM flyway_schema_history WHERE version = '1'",
            String.class
        );
        assertEquals("V1__initial_schema.sql", scriptName, "Recorded migration script must match V1__initial_schema.sql");

        Integer v2Count = jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM flyway_schema_history WHERE version = '2' AND success = true",
            Integer.class
        );
        assertEquals(1, v2Count, "Flyway Version 2 migration must be recorded as successful");

        String v2Script = jdbcTemplate.queryForObject(
            "SELECT script FROM flyway_schema_history WHERE version = '2'",
            String.class
        );
        assertEquals("V2__admin_sessions.sql", v2Script, "Recorded V2 migration script must match V2__admin_sessions.sql");
    }

    @Test
    @Order(2)
    void verifyAllSixTablesAndFifteenIndexesExist() {
        // 1. Verify 7 tables (6 V1 tables + V2 admin_sessions)
        List<String> expectedTables = List.of(
            "security_events", "alerts", "incidents",
            "incident_alerts", "incident_notes", "incident_timeline",
            "admin_sessions"
        );
        List<String> actualTables = jdbcTemplate.query(
            "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'",
            (rs, i) -> rs.getString("table_name").toLowerCase(Locale.ROOT)
        );
        for (String expectedTable : expectedTables) {
            assertTrue(actualTables.contains(expectedTable), "PostgreSQL database must contain table: " + expectedTable);
        }

        // 2. Verify 17 indexes (15 V1 indexes + 2 V2 admin_sessions indexes)
        List<String> expectedIndexes = List.of(
            "idx_events_timestamp", "idx_events_event_type", "idx_events_source_ip",
            "idx_alerts_created_at", "idx_alerts_severity", "idx_alerts_status", "idx_alerts_rule_id", "idx_alerts_fingerprint",
            "idx_incidents_status", "idx_incidents_severity", "idx_incidents_created_at",
            "idx_incident_alerts_incident_id", "idx_incident_alerts_alert_id",
            "idx_incident_notes_incident_id",
            "idx_incident_timeline_incident_id",
            "idx_admin_sessions_token_hash", "idx_admin_sessions_expires_at"
        );
        List<String> actualIndexes = jdbcTemplate.query(
            "SELECT indexname FROM pg_indexes WHERE schemaname = 'public'",
            (rs, i) -> rs.getString("indexname").toLowerCase(Locale.ROOT)
        );
        for (String expectedIndex : expectedIndexes) {
            assertTrue(actualIndexes.contains(expectedIndex), "PostgreSQL database must contain index: " + expectedIndex);
        }
    }

    @Test
    @Order(3)
    void verifyDatabaseReadiness() {
        assertTrue(securityEventRepository.isDatabaseReady(), "SecurityEventRepository readiness check must return true for PostgreSQL");
    }

    @Test
    @Order(4)
    void verifySecurityEventOperations() {
        Instant now = Instant.parse("2026-11-09T12:00:00Z");
        SecurityEvent event = new SecurityEvent(
            EVENT_ID,
            "auth.login.failed",
            now,
            "198.51.100.25",
            "admin_test",
            EventOutcome.FAILURE,
            "server-staging-01",
            Map.of("reason", "bad_credentials", "attempt", 1),
            now
        );

        securityEventRepository.insert(event);

        Optional<SecurityEvent> fetched = securityEventRepository.findById(EVENT_ID);
        assertTrue(fetched.isPresent(), "Event must be retrieved by ID");
        assertEquals("auth.login.failed", fetched.get().eventType());
        assertEquals("198.51.100.25", fetched.get().sourceIp());
        assertEquals(EventOutcome.FAILURE, fetched.get().outcome());
        assertEquals("bad_credentials", fetched.get().metadata().get("reason"));
    }

    @Test
    @Order(5)
    void verifyAlertOperations() {
        Instant now = Instant.parse("2026-11-09T12:05:00Z");
        Alert alert = new Alert(
            ALERT_ID,
            "NG-AUTH-001",
            "Staging Brute Force Alert",
            "5 failed attempts detected",
            AlertSeverity.HIGH,
            List.of(EVENT_ID),
            Map.of("attacker_ip", "198.51.100.25"),
            "staging-fingerprint-001",
            AlertStatus.OPEN,
            now
        );

        alertRepository.insert(alert);

        Optional<Alert> fetched = alertRepository.findById(ALERT_ID);
        assertTrue(fetched.isPresent(), "Alert must be retrieved by ID");
        assertEquals("NG-AUTH-001", fetched.get().ruleId());
        assertEquals(AlertSeverity.HIGH, fetched.get().severity());
        assertEquals("staging-fingerprint-001", fetched.get().fingerprint());
    }

    @Test
    @Order(6)
    void verifyIncidentCreationUpdateAndAlertLinking() {
        Instant now = Instant.parse("2026-11-09T12:10:00Z");

        // 1. Prerequisites: insert an alert first
        Alert alert = new Alert(
            ALERT_ID,
            "NG-AUTH-001",
            "Alert for Incident",
            "Testing incident linking",
            AlertSeverity.CRITICAL,
            List.of(),
            Map.of(),
            "staging-fingerprint-002",
            AlertStatus.OPEN,
            now
        );
        alertRepository.insert(alert);

        // 2. Insert Incident
        Incident incident = new Incident(
            INCIDENT_ID,
            "Staging Critical Incident",
            "Brute force compromise investigation",
            IncidentSeverity.CRITICAL,
            IncidentStatus.OPEN,
            List.of(ALERT_ID),
            List.of(),
            List.of(),
            "soc_analyst",
            now,
            now
        );
        incidentRepository.insertIncident(incident);

        // 3. Update Incident Status
        incidentRepository.updateStatus(INCIDENT_ID, IncidentStatus.INVESTIGATING, now.plusSeconds(60));

        Optional<Incident> fetched = incidentRepository.findById(INCIDENT_ID);
        assertTrue(fetched.isPresent(), "Incident must be retrieved by ID");
        assertEquals(IncidentStatus.INVESTIGATING, fetched.get().status());
        assertEquals(IncidentSeverity.CRITICAL, fetched.get().severity());

        // 4. Test Idempotent Alert Linking via ON CONFLICT DO NOTHING
        incidentRepository.insertAlertLink(INCIDENT_ID, ALERT_ID, now);
        // Second call with same keys must NOT throw unique key violation
        assertDoesNotThrow(() -> incidentRepository.insertAlertLink(INCIDENT_ID, ALERT_ID, now.plusSeconds(5)));

        List<String> linkedAlertIds = incidentRepository.findAlertIdsByIncidentId(INCIDENT_ID);
        assertEquals(1, linkedAlertIds.size(), "Should have exactly 1 link despite duplicate insertion");
        assertEquals(ALERT_ID, linkedAlertIds.get(0));
    }

    @Test
    @Order(7)
    void verifyIncidentNotesAndTimelineAudit() {
        Instant now = Instant.parse("2026-11-09T12:15:00Z");

        // Create base incident
        Incident incident = new Incident(
            INCIDENT_ID,
            "Notes Test Incident",
            "Testing forensic notes",
            IncidentSeverity.MEDIUM,
            IncidentStatus.OPEN,
            List.of(),
            List.of(),
            List.of(),
            "analyst_1",
            now,
            now
        );
        incidentRepository.insertIncident(incident);

        // Insert Note
        IncidentNote note = new IncidentNote(NOTE_ID, INCIDENT_ID, "analyst_1", "Initial assessment complete", now);
        incidentRepository.insertNote(note);

        // Insert Timeline Entry
        IncidentTimelineEntry timelineEntry = new IncidentTimelineEntry(
            TIMELINE_ID,
            INCIDENT_ID,
            now,
            "STATUS_CHANGED",
            "analyst_1",
            "Changed status to INVESTIGATING"
        );
        incidentRepository.insertTimelineEntry(timelineEntry);

        // Fetch back
        List<IncidentNote> notes = incidentRepository.findNotesByIncidentId(INCIDENT_ID);
        assertEquals(1, notes.size());
        assertEquals("Initial assessment complete", notes.get(0).content());

        List<IncidentTimelineEntry> timeline = incidentRepository.findTimelineByIncidentId(INCIDENT_ID);
        assertEquals(1, timeline.size());
        assertEquals("STATUS_CHANGED", timeline.get(0).action());
    }

    @Test
    @Order(8)
    void verifyForeignKeyRejectionAndCascadeDelete() {
        Instant now = Instant.parse("2026-11-09T12:20:00Z");

        // 1. Verify FK constraint rejects invalid relationship
        var ex = assertThrows(com.edusec.backend.exception.StorageException.class, () -> {
            incidentRepository.insertAlertLink("non-existent-inc-id", "non-existent-alert-id", now);
        }, "Inserting link for non-existent incident/alert must violate foreign key");
        assertTrue(ex.getCause() instanceof org.springframework.dao.DataIntegrityViolationException, "Root cause must be DataIntegrityViolationException");

        // 2. Create incident and child note/timeline
        Incident incident = new Incident(
            INCIDENT_ID,
            "Cascade Test Incident",
            "Testing cascade delete",
            IncidentSeverity.LOW,
            IncidentStatus.OPEN,
            List.of(),
            List.of(),
            List.of(),
            "analyst_2",
            now,
            now
        );
        incidentRepository.insertIncident(incident);
        incidentRepository.insertNote(new IncidentNote(NOTE_ID, INCIDENT_ID, "analyst_2", "Cascade note", now));

        // Delete parent incident
        int deleted = jdbcTemplate.update("DELETE FROM incidents WHERE id = ?", INCIDENT_ID);
        assertEquals(1, deleted);

        // Verify child note was cascaded
        List<IncidentNote> remainingNotes = incidentRepository.findNotesByIncidentId(INCIDENT_ID);
        assertTrue(remainingNotes.isEmpty(), "Child note must be deleted automatically via ON DELETE CASCADE");
    }

    @Test
    @Order(9)
    void verifyCheckConstraintsOnIncidents() {
        Instant now = Instant.parse("2026-11-09T12:25:00Z");
        // Invalid severity must be rejected by CHECK constraint
        assertThrows(DataAccessException.class, () -> {
            jdbcTemplate.update(
                "INSERT INTO incidents (id, title, description, severity, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                PREFIX + "invalid-sev", "Test", "Test", "invalid_severity", "open", now.toString(), now.toString()
            );
        }, "Invalid severity value must violate CHECK constraint");

        // Invalid status must be rejected by CHECK constraint
        assertThrows(DataAccessException.class, () -> {
            jdbcTemplate.update(
                "INSERT INTO incidents (id, title, description, severity, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                PREFIX + "invalid-stat", "Test", "Test", "low", "invalid_status", now.toString(), now.toString()
            );
        }, "Invalid status value must violate CHECK constraint");
    }

    @Test
    @Order(10)
    void verifyFlywayDoesNotReapplyOnContextRestart() {
        Integer totalMigrations = jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM flyway_schema_history",
            Integer.class
        );
        assertEquals(2, totalMigrations, "There must be exactly 2 migrations (V1 + V2) recorded in flyway_schema_history");
    }
}
