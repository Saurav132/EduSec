package com.edusec.backend.controller;

import com.edusec.backend.auth.AuthProperties;
import com.edusec.backend.auth.AuthService;
import com.edusec.backend.auth.RateLimiter;
import com.edusec.backend.dto.AuthSessionResponse;
import com.edusec.backend.dto.ErrorResponse;
import com.edusec.backend.dto.LoginRequest;
import com.edusec.backend.model.AdminSession;
import com.edusec.backend.storage.AdminSessionRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class AuthControllerTest {

    private static final String TEST_PASSWORD = "AdminPassword!2026";
    private static final String TEST_HASH = new BCryptPasswordEncoder(4).encode(TEST_PASSWORD);

    private AuthProperties properties;
    private AdminSessionRepository sessionRepository;
    private AuthService authService;
    private RateLimiter rateLimiter;
    private AuthController controller;

    @BeforeEach
    void setUp() {
        properties = new AuthProperties();
        properties.setEnabled(true);
        properties.getAdmin().setPasswordHash(TEST_HASH);
        properties.setIngestKey("ingest-secret-test");
        properties.setTrustedOrigins("http://localhost:5173,https://edusec.sauravdhapola17.workers.dev");
        properties.setTrustedProxies("10.0.0.1,10.0.0.2");

        sessionRepository = mock(AdminSessionRepository.class);
        when(sessionRepository.createSession(any(), any(), any(), any(), any()))
            .thenAnswer(inv -> new AdminSession(
                "sess-id-1",
                inv.getArgument(0),
                AdminSessionRepository.sha256Hex(inv.getArgument(1)),
                AdminSessionRepository.sha256Hex(inv.getArgument(2)),
                inv.getArgument(3),
                inv.getArgument(3),
                inv.getArgument(4),
                null
            ));

        Clock fixedClock = Clock.fixed(Instant.parse("2026-12-02T12:00:00Z"), ZoneOffset.UTC);
        authService = new AuthService(properties, sessionRepository, fixedClock);
        rateLimiter = new RateLimiter();
        controller = new AuthController(authService, rateLimiter);
    }

    @Test
    void rateLimiterPermitsFiveLoginAttemptsAndBlocksSixth() {
        MockHttpServletRequest req = new MockHttpServletRequest();
        req.setRemoteAddr("198.51.100.10");

        LoginRequest badReq = new LoginRequest("admin", "wrong-password");

        for (int i = 1; i <= 5; i++) {
            ResponseEntity<?> res = controller.login(badReq, req);
            assertEquals(HttpStatus.UNAUTHORIZED, res.getStatusCode(), "Attempt " + i + " must return 401");
            ErrorResponse err = (ErrorResponse) res.getBody();
            assertNotNull(err);
            assertEquals("Invalid authentication credentials", err.detail());
        }

        ResponseEntity<?> res6 = controller.login(badReq, req);
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, res6.getStatusCode(), "Attempt 6 must return 429");
        assertNotNull(res6.getHeaders().getFirst("Retry-After"));
    }

    @Test
    void concurrentLoginRequestsCannotExceedRateLimitPolicy() throws Exception {
        int totalThreads = 20;
        ExecutorService executor = Executors.newFixedThreadPool(totalThreads);
        CountDownLatch startLatch = new CountDownLatch(1);
        CountDownLatch finishLatch = new CountDownLatch(totalThreads);

        List<HttpStatus> statusCodes = Collections.synchronizedList(new ArrayList<>());
        String testIp = "198.51.100.99";

        for (int i = 0; i < totalThreads; i++) {
            executor.submit(() -> {
                try {
                    startLatch.await();
                    MockHttpServletRequest req = new MockHttpServletRequest();
                    req.setRemoteAddr(testIp);
                    ResponseEntity<?> res = controller.login(new LoginRequest("admin", "wrong-secret"), req);
                    statusCodes.add(HttpStatus.valueOf(res.getStatusCode().value()));
                } catch (Exception e) {
                    statusCodes.add(HttpStatus.INTERNAL_SERVER_ERROR);
                } finally {
                    finishLatch.countDown();
                }
            });
        }

        startLatch.countDown();
        assertTrue(finishLatch.await(10, TimeUnit.SECONDS), "Concurrent test execution timed out");
        executor.shutdown();

        long allowedCount = statusCodes.stream().filter(s -> s == HttpStatus.UNAUTHORIZED).count();
        long blockedCount = statusCodes.stream().filter(s -> s == HttpStatus.TOO_MANY_REQUESTS).count();

        assertEquals(5, allowedCount);
        assertEquals(15, blockedCount);
    }

    @Test
    void untrustedPeerIgnoresSpoofedXForwardedForAndCfConnectingIp() {
        MockHttpServletRequest req = new MockHttpServletRequest();
        req.setRemoteAddr("198.51.100.50");
        req.addHeader("X-Forwarded-For", "203.0.113.195, 10.0.0.1");
        req.addHeader("CF-Connecting-IP", "203.0.113.88");

        String resolved = authService.resolveClientIp(req);
        assertEquals("198.51.100.50", resolved);
    }

    @Test
    void duplicateXForwardedForHeadersBehindTrustedProxyCannotBypassRateLimit() {
        MockHttpServletRequest req1 = new MockHttpServletRequest();
        req1.setRemoteAddr("10.0.0.1");
        req1.addHeader("X-Forwarded-For", "192.0.2.1"); // spoofed first header
        req1.addHeader("X-Forwarded-For", "198.51.100.88"); // rightmost real client hop

        MockHttpServletRequest req2 = new MockHttpServletRequest();
        req2.setRemoteAddr("10.0.0.1");
        req2.addHeader("X-Forwarded-For", "192.0.2.2"); // rotated spoofed header
        req2.addHeader("X-Forwarded-For", "198.51.100.88"); // same real client hop
        req2.addHeader("CF-Connecting-IP", "192.0.2.99");

        assertEquals("198.51.100.88", authService.resolveClientIp(req1));
        assertEquals("198.51.100.88", authService.resolveClientIp(req2));
    }

    @Test
    void trustedProxyPeelsHopsAndExtractsTrueClientIp() {
        MockHttpServletRequest req = new MockHttpServletRequest();
        req.setRemoteAddr("10.0.0.1");
        req.addHeader("X-Forwarded-For", "198.51.100.77, 10.0.0.2");

        String resolved = authService.resolveClientIp(req);
        assertEquals("198.51.100.77", resolved);
    }

    @Test
    void validLoginSetsHttpOnlyCookieAndReturnsCsrfWithoutSessionTokenInJson() {
        MockHttpServletRequest req = new MockHttpServletRequest();
        req.setRemoteAddr("127.0.0.1");

        ResponseEntity<?> res = controller.login(new LoginRequest("admin", TEST_PASSWORD), req);
        assertEquals(HttpStatus.OK, res.getStatusCode());

        String setCookie = res.getHeaders().getFirst(HttpHeaders.SET_COOKIE);
        assertNotNull(setCookie);
        assertTrue(setCookie.startsWith("__Host-edusec_session="));
        assertTrue(setCookie.contains("HttpOnly"));
        assertTrue(setCookie.contains("Secure"));
        assertTrue(setCookie.contains("SameSite=Lax"));
        assertTrue(setCookie.contains("Path=/"));
        assertFalse(setCookie.contains("Domain="));

        AuthSessionResponse body = (AuthSessionResponse) res.getBody();
        assertNotNull(body);
        assertTrue(body.authenticated());
        assertEquals("admin", body.username());
        assertEquals("admin", body.role());
        assertNotNull(body.csrfToken());
        assertNotNull(body.expiresAt());

        String rawCookieVal = setCookie.substring("__Host-edusec_session=".length()).split(";", 2)[0];
        assertFalse(body.toString().contains(rawCookieVal), "Raw session token must never appear in JSON response");
        assertFalse(body.toString().contains(TEST_HASH), "Password hash must never appear in response");
    }

    @Test
    void rateLimiterStrictlyBoundsTrackedIpCapacity() {
        RateLimiter limiter = new RateLimiter();
        Instant now = Instant.now();
        for (int i = 0; i < 1200; i++) {
            limiter.checkAndConsume("10.0." + (i / 256) + "." + (i % 256), now);
        }
        assertTrue(limiter.getTrackedIpCount() <= RateLimiter.MAX_TRACKED_IPS);
    }
}
