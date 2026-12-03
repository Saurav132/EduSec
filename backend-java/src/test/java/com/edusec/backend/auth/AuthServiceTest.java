package com.edusec.backend.auth;

import com.edusec.backend.model.AdminSession;
import com.edusec.backend.storage.AdminSessionRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AuthServiceTest {

    private static final String TEST_PASSWORD = "CorrectHorseBatteryStaple!99";
    private static final String TEST_BCRYPT_HASH = new BCryptPasswordEncoder(4).encode(TEST_PASSWORD);

    private AuthProperties properties;
    private ProxyProperties proxyProperties;
    private AdminSessionRepository sessionRepository;
    private AuthService authService;

    @BeforeEach
    void setUp() {
        properties = new AuthProperties();
        properties.setEnabled(true);
        properties.getAdmin().setUsername("soc_admin");
        properties.getAdmin().setPasswordHash(TEST_BCRYPT_HASH);
        properties.setIngestKey("ingest-secret-456");
        properties.setTrustedOrigins("https://edusec.sauravdhapola17.workers.dev,http://localhost:5173");

        proxyProperties = new ProxyProperties();
        proxyProperties.setRequireSecret(true);
        proxyProperties.setSecret("worker-proxy-secret-xyz");
        proxyProperties.setTrustedProxies("127.0.0.1,::1,10.0.0.0/8");

        sessionRepository = mock(AdminSessionRepository.class);
        Clock fixedClock = Clock.fixed(Instant.parse("2026-12-02T12:00:00Z"), ZoneOffset.UTC);
        authService = new AuthService(properties, proxyProperties, sessionRepository, fixedClock);
    }

    private void activateProductionProfile() {
        ReflectionTestUtils.setField(authService, "activeProfiles", "prod");
    }

    @Test
    void verifiesValidBcryptAdminCredentialsAndRejectsInvalidOnes() {
        assertTrue(authService.verifyAdminCredentials("soc_admin", TEST_PASSWORD));
        assertFalse(authService.verifyAdminCredentials("wrong_user", TEST_PASSWORD));
        assertFalse(authService.verifyAdminCredentials("soc_admin", "wrong-password"));
        assertFalse(authService.verifyAdminCredentials(" soc_admin", TEST_PASSWORD));
        assertFalse(authService.verifyAdminCredentials("", TEST_PASSWORD));
        assertFalse(authService.verifyAdminCredentials("soc_admin", ""));
        assertFalse(authService.verifyAdminCredentials(null, null));
        assertFalse(authService.verifyAdminCredentials("soc_admin", "edusec-dev-admin-key"));
    }

    @Test
    void failsClosedWhenAdminCredentialsMissingOrNotBcrypt() {
        properties.getAdmin().setUsername("");
        assertFalse(authService.verifyAdminCredentials("", TEST_PASSWORD));

        properties.getAdmin().setUsername("soc_admin");
        properties.getAdmin().setPasswordHash("plaintext-not-bcrypt");
        assertFalse(authService.verifyAdminCredentials("soc_admin", "plaintext-not-bcrypt"));
    }

    @Test
    void productionStartupFailsClosedOnMissingOrInsecureConfiguration() {
        activateProductionProfile();
        // Valid configuration succeeds
        authService.validateAndLogAuthStatus();

        // Disabled auth rejected
        properties.setEnabled(false);
        assertThrows(IllegalStateException.class, () -> authService.validateAndLogAuthStatus());
        properties.setEnabled(true);

        // Missing username rejected
        properties.getAdmin().setUsername("");
        assertThrows(IllegalStateException.class, () -> authService.validateAndLogAuthStatus());
        properties.getAdmin().setUsername("soc_admin");

        // Non-BCrypt password hash rejected
        properties.getAdmin().setPasswordHash("plain-password");
        assertThrows(IllegalStateException.class, () -> authService.validateAndLogAuthStatus());
        properties.getAdmin().setPasswordHash(TEST_BCRYPT_HASH);

        // Missing proxy requirement or secret rejected
        proxyProperties.setRequireSecret(false);
        assertThrows(IllegalStateException.class, () -> authService.validateAndLogAuthStatus());
        proxyProperties.setRequireSecret(true);
        proxyProperties.setSecret("");
        assertThrows(IllegalStateException.class, () -> authService.validateAndLogAuthStatus());
        proxyProperties.setSecret("worker-proxy-secret-xyz");

        // Insecure cookie rejected
        properties.getCookie().setSecure(false);
        assertThrows(IllegalStateException.class, () -> authService.validateAndLogAuthStatus());
        properties.getCookie().setSecure(true);
        properties.getCookie().setName("edusec_session");
        assertThrows(IllegalStateException.class, () -> authService.validateAndLogAuthStatus());
        properties.getCookie().setName(AuthService.PRODUCTION_COOKIE_NAME);

        // Empty trusted origins rejected
        properties.setTrustedOrigins("");
        assertThrows(IllegalStateException.class, () -> authService.validateAndLogAuthStatus());
    }

    @Test
    void cookieBuildersSupportProductionHostPrefixAndExplicitLocalHttp() {
        String prodCookie = authService.buildSessionCookie("raw-tok").toString();
        assertTrue(prodCookie.startsWith("__Host-edusec_session=raw-tok"));
        assertTrue(prodCookie.contains("HttpOnly"));
        assertTrue(prodCookie.contains("Secure"));
        assertTrue(prodCookie.contains("SameSite=Lax"));
        assertTrue(prodCookie.contains("Path=/"));
        assertFalse(prodCookie.contains("Domain="));

        properties.getCookie().setName("edusec_session");
        properties.getCookie().setSecure(false);
        authService.validateAndLogAuthStatus();
        String localCookie = authService.buildSessionCookie("raw-tok").toString();
        assertTrue(localCookie.startsWith("edusec_session=raw-tok"));
        assertTrue(localCookie.contains("HttpOnly"));
        assertFalse(localCookie.contains("Secure"));
        assertEquals(0, authService.buildClearSessionCookie().getMaxAge().getSeconds());
    }

    @Test
    void ingestKeyIsStrictlySeparatedFromAdminCredentialsAndProxySecret() {
        assertTrue(authService.isValidIngestKey("ingest-secret-456"));
        assertFalse(authService.isValidIngestKey(TEST_PASSWORD));
        assertFalse(authService.isValidIngestKey("worker-proxy-secret-xyz"));
        assertFalse(authService.isValidIngestKey("edusec-dev-admin-key"));

        properties.setIngestKey("");
        assertFalse(authService.isValidIngestKey("anything"));
    }

    @Test
    void originAndRefererValidationAcceptsTrustedOriginsAndRejectsUntrusted() {
        MockHttpServletRequest validOrigin = new MockHttpServletRequest();
        validOrigin.addHeader("Origin", "https://edusec.sauravdhapola17.workers.dev");
        assertTrue(authService.isTrustedRequestOrigin(validOrigin));

        MockHttpServletRequest validReferer = new MockHttpServletRequest();
        validReferer.addHeader("Referer", "http://localhost:5173/incidents/inc-123");
        assertTrue(authService.isTrustedRequestOrigin(validReferer));

        MockHttpServletRequest badOrigin = new MockHttpServletRequest();
        badOrigin.addHeader("Origin", "https://edusec.sauravdhapola17.workers.dev.attacker.com");
        assertFalse(authService.isTrustedRequestOrigin(badOrigin));

        MockHttpServletRequest nullOrigin = new MockHttpServletRequest();
        nullOrigin.addHeader("Origin", "null");
        assertFalse(authService.isTrustedRequestOrigin(nullOrigin));

        MockHttpServletRequest missingBoth = new MockHttpServletRequest();
        assertFalse(authService.isTrustedRequestOrigin(missingBoth));
    }

    @Test
    void proxySecretRequiredForTrustingForwardedClientIpHeaders() {
        MockHttpServletRequest spoofed = new MockHttpServletRequest();
        spoofed.setRemoteAddr("198.51.100.44");
        spoofed.addHeader("CF-Connecting-IP", "203.0.113.10");
        spoofed.addHeader("X-Forwarded-For", "203.0.113.10");
        spoofed.addHeader(SecurityAuthInterceptor.HEADER_PROXY_SECRET, "wrong-secret");
        assertEquals("198.51.100.44", authService.resolveClientIp(spoofed));

        MockHttpServletRequest trustedWorker = new MockHttpServletRequest();
        trustedWorker.setRemoteAddr("172.16.0.5");
        trustedWorker.addHeader(SecurityAuthInterceptor.HEADER_PROXY_SECRET, "worker-proxy-secret-xyz");
        trustedWorker.addHeader("CF-Connecting-IP", "203.0.113.77");
        assertEquals("203.0.113.77", authService.resolveClientIp(trustedWorker));
    }

    @Test
    void csrfTokenDerivationMatchesStoredSha256AndVerifiesInConstantTime() {
        Instant now = Instant.parse("2026-12-02T12:00:00Z");
        when(sessionRepository.createSession(any(), any(), any(), eq(now), eq(now.plus(Duration.ofHours(8)))))
            .thenAnswer(inv -> new AdminSession(
                "sess-1",
                inv.getArgument(0),
                AdminSessionRepository.sha256Hex(inv.getArgument(1)),
                AdminSessionRepository.sha256Hex(inv.getArgument(2)),
                inv.getArgument(3),
                inv.getArgument(3),
                inv.getArgument(4),
                null
            ));

        AuthService.LoginSessionResult res = authService.createLoginSession(now);
        assertNotEquals(res.rawSessionToken(), res.rawCsrfToken());
        assertEquals(res.rawCsrfToken(), authService.deriveCsrfToken(res.rawSessionToken()));
        assertTrue(authService.isValidCsrfToken(res.rawCsrfToken(), res.session()));
        assertFalse(authService.isValidCsrfToken("wrong-csrf", res.session()));
        assertFalse(authService.isValidCsrfToken(null, res.session()));

        verify(sessionRepository).createSession(
            eq("soc_admin"),
            eq(res.rawSessionToken()),
            eq(res.rawCsrfToken()),
            eq(now),
            eq(now.plus(Duration.ofHours(8)))
        );
    }

    @Test
    void validateActiveSessionDelegatesConfiguredThirtyMinuteIdleTimeout() {
        Instant now = Instant.parse("2026-12-02T12:00:00Z");
        when(sessionRepository.findActiveByRawToken("raw-tok", now, Duration.ofMinutes(30)))
            .thenReturn(Optional.empty());

        assertTrue(authService.validateActiveSession("raw-tok", now).isEmpty());
        verify(sessionRepository).findActiveByRawToken("raw-tok", now, Duration.ofMinutes(30));
    }
}
