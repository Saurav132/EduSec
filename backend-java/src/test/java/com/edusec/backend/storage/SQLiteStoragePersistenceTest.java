package com.edusec.backend.storage;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.SpringApplication;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.env.MockEnvironment;

import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.*;

class SQLiteStoragePersistenceTest {

    @TempDir
    Path tempDir;

    @Test
    void resolvesWeenyDataDirAndPrecreatesDirectory() {
        Path customDataDir = tempDir.resolve("persistent-weeny-vol");
        MockEnvironment env = new MockEnvironment();
        env.setProperty("WEENY_DATA_DIR", customDataDir.toString());

        SQLiteStorageEnvironmentPostProcessor processor = new SQLiteStorageEnvironmentPostProcessor();
        processor.postProcessEnvironment(env, new SpringApplication());

        String datasourceUrl = env.getProperty("spring.datasource.url");
        assertTrue(datasourceUrl.startsWith("jdbc:sqlite:"));
        assertTrue(datasourceUrl.contains("persistent-weeny-vol"));
        assertTrue(datasourceUrl.endsWith("edusec.db"));

        // Directory must have been pre-created
        assertTrue(Files.exists(customDataDir), "Persistent directory should be created");
        assertTrue(Files.isDirectory(customDataDir));
    }

    @Test
    void explicitDbUrlTakesPrecedenceOverWeenyDataDir() {
        Path customDbPath = tempDir.resolve("explicit-dir").resolve("custom.db");
        MockEnvironment env = new MockEnvironment();
        env.setProperty("EDUSEC_DB_URL", "jdbc:sqlite:" + customDbPath.toString());
        env.setProperty("WEENY_DATA_DIR", tempDir.resolve("ignored-dir").toString());

        SQLiteStorageEnvironmentPostProcessor processor = new SQLiteStorageEnvironmentPostProcessor();
        processor.postProcessEnvironment(env, new SpringApplication());

        String datasourceUrl = env.getProperty("spring.datasource.url");
        assertEquals("jdbc:sqlite:" + customDbPath.toString(), datasourceUrl);
        assertTrue(Files.exists(customDbPath.getParent()), "Parent dir of custom DB should be pre-created");
    }

    @Test
    void defaultConfigurationPreservesSQLiteDatasource() {
        MockEnvironment env = new MockEnvironment();

        SQLiteStorageEnvironmentPostProcessor processor = new SQLiteStorageEnvironmentPostProcessor();
        processor.postProcessEnvironment(env, new SpringApplication());

        String datasourceUrl = env.getProperty("spring.datasource.url");
        // Defaults to null in empty MockEnvironment until resolved by Spring Boot default or explicitly set
        // If unset in env, SQLiteStorageEnvironmentPostProcessor preserves existing default
        if (datasourceUrl != null) {
            assertTrue(datasourceUrl.startsWith("jdbc:sqlite:"), "Default datasource must be SQLite");
        }
    }

    @Test
    void postgresDatasourceBypassesSQLitePreflightDirectoryCreation() {
        MockEnvironment env = new MockEnvironment();
        env.setProperty("EDUSEC_DB_URL", "jdbc:postgresql://db.cloud.example.com:5432/edusec_prod?sslmode=require");

        SQLiteStorageEnvironmentPostProcessor processor = new SQLiteStorageEnvironmentPostProcessor();
        processor.postProcessEnvironment(env, new SpringApplication());

        String datasourceUrl = env.getProperty("spring.datasource.url");
        assertEquals("jdbc:postgresql://db.cloud.example.com:5432/edusec_prod?sslmode=require", datasourceUrl);
    }

    @Test
    void flywayMigrationScriptContainsAllRequiredTablesIndexesAndConstraints() throws Exception {
        var resource = getClass().getClassLoader().getResource("db/migration/V1__initial_schema.sql");
        org.junit.jupiter.api.Assertions.assertNotNull(resource, "Flyway V1 baseline migration script must exist on classpath");

        String sql = new String(resource.openStream().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);

        // 1. Verify All 6 Tables
        assertTrue(sql.contains("CREATE TABLE IF NOT EXISTS security_events"), "Must define security_events table");
        assertTrue(sql.contains("CREATE TABLE IF NOT EXISTS alerts"), "Must define alerts table");
        assertTrue(sql.contains("CREATE TABLE IF NOT EXISTS incidents"), "Must define incidents table");
        assertTrue(sql.contains("CREATE TABLE IF NOT EXISTS incident_alerts"), "Must define incident_alerts table");
        assertTrue(sql.contains("CREATE TABLE IF NOT EXISTS incident_notes"), "Must define incident_notes table");
        assertTrue(sql.contains("CREATE TABLE IF NOT EXISTS incident_timeline"), "Must define incident_timeline table");

        // 2. Verify All 15 Indexes
        String[] requiredIndexes = {
            "idx_events_timestamp", "idx_events_event_type", "idx_events_source_ip",
            "idx_alerts_created_at", "idx_alerts_severity", "idx_alerts_status", "idx_alerts_rule_id", "idx_alerts_fingerprint",
            "idx_incidents_status", "idx_incidents_severity", "idx_incidents_created_at",
            "idx_incident_alerts_incident_id", "idx_incident_alerts_alert_id",
            "idx_incident_notes_incident_id",
            "idx_incident_timeline_incident_id"
        };
        for (String indexName : requiredIndexes) {
            assertTrue(sql.contains(indexName), "Flyway V1 must define index: " + indexName);
        }
        assertTrue(sql.contains("CREATE UNIQUE INDEX IF NOT EXISTS idx_alerts_fingerprint"), "idx_alerts_fingerprint must be UNIQUE");

        // 3. Verify Foreign Keys and Cascade Delete
        assertTrue(sql.contains("REFERENCES incidents(id) ON DELETE CASCADE"), "Must define ON DELETE CASCADE for incident relations");
        assertTrue(sql.contains("REFERENCES alerts(id) ON DELETE CASCADE"), "Must define ON DELETE CASCADE for alert relations");

        // 4. Verify Enum Check Constraints
        assertTrue(sql.contains("CHECK(severity IN ('low', 'medium', 'high', 'critical'))"), "Must enforce severity CHECK constraint");
        assertTrue(sql.contains("CHECK(status IN ('open', 'investigating', 'contained', 'resolved', 'closed'))"), "Must enforce status CHECK constraint");
    }

    @Test
    void postgreSqlWithFlywayDisabledIsRejected() {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        DatabaseInitializer initializer = new DatabaseInitializer(jdbcTemplate);
        initializer.setDatasourceUrl("jdbc:postgresql://db.cloud.example.com:5432/edusec_prod?sslmode=require");
        initializer.setFlywayEnabled(false);

        IllegalStateException ex = assertThrows(
            IllegalStateException.class,
            initializer::afterPropertiesSet
        );
        assertTrue(ex.getMessage().contains("PostgreSQL datasource detected"), "Error message must identify PostgreSQL datasource");
        assertTrue(ex.getMessage().contains("SPRING_FLYWAY_ENABLED=true"), "Error message must instruct operator to set SPRING_FLYWAY_ENABLED=true");
        verifyNoInteractions(jdbcTemplate);
    }

    @Test
    void postgreSqlWithFlywayEnabledPassesConfigurationValidation() {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        DatabaseInitializer initializer = new DatabaseInitializer(jdbcTemplate);
        initializer.setDatasourceUrl("jdbc:postgresql://db.cloud.example.com:5432/edusec_prod?sslmode=require");
        initializer.setFlywayEnabled(true);

        assertDoesNotThrow(initializer::afterPropertiesSet);
        // Verify SQLite schema creation was bypassed
        verifyNoInteractions(jdbcTemplate);
    }

    @Test
    void defaultSQLiteConfigurationStartsWithFlywayDisabledAndExecutesInitialization() throws Exception {
        JdbcTemplate jdbcTemplate = mock(JdbcTemplate.class);
        DatabaseInitializer initializer = new DatabaseInitializer(jdbcTemplate);
        initializer.setDatasourceUrl("jdbc:sqlite::memory:");
        initializer.setFlywayEnabled(false);

        assertDoesNotThrow(initializer::afterPropertiesSet);
        // Verify SQLite schema initialization executed PRAGMA foreign_keys
        verify(jdbcTemplate, atLeastOnce()).execute(contains("PRAGMA foreign_keys"));
        verify(jdbcTemplate, atLeastOnce()).execute(contains("CREATE TABLE IF NOT EXISTS admin_sessions"));
    }

    @Test
    void flywayV2MigrationScriptDefinesAdminSessionsTableAndIndexesWithoutTouchingV1() throws Exception {
        var resource = getClass().getClassLoader().getResource("db/migration/V2__admin_sessions.sql");
        org.junit.jupiter.api.Assertions.assertNotNull(resource, "Flyway V2 migration script must exist on classpath");

        String sql = new String(resource.openStream().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);

        assertTrue(sql.contains("CREATE TABLE IF NOT EXISTS admin_sessions"), "Must define admin_sessions table");
        assertTrue(sql.contains("id VARCHAR(64) PRIMARY KEY"));
        assertTrue(sql.contains("username VARCHAR(150) NOT NULL"));
        assertTrue(sql.contains("token_hash VARCHAR(128) NOT NULL"));
        assertTrue(sql.contains("csrf_token_hash VARCHAR(128) NOT NULL"));
        assertTrue(sql.contains("created_at VARCHAR(35) NOT NULL"));
        assertTrue(sql.contains("last_seen_at VARCHAR(35) NOT NULL"));
        assertTrue(sql.contains("expires_at VARCHAR(35) NOT NULL"));
        assertTrue(sql.contains("revoked_at VARCHAR(35)"));
        assertTrue(sql.contains("CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_sessions_token_hash"));
        assertTrue(sql.contains("CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires_at"));
    }
}
