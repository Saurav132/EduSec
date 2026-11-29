package com.edusec.backend.controller;

import com.edusec.backend.auth.AuthProperties;
import com.edusec.backend.auth.AuthService;
import com.edusec.backend.auth.RateLimiter;
import com.edusec.backend.dto.AuthVerifyRequest;
import com.edusec.backend.dto.AuthVerifyResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AuthControllerTest {

    private AuthProperties properties;
    private AuthService authService;
    private RateLimiter rateLimiter;
    private AuthController controller;

    @BeforeEach
    void setUp() {
        properties = new AuthProperties();
        properties.setEnabled(true);
        properties.setAdminKey("admin-secret-test");
        properties.setIngestKey("ingest-secret-test");

        authService = new AuthService(properties);
        rateLimiter = new RateLimiter();
        controller = new AuthController(authService, rateLimiter);
    }

    @Test
    void rateLimiterPermitsFiveRequestsAndBlocksSixth() {
        MockHttpServletRequest req = new MockHttpServletRequest();
        req.setRemoteAddr("198.51.100.10");

        AuthVerifyRequest badReq = new AuthVerifyRequest("wrong-key");

        // First 5 attempts return 401 Unauthorized
        for (int i = 1; i <= 5; i++) {
            ResponseEntity<AuthVerifyResponse> res = controller.verifyKey(badReq, req);
            assertEquals(HttpStatus.UNAUTHORIZED, res.getStatusCode(), "Attempt " + i + " must return 401");
            assertNotNull(res.getBody());
            assertEquals("Invalid authentication credentials", res.getBody().message());
        }

        // 6th attempt must be blocked by rate limiter with 429 Too Many Requests
        ResponseEntity<AuthVerifyResponse> res6 = controller.verifyKey(badReq, req);
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, res6.getStatusCode(), "Attempt 6 must return 429");
        assertNotNull(res6.getHeaders().getFirst("Retry-After"));
    }

    @Test
    void concurrentRequestsCannotExceedConfiguredPolicy() throws Exception {
        int totalThreads = 20;
        ExecutorService executor = Executors.newFixedThreadPool(totalThreads);
        CountDownLatch startLatch = new CountDownLatch(1);
        CountDownLatch finishLatch = new CountDownLatch(totalThreads);

        List<HttpStatus> statusCodes = Collections.synchronizedList(new ArrayList<>());
        String testIp = "198.51.100.99";

        for (int i = 0; i < totalThreads; i++) {
            executor.submit(() -> {
                try {
                    startLatch.await(); // Synchronize all threads to fire simultaneously
                    MockHttpServletRequest req = new MockHttpServletRequest();
                    req.setRemoteAddr(testIp);
                    ResponseEntity<AuthVerifyResponse> res = controller.verifyKey(new AuthVerifyRequest("wrong-secret"), req);
                    statusCodes.add(HttpStatus.valueOf(res.getStatusCode().value()));
                } catch (Exception e) {
                    statusCodes.add(HttpStatus.INTERNAL_SERVER_ERROR);
                } finally {
                    finishLatch.countDown();
                }
            });
        }

        startLatch.countDown(); // Fire all 20 threads at the same instant
        assertTrue(finishLatch.await(5, TimeUnit.SECONDS), "Concurrent test execution timed out");
        executor.shutdown();

        long allowedCount = statusCodes.stream().filter(s -> s == HttpStatus.UNAUTHORIZED).count();
        long blockedCount = statusCodes.stream().filter(s -> s == HttpStatus.TOO_MANY_REQUESTS).count();

        assertEquals(5, allowedCount, "Exactly 5 simultaneous requests must be admitted under race conditions");
        assertEquals(15, blockedCount, "Exactly 15 simultaneous requests must be blocked with HTTP 429");
    }

    @Test
    void rateLimiterStrictlyBoundsTrackedIpCapacity() {
        RateLimiter limiter = new RateLimiter();
        Instant now = Instant.now();

        // Insert 1200 distinct IP entries
        for (int i = 0; i < 1200; i++) {
            limiter.checkAndConsume("10.0." + (i / 256) + "." + (i % 256), now);
        }

        // Cache must be strictly bounded at MAX_TRACKED_IPS (1000)
        assertTrue(limiter.getTrackedIpCount() <= RateLimiter.MAX_TRACKED_IPS,
            "Tracked IP count (" + limiter.getTrackedIpCount() + ") must not exceed " + RateLimiter.MAX_TRACKED_IPS);
    }

    @Test
    void untrustedPeerIgnoresSpoofedXForwardedFor() {
        ReflectionTestUtils.setField(controller, "trustRenderProxy", false);
        ReflectionTestUtils.setField(controller, "trustedProxiesConfig", "");

        MockHttpServletRequest req = new MockHttpServletRequest();
        req.setRemoteAddr("198.51.100.50");
        req.addHeader("X-Forwarded-For", "203.0.113.195, 10.0.0.1");

        String resolved = controller.resolveClientIp(req);
        assertEquals("198.51.100.50", resolved, "Must ignore X-Forwarded-For when peer connection is untrusted");
    }

    @Test
    void trustedProxyPeelsHopsAndExtractsTrueClientIp() {
        ReflectionTestUtils.setField(controller, "trustRenderProxy", false);
        ReflectionTestUtils.setField(controller, "trustedProxiesConfig", "10.0.0.1, 10.0.0.2");

        MockHttpServletRequest req = new MockHttpServletRequest();
        req.setRemoteAddr("10.0.0.1"); // Peer is trusted proxy
        req.addHeader("X-Forwarded-For", "198.51.100.77, 10.0.0.2");

        String resolved = controller.resolveClientIp(req);
        assertEquals("198.51.100.77", resolved, "Must peel trusted proxy hops and extract the first untrusted client IP");
    }

    @Test
    void malformedForwardingHeaderFallsBackSafelyToRemoteAddr() {
        ReflectionTestUtils.setField(controller, "trustRenderProxy", true);

        MockHttpServletRequest req = new MockHttpServletRequest();
        req.setRemoteAddr("10.0.0.1");
        req.addHeader("X-Forwarded-For", "malformed-ip-text; SELECT * FROM users;");

        String resolved = controller.resolveClientIp(req);
        assertEquals("10.0.0.1", resolved, "Malformed header must safely fall back to peer address");
    }

    @Test
    void validAdminKeyReturnsAdminRoleWithoutSecretEcho() {
        MockHttpServletRequest req = new MockHttpServletRequest();
        req.setRemoteAddr("127.0.0.1");

        ResponseEntity<AuthVerifyResponse> res = controller.verifyKey(new AuthVerifyRequest("admin-secret-test"), req);
        assertEquals(HttpStatus.OK, res.getStatusCode());
        assertNotNull(res.getBody());
        assertTrue(res.getBody().authenticated());
        assertEquals("admin", res.getBody().role());
        assertFalse(res.getBody().message().contains("admin-secret-test"), "Secret must never be echoed in response body");
    }
}
