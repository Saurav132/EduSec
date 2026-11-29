package com.edusec.backend;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = {
    "edusec.auth.enabled=true",
    "edusec.auth.admin-key=test-admin-secret-12345",
    "edusec.auth.ingest-key=test-ingest-secret-67890"
})
class AuthenticationIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @BeforeEach
    void cleanDatabase() {
        jdbcTemplate.execute("DELETE FROM incident_timeline;");
        jdbcTemplate.execute("DELETE FROM incident_notes;");
        jdbcTemplate.execute("DELETE FROM incident_alerts;");
        jdbcTemplate.execute("DELETE FROM incidents;");
        jdbcTemplate.execute("DELETE FROM alerts;");
        jdbcTemplate.execute("DELETE FROM security_events;");
    }

    // ==========================================
    // 1. PUBLIC READ-ONLY ENDPOINTS
    // ==========================================

    @Test
    void publicHealthEndpointAllowsUnauthenticatedAccess() throws Exception {
        mockMvc.perform(get("/api/v1/health"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status", is("healthy")));
    }

    @Test
    void publicEventsListAllowsUnauthenticatedAccess() throws Exception {
        mockMvc.perform(get("/api/v1/events"))
            .andExpect(status().isOk());
    }

    @Test
    void publicAlertsListAllowsUnauthenticatedAccess() throws Exception {
        mockMvc.perform(get("/api/v1/alerts"))
            .andExpect(status().isOk());
    }

    @Test
    void publicIncidentsListAllowsUnauthenticatedAccess() throws Exception {
        mockMvc.perform(get("/api/v1/incidents"))
            .andExpect(status().isOk());
    }

    // ==========================================
    // 2. EVENT INGESTION AUTHENTICATION
    // ==========================================

    @Test
    void unauthenticatedEventIngestionReturns401() throws Exception {
        String payload = """
            {
                "event_type": "authentication",
                "timestamp": "2026-10-16T10:00:00Z",
                "source_ip": "198.51.100.99",
                "username": "victim_admin",
                "outcome": "failure"
            }
        """;

        mockMvc.perform(post("/api/v1/events")
                .contentType(MediaType.APPLICATION_JSON)
                .content(payload))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.detail").exists());
    }

    @Test
    void eventIngestionWithInvalidKeyReturns401() throws Exception {
        String payload = """
            {
                "event_type": "authentication",
                "timestamp": "2026-10-16T10:00:00Z",
                "source_ip": "198.51.100.99",
                "username": "victim_admin",
                "outcome": "failure"
            }
        """;

        mockMvc.perform(post("/api/v1/events")
                .header("Authorization", "Bearer invalid-wrong-token")
                .contentType(MediaType.APPLICATION_JSON)
                .content(payload))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.detail").exists());
    }

    @Test
    void eventIngestionWithIngestKeyHeaderSucceeds() throws Exception {
        String payload = """
            {
                "event_type": "authentication",
                "timestamp": "2026-10-16T10:00:00Z",
                "source_ip": "198.51.100.99",
                "username": "victim_admin",
                "outcome": "failure"
            }
        """;

        mockMvc.perform(post("/api/v1/events")
                .header("X-EduSec-Ingest-Key", "test-ingest-secret-67890")
                .contentType(MediaType.APPLICATION_JSON)
                .content(payload))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.event_type", is("authentication")));
    }

    @Test
    void eventIngestionWithAdminBearerTokenSucceeds() throws Exception {
        String payload = """
            {
                "event_type": "authentication",
                "timestamp": "2026-10-16T10:00:00Z",
                "source_ip": "198.51.100.99",
                "username": "admin_user",
                "outcome": "success"
            }
        """;

        mockMvc.perform(post("/api/v1/events")
                .header("Authorization", "Bearer test-admin-secret-12345")
                .contentType(MediaType.APPLICATION_JSON)
                .content(payload))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.outcome", is("success")));
    }

    // ==========================================
    // 3. SENSITIVE WRITE & ADMINISTRATIVE OPERATIONS
    // ==========================================

    @Test
    void unauthenticatedIncidentCreationReturns401() throws Exception {
        String payload = """
            {
                "title": "Unauthorized Test Incident",
                "description": "Attempt to create an incident without authorization",
                "severity": "high",
                "status": "open"
            }
        """;

        mockMvc.perform(post("/api/v1/incidents")
                .contentType(MediaType.APPLICATION_JSON)
                .content(payload))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.detail").exists());
    }

    @Test
    void ingestKeyCannotCreateIncidentsReturns403() throws Exception {
        String payload = """
            {
                "title": "Ingest Key Privilege Escalation Attempt",
                "description": "Attempting incident write using an ingestion-only key",
                "severity": "high",
                "status": "open"
            }
        """;

        mockMvc.perform(post("/api/v1/incidents")
                .header("X-EduSec-Ingest-Key", "test-ingest-secret-67890")
                .contentType(MediaType.APPLICATION_JSON)
                .content(payload))
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.detail").exists());
    }

    @Test
    void authenticatedAdminCanCreateIncident() throws Exception {
        String payload = """
            {
                "title": "Authorized Incident Investigation",
                "description": "SOC analyst triaging suspicious activities across network",
                "severity": "critical",
                "status": "open",
                "assignee": "SOC Lead"
            }
        """;

        mockMvc.perform(post("/api/v1/incidents")
                .header("Authorization", "Bearer test-admin-secret-12345")
                .contentType(MediaType.APPLICATION_JSON)
                .content(payload))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.title", is("Authorized Incident Investigation")))
            .andExpect(jsonPath("$.severity", is("critical")));
    }

    @Test
    void unauthenticatedDetectionRunReturns401() throws Exception {
        mockMvc.perform(post("/api/v1/detections/run"))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.detail").exists());
    }

    @Test
    void authenticatedAdminCanTriggerDetections() throws Exception {
        mockMvc.perform(post("/api/v1/detections/run")
                .header("X-EduSec-Admin-Key", "test-admin-secret-12345"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.events_evaluated").isNumber());
    }

    // ==========================================
    // 4. AUTH VERIFICATION ENDPOINT
    // ==========================================

    @Test
    void authVerifyWithValidAdminKeyReturnsAdminRole() throws Exception {
        String body = "{\"key\":\"test-admin-secret-12345\"}";
        mockMvc.perform(post("/api/v1/auth/verify")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.authenticated", is(true)))
            .andExpect(jsonPath("$.role", is("admin")));
    }

    @Test
    void authVerifyWithValidIngestKeyReturnsIngestRole() throws Exception {
        String body = "{\"key\":\"test-ingest-secret-67890\"}";
        mockMvc.perform(post("/api/v1/auth/verify")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.authenticated", is(true)))
            .andExpect(jsonPath("$.role", is("ingest")));
    }

    @Test
    void authVerifyWithInvalidKeyReturns401() throws Exception {
        String body = "{\"key\":\"wrong-pass\"}";
        mockMvc.perform(post("/api/v1/auth/verify")
                .contentType(MediaType.APPLICATION_JSON)
                .content(body))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.authenticated", is(false)))
            .andExpect(jsonPath("$.role", nullValue()));
    }
}
