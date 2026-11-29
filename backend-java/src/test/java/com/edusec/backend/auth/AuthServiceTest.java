
package com.edusec.backend.auth;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertThrows;

class AuthServiceTest {

    private AuthProperties properties;
    private AuthService authService;

    @BeforeEach
    void setUp() {
        properties = new AuthProperties();
        properties.setEnabled(true);
        properties.setAdminKey("admin-secret-123");
        properties.setIngestKey("ingest-secret-456");

        authService = new AuthService(properties);
    }

    private void activateProductionProfile() {
        ReflectionTestUtils.setField(authService, "activeProfiles", "prod");
    }

    @Test
    void validAdminKeyMatches() {
        assertTrue(authService.isValidAdminKey("admin-secret-123"));
    }

    @Test
    void invalidAdminKeyRejected() {
        assertFalse(authService.isValidAdminKey("wrong-key"));
        assertFalse(authService.isValidAdminKey("admin-secret-124"));
    }

    @Test
    void nullAndEmptyCandidateKeysReturnFalse() {
        assertFalse(authService.isValidAdminKey(null));
        assertFalse(authService.isValidAdminKey(""));
        assertFalse(authService.isValidIngestKey(null));
        assertFalse(authService.isValidIngestKey(""));
    }

    @Test
    void exactBytePreservationRejectsUntrimmedVariations() {
        assertFalse(authService.isValidAdminKey(" admin-secret-123"));
        assertFalse(authService.isValidAdminKey("admin-secret-123 "));
        assertFalse(authService.isValidAdminKey(" admin-secret-123 "));

        properties.setAdminKey(" key-with-spaces ");

        assertTrue(authService.isValidAdminKey(" key-with-spaces "));
        assertFalse(authService.isValidAdminKey("key-with-spaces"));
    }

    @Test
    void ingestKeyAuthorizedForIngestionOnly() {
        assertTrue(authService.isValidIngestKey("ingest-secret-456"));
        assertFalse(authService.isValidAdminKey("ingest-secret-456"));
        assertTrue(authService.isValidIngestKey("admin-secret-123"));
    }

    @Test
    void timingResistantComparisonProducesCorrectResults() {
        assertTrue(AuthService.timingResistantEquals("exact-match", "exact-match"));
        assertFalse(AuthService.timingResistantEquals("short", "much-longer-string"));
        assertFalse(AuthService.timingResistantEquals(null, "some-string"));
        assertFalse(AuthService.timingResistantEquals("some-string", null));
        assertFalse(AuthService.timingResistantEquals(null, null));
    }

    @Test
    void localDevelopmentAllowsFallbackKey() {
        properties.setAdminKey("");

        assertTrue(authService.isValidAdminKey("edusec-dev-admin-key"));
        authService.logAuthStatus();
    }

    @Test
    void productionRejectsMissingAdminKey() {
        properties.setAdminKey("");
        activateProductionProfile();

        assertThrows(
                IllegalStateException.class,
                () -> authService.logAuthStatus()
        );

        assertFalse(authService.isValidAdminKey("edusec-dev-admin-key"));
    }

    @Test
    void productionRejectsDisabledAuthentication() {
        properties.setEnabled(false);
        activateProductionProfile();

        assertThrows(
                IllegalStateException.class,
                () -> authService.logAuthStatus()
        );
    }

    @Test
    void productionAcceptsConfiguredAdminKey() {
        activateProductionProfile();

        authService.logAuthStatus();

        assertTrue(authService.isValidAdminKey("admin-secret-123"));
        assertFalse(authService.isValidAdminKey("edusec-dev-admin-key"));
    }
}
