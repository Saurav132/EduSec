package com.edusec.backend;

import com.edusec.backend.auth.AuthService;
import com.edusec.backend.auth.SecurityAuthInterceptor;
import com.edusec.backend.model.AdminSession;
import com.edusec.backend.storage.AdminSessionRepository;
import com.edusec.backend.util.DateTimeUtil;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.head;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = {
    "edusec.auth.enabled=true",
    "edusec.auth.admin.username=soc_admin",
    // BCrypt hash for "TestAdminPass!2026"
    "edusec.auth.admin.password-hash=$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy",
    "edusec.auth.ingest-key=test-ingest-secret-67890",
    "edusec.auth.trusted-origins=https://edusec.sauravdhapola17.workers.dev,http://localhost:5173",
    "edusec.auth.csrf-secret=test-csrf-hmac-secret",
    "edusec.security.proxy.require-secret=true",
    "edusec.security.proxy.secret=test-worker-proxy-secret-999"
})
class AuthenticationIntegrationTest {

    private static final String ADMIN_USERNAME = "soc_admin";
    private static final String ADMIN_PASSWORD_RAW = "TestAdminPass!2026";
    private static final String PROXY_SECRET = "test-worker-proxy-secret-999";
    private static final String INGEST_KEY = "test-ingest-secret-67890";
    private static final String TRUSTED_ORIGIN = "https://edusec.sauravdhapola17.workers.dev";
    private static final String COOKIE_NAME = AuthService.PRODUCTION_COOKIE_NAME;

    // Pre-generate deterministic valid BCrypt hash dynamically matched in @TestPropertySource?
    // Wait: update password hash via DynamicPropertySource? No, let's verify hash below!
    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private AdminSessionRepository sessionRepository;

    @Autowired
    private com.edusec.backend.auth.AuthProperties authProperties;

    @Autowired
    private com.edusec.backend.auth.RateLimiter rateLimiter;

    private static final AtomicInteger IP_SEQ = new AtomicInteger(10);

    @BeforeEach
    void cleanDatabase() {
        jdbcTemplate.execute("DELETE FROM admin_sessions;");
        jdbcTemplate.execute("DELETE FROM incident_timeline;");
        jdbcTemplate.execute("DELETE FROM incident_notes;");
        jdbcTemplate.execute("DELETE FROM incident_alerts;");
        jdbcTemplate.execute("DELETE FROM incidents;");
        jdbcTemplate.execute("DELETE FROM alerts;");
        jdbcTemplate.execute("DELETE FROM security_events;");
        // Ensure a known valid BCrypt hash for ADMIN_PASSWORD_RAW
        authProperties.getAdmin().setPasswordHash(new BCryptPasswordEncoder(4).encode(ADMIN_PASSWORD_RAW));
    }

    private String nextClientIp() {
        int n = IP_SEQ.incrementAndGet();
        return "203.0." + ((n / 250) % 250) + "." + ((n % 250) + 1);
    }

    private record SessionContext(Cookie cookie, String csrfToken, String rawSessionToken, String sessionId) {}

    private SessionContext performAdminLogin() throws Exception {
        String loginBody = objectMapper.writeValueAsString(Map.of(
            "username", ADMIN_USERNAME,
            "password", ADMIN_PASSWORD_RAW
        ));

        MvcResult result = mockMvc.perform(post("/api/v1/auth/login")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header(HttpHeaders.ORIGIN, TRUSTED_ORIGIN)
                .header("CF-Connecting-IP", nextClientIp())
                .contentType(MediaType.APPLICATION_JSON)
                .content(loginBody))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.authenticated", is(true)))
            .andExpect(jsonPath("$.username", is(ADMIN_USERNAME)))
            .andExpect(jsonPath("$.role", is("admin")))
            .andExpect(jsonPath("$.csrf_token").isString())
            .andExpect(jsonPath("$.expires_at").isString())
            .andExpect(jsonPath("$.token_hash").doesNotExist())
            .andExpect(jsonPath("$.session_token").doesNotExist())
            .andReturn();

        String setCookie = result.getResponse().getHeader(HttpHeaders.SET_COOKIE);
        assertNotNull(setCookie);
        assertTrue(setCookie.startsWith(COOKIE_NAME + "="));
        assertTrue(setCookie.contains("HttpOnly"));
        assertTrue(setCookie.contains("Secure"));
        assertTrue(setCookie.contains("SameSite=Lax"));
        assertTrue(setCookie.contains("Path=/"));
        assertFalse(setCookie.contains("Domain="));

        String rawSessionToken = setCookie.substring((COOKIE_NAME + "=").length()).split(";", 2)[0];
        JsonNode json = objectMapper.readTree(result.getResponse().getContentAsString());
        String csrfToken = json.get("csrf_token").asString();
        assertFalse(json.toString().contains(rawSessionToken), "Raw session token must never appear in JSON");

        String tokenHash = AdminSessionRepository.sha256Hex(rawSessionToken);
        AdminSession persisted = sessionRepository.findActiveByTokenHash(tokenHash, Instant.now(), Duration.ofMinutes(30))
            .orElseThrow();
        assertNotNull(persisted.id());

        return new SessionContext(new Cookie(COOKIE_NAME, rawSessionToken), csrfToken, rawSessionToken, persisted.id());
    }

    // ==========================================
    // 1. HEALTH & DIRECT PROXY BOUNDARY
    // ==========================================

    @Test
    void publicHealthEndpointRemainsAccessibleAndMinimalWithoutAuthOrProxySecret() throws Exception {
        mockMvc.perform(get("/api/v1/health"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status", is("healthy")))
            .andExpect(jsonPath("$.app_name", is("EduSec")))
            .andExpect(jsonPath("$.database.ready", is(true)));
    }

    @Test
    void directRequestsWithoutValidProxySecretAreRejectedWith403() throws Exception {
        // Missing proxy secret
        mockMvc.perform(post("/api/v1/auth/login")
                .header(HttpHeaders.ORIGIN, TRUSTED_ORIGIN)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"soc_admin\",\"password\":\"TestAdminPass!2026\"}"))
            .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/events"))
            .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/incidents"))
            .andExpect(status().isForbidden());

        // Invalid proxy secret
        mockMvc.perform(get("/api/v1/auth/me")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, "wrong-proxy-secret"))
            .andExpect(status().isForbidden());
    }

    // ==========================================
    // 2. LOGIN, CREDENTIALS, RATE LIMIT, /ME, LOGOUT
    // ==========================================

    @Test
    void incorrectUsernameOrPasswordReturnsGeneric401AndTriggersRateLimit() throws Exception {
        String attackerIp = "198.51.100.201";
        String wrongUser = "{\"username\":\"wrong_admin\",\"password\":\"TestAdminPass!2026\"}";
        String wrongPass = "{\"username\":\"soc_admin\",\"password\":\"wrong\"}";

        MvcResult r1 = mockMvc.perform(post("/api/v1/auth/login")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header(HttpHeaders.ORIGIN, TRUSTED_ORIGIN)
                .header("CF-Connecting-IP", attackerIp)
                .contentType(MediaType.APPLICATION_JSON)
                .content(wrongUser))
            .andExpect(status().isUnauthorized())
            .andReturn();

        MvcResult r2 = mockMvc.perform(post("/api/v1/auth/login")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header(HttpHeaders.ORIGIN, TRUSTED_ORIGIN)
                .header("CF-Connecting-IP", attackerIp)
                .contentType(MediaType.APPLICATION_JSON)
                .content(wrongPass))
            .andExpect(status().isUnauthorized())
            .andReturn();

        // Identical generic error message for both username and password failures
        assertEquals(r1.getResponse().getContentAsString(), r2.getResponse().getContentAsString());

        // Exhaust remaining 3 attempts (total 5) then verify 6th is 429
        for (int i = 3; i <= 5; i++) {
            mockMvc.perform(post("/api/v1/auth/login")
                    .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                    .header(HttpHeaders.ORIGIN, TRUSTED_ORIGIN)
                    .header("CF-Connecting-IP", attackerIp)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(wrongPass))
                .andExpect(status().isUnauthorized());
        }

        mockMvc.perform(post("/api/v1/auth/login")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header(HttpHeaders.ORIGIN, TRUSTED_ORIGIN)
                .header("CF-Connecting-IP", attackerIp)
                .contentType(MediaType.APPLICATION_JSON)
                .content(wrongPass))
            .andExpect(status().isTooManyRequests())
            .andExpect(header().exists("Retry-After"));
    }

    @Test
    void loginPersistsHashedSessionOnlyAndMeRestoresSessionWithoutLeakingHashes() throws Exception {
        SessionContext ctx = performAdminLogin();

        Map<String, Object> dbRow = jdbcTemplate.queryForMap("SELECT * FROM admin_sessions WHERE id = ?", ctx.sessionId());
        assertEquals(AdminSessionRepository.sha256Hex(ctx.rawSessionToken()), dbRow.get("token_hash"));
        assertEquals(AdminSessionRepository.sha256Hex(ctx.csrfToken()), dbRow.get("csrf_token_hash"));
        assertFalse(dbRow.toString().contains(ctx.rawSessionToken()));
        assertFalse(dbRow.toString().contains(ctx.csrfToken()));

        // /auth/me validates cookie and returns same usable CSRF token
        mockMvc.perform(get("/api/v1/auth/me")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .cookie(ctx.cookie()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.authenticated", is(true)))
            .andExpect(jsonPath("$.username", is(ADMIN_USERNAME)))
            .andExpect(jsonPath("$.role", is("admin")))
            .andExpect(jsonPath("$.csrf_token", is(ctx.csrfToken())))
            .andExpect(jsonPath("$.token_hash").doesNotExist());
    }

    @Test
    void logoutRequiresCsrfRevokesSessionAndClearsCookie() throws Exception {
        SessionContext ctx = performAdminLogin();

        // Logout without CSRF -> 403
        mockMvc.perform(post("/api/v1/auth/logout")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header(HttpHeaders.ORIGIN, TRUSTED_ORIGIN)
                .cookie(ctx.cookie()))
            .andExpect(status().isForbidden());

        // Session still active
        mockMvc.perform(get("/api/v1/auth/me")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .cookie(ctx.cookie()))
            .andExpect(status().isOk());

        // Logout with CSRF and trusted Origin -> 200 and clears cookie
        MvcResult logoutResult = mockMvc.perform(post("/api/v1/auth/logout")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header(HttpHeaders.ORIGIN, TRUSTED_ORIGIN)
                .header(SecurityAuthInterceptor.HEADER_CSRF_TOKEN, ctx.csrfToken())
                .cookie(ctx.cookie()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.authenticated", is(false)))
            .andReturn();

        String clearedCookie = logoutResult.getResponse().getHeader(HttpHeaders.SET_COOKIE);
        assertNotNull(clearedCookie);
        assertTrue(clearedCookie.startsWith(COOKIE_NAME + "=;"));
        assertTrue(clearedCookie.contains("Max-Age=0"));
        assertTrue(clearedCookie.contains("HttpOnly"));
        assertTrue(clearedCookie.contains("Secure"));
        assertTrue(clearedCookie.contains("SameSite=Lax"));
        assertTrue(clearedCookie.contains("Path=/"));

        // Revoked session is permanently invalid
        mockMvc.perform(get("/api/v1/auth/me")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .cookie(ctx.cookie()))
            .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/v1/incidents")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .cookie(ctx.cookie()))
            .andExpect(status().isUnauthorized());
    }

    // ==========================================
    // 3. EXPIRY & THROTTLED LAST_SEEN_AT
    // ==========================================

    @Test
    void missingInvalidExpiredAndIdleExpiredSessionsRejectedWith401() throws Exception {
        // Missing cookie
        mockMvc.perform(get("/api/v1/auth/me")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET))
            .andExpect(status().isUnauthorized());

        // Unknown cookie
        mockMvc.perform(get("/api/v1/auth/me")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .cookie(new Cookie(COOKIE_NAME, "forged-unknown-session-token")))
            .andExpect(status().isUnauthorized());

        // Idle expired (> 30m)
        SessionContext idleCtx = performAdminLogin();
        String staleLastSeen = DateTimeUtil.toFixedUtcIsoString(Instant.now().minus(Duration.ofMinutes(35)));
        jdbcTemplate.update("UPDATE admin_sessions SET last_seen_at = ? WHERE id = ?", staleLastSeen, idleCtx.sessionId());
        mockMvc.perform(get("/api/v1/auth/me")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .cookie(idleCtx.cookie()))
            .andExpect(status().isUnauthorized());

        // Absolute expired (> 8h)
        SessionContext absCtx = performAdminLogin();
        String pastExpiry = DateTimeUtil.toFixedUtcIsoString(Instant.now().minus(Duration.ofSeconds(5)));
        jdbcTemplate.update("UPDATE admin_sessions SET expires_at = ? WHERE id = ?", pastExpiry, absCtx.sessionId());
        mockMvc.perform(get("/api/v1/auth/me")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .cookie(absCtx.cookie()))
            .andExpect(status().isUnauthorized());
    }

    @Test
    void lastSeenUpdateIsThrottledToSixtySeconds() throws Exception {
        SessionContext ctx = performAdminLogin();
        String initialLastSeen = jdbcTemplate.queryForObject(
            "SELECT last_seen_at FROM admin_sessions WHERE id = ?",
            String.class,
            ctx.sessionId()
        );

        // Request within 60s window must not rewrite last_seen_at
        mockMvc.perform(get("/api/v1/incidents")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .cookie(ctx.cookie()))
            .andExpect(status().isOk());

        String afterImmediateRead = jdbcTemplate.queryForObject(
            "SELECT last_seen_at FROM admin_sessions WHERE id = ?",
            String.class,
            ctx.sessionId()
        );
        assertEquals(initialLastSeen, afterImmediateRead);

        // Backdate last_seen_at by 90s -> next authenticated request updates it
        String ninetySecAgo = DateTimeUtil.toFixedUtcIsoString(Instant.now().minusSeconds(90));
        jdbcTemplate.update("UPDATE admin_sessions SET last_seen_at = ? WHERE id = ?", ninetySecAgo, ctx.sessionId());

        mockMvc.perform(get("/api/v1/incidents")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .cookie(ctx.cookie()))
            .andExpect(status().isOk());

        String refreshedLastSeen = jdbcTemplate.queryForObject(
            "SELECT last_seen_at FROM admin_sessions WHERE id = ?",
            String.class,
            ctx.sessionId()
        );
        assertTrue(DateTimeUtil.parseToUtc(refreshedLastSeen).isAfter(DateTimeUtil.parseToUtc(ninetySecAgo)));
    }

    // ==========================================
    // 4. CSRF, ORIGIN/REFERER & DEFAULT DENY POLICY
    // ==========================================

    @Test
    void siemReadEndpointsDenyUnauthenticatedAndPermitAuthenticatedSessionWithoutCsrf() throws Exception {
        mockMvc.perform(get("/api/v1/events")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET))
            .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/v1/alerts")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET))
            .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/v1/incidents")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET))
            .andExpect(status().isUnauthorized());

        SessionContext ctx = performAdminLogin();
        mockMvc.perform(get("/api/v1/events")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .cookie(ctx.cookie()))
            .andExpect(status().isOk());
        mockMvc.perform(head("/api/v1/alerts")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .cookie(ctx.cookie()))
            .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/incidents")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .cookie(ctx.cookie()))
            .andExpect(status().isOk());
    }

    @Test
    void csrfAndOriginChecksProtectStateChangingAdminEndpoints() throws Exception {
        SessionContext ctx = performAdminLogin();
        String incidentPayload = """
            {
                "title": "CSRF Verified Incident",
                "description": "Investigating brute force campaign across lab hosts",
                "severity": "critical",
                "status": "open"
            }
        """;

        // Missing Origin & Referer -> 403
        mockMvc.perform(post("/api/v1/incidents")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header(SecurityAuthInterceptor.HEADER_CSRF_TOKEN, ctx.csrfToken())
                .cookie(ctx.cookie())
                .contentType(MediaType.APPLICATION_JSON)
                .content(incidentPayload))
            .andExpect(status().isForbidden());

        // Untrusted Origin -> 403
        mockMvc.perform(post("/api/v1/incidents")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header(HttpHeaders.ORIGIN, "https://evil.example.org")
                .header(SecurityAuthInterceptor.HEADER_CSRF_TOKEN, ctx.csrfToken())
                .cookie(ctx.cookie())
                .contentType(MediaType.APPLICATION_JSON)
                .content(incidentPayload))
            .andExpect(status().isForbidden());

        // Invalid Origin on login -> 403
        mockMvc.perform(post("/api/v1/auth/login")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header(HttpHeaders.ORIGIN, "https://evil.example.org")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"soc_admin\",\"password\":\"TestAdminPass!2026\"}"))
            .andExpect(status().isForbidden());

        // Missing CSRF token -> 403
        mockMvc.perform(post("/api/v1/incidents")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header(HttpHeaders.ORIGIN, TRUSTED_ORIGIN)
                .cookie(ctx.cookie())
                .contentType(MediaType.APPLICATION_JSON)
                .content(incidentPayload))
            .andExpect(status().isForbidden());

        // Invalid CSRF token -> 403
        mockMvc.perform(post("/api/v1/incidents")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header(HttpHeaders.ORIGIN, TRUSTED_ORIGIN)
                .header(SecurityAuthInterceptor.HEADER_CSRF_TOKEN, "wrong-csrf-token")
                .cookie(ctx.cookie())
                .contentType(MediaType.APPLICATION_JSON)
                .content(incidentPayload))
            .andExpect(status().isForbidden());

        // Valid Referer fallback (when Origin absent) + valid CSRF -> 201 Created
        mockMvc.perform(post("/api/v1/incidents")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header(HttpHeaders.REFERER, TRUSTED_ORIGIN + "/incidents")
                .header(SecurityAuthInterceptor.HEADER_CSRF_TOKEN, ctx.csrfToken())
                .cookie(ctx.cookie())
                .contentType(MediaType.APPLICATION_JSON)
                .content(incidentPayload))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.title", is("CSRF Verified Incident")));

        // Detection trigger with session + CSRF + Origin -> 200 OK
        mockMvc.perform(post("/api/v1/detections/run")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header(HttpHeaders.ORIGIN, TRUSTED_ORIGIN)
                .header(SecurityAuthInterceptor.HEADER_CSRF_TOKEN, ctx.csrfToken())
                .cookie(ctx.cookie()))
            .andExpect(status().isOk());
    }

    // ==========================================
    // 5. COLLECTOR INGEST KEY & IDEMPOTENCY & OBSOLETE KEY REJECTION
    // ==========================================

    @Test
    void collectorIngestKeyWorksForEventsWithIdempotencyAndIsRejectedEverywhereElse() throws Exception {
        String eventPayload = """
            {
                "id": "stage3-idem-evt-001",
                "event_type": "authentication",
                "timestamp": "2026-12-02T10:00:00Z",
                "source_ip": "198.51.100.99",
                "username": "alice",
                "outcome": "failure"
            }
        """;

        // 1. Collector ingestion (without Worker proxy secret) -> 201 Created
        mockMvc.perform(post("/api/v1/events")
                .header(SecurityAuthInterceptor.HEADER_INGEST_KEY, INGEST_KEY)
                .contentType(MediaType.APPLICATION_JSON)
                .content(eventPayload))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.id", is("stage3-idem-evt-001")));

        // 2. Identical duplicate -> 200 OK
        mockMvc.perform(post("/api/v1/events")
                .header(SecurityAuthInterceptor.HEADER_INGEST_KEY, INGEST_KEY)
                .contentType(MediaType.APPLICATION_JSON)
                .content(eventPayload))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.id", is("stage3-idem-evt-001")));

        // 3. Conflicting duplicate -> 409 Conflict
        String conflicting = eventPayload.replace("\"failure\"", "\"success\"");
        mockMvc.perform(post("/api/v1/events")
                .header(SecurityAuthInterceptor.HEADER_INGEST_KEY, INGEST_KEY)
                .contentType(MediaType.APPLICATION_JSON)
                .content(conflicting))
            .andExpect(status().isConflict());

        // 4. Invalid ingest key -> 401
        mockMvc.perform(post("/api/v1/events")
                .header(SecurityAuthInterceptor.HEADER_INGEST_KEY, "wrong-ingest-key")
                .contentType(MediaType.APPLICATION_JSON)
                .content(eventPayload))
            .andExpect(status().isUnauthorized());

        // 5. Collector ingest key rejected on GET and admin endpoints (403 even behind proxy)
        mockMvc.perform(get("/api/v1/events")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header(SecurityAuthInterceptor.HEADER_INGEST_KEY, INGEST_KEY))
            .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/alerts")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header(SecurityAuthInterceptor.HEADER_INGEST_KEY, INGEST_KEY))
            .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/incidents")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header(SecurityAuthInterceptor.HEADER_INGEST_KEY, INGEST_KEY))
            .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/auth/me")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header(SecurityAuthInterceptor.HEADER_INGEST_KEY, INGEST_KEY))
            .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/incidents")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header(SecurityAuthInterceptor.HEADER_INGEST_KEY, INGEST_KEY)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Bad\",\"description\":\"Should fail\",\"severity\":\"high\"}"))
            .andExpect(status().isForbidden());
    }

    @Test
    void adminCookieWithCsrfCanIngestEventsPreservingIdempotency() throws Exception {
        SessionContext ctx = performAdminLogin();
        String eventPayload = """
            {
                "id": "stage3-admin-evt-001",
                "event_type": "authentication",
                "timestamp": "2026-12-02T10:15:00Z",
                "source_ip": "198.51.100.77",
                "username": "bob",
                "outcome": "success"
            }
        """;

        // Missing CSRF -> 403
        mockMvc.perform(post("/api/v1/events")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header(HttpHeaders.ORIGIN, TRUSTED_ORIGIN)
                .cookie(ctx.cookie())
                .contentType(MediaType.APPLICATION_JSON)
                .content(eventPayload))
            .andExpect(status().isForbidden());

        // Valid cookie + CSRF + Origin -> 201 Created, then 200 OK
        mockMvc.perform(post("/api/v1/events")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header(HttpHeaders.ORIGIN, TRUSTED_ORIGIN)
                .header(SecurityAuthInterceptor.HEADER_CSRF_TOKEN, ctx.csrfToken())
                .cookie(ctx.cookie())
                .contentType(MediaType.APPLICATION_JSON)
                .content(eventPayload))
            .andExpect(status().isCreated());

        mockMvc.perform(post("/api/v1/events")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header(HttpHeaders.ORIGIN, TRUSTED_ORIGIN)
                .header(SecurityAuthInterceptor.HEADER_CSRF_TOKEN, ctx.csrfToken())
                .cookie(ctx.cookie())
                .contentType(MediaType.APPLICATION_JSON)
                .content(eventPayload))
            .andExpect(status().isOk());
    }

    @Test
    void legacyAdminApiKeysBearerTokensAndVerifyEndpointAreRejected() throws Exception {
        mockMvc.perform(get("/api/v1/incidents")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header("Authorization", "Bearer edusec-dev-admin-key"))
            .andExpect(status().isUnauthorized());

        mockMvc.perform(post("/api/v1/detections/run")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header("X-EduSec-Admin-Key", "edusec-dev-admin-key"))
            .andExpect(status().isUnauthorized());

        mockMvc.perform(post("/api/v1/incidents")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .header("X-EduSec-API-Key", "edusec-dev-admin-key")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Legacy\",\"description\":\"Blocked\",\"severity\":\"high\"}"))
            .andExpect(status().isUnauthorized());

        // Obsolete /api/v1/auth/verify endpoint is no longer public or present (fails auth -> 401)
        mockMvc.perform(post("/api/v1/auth/verify")
                .header(SecurityAuthInterceptor.HEADER_PROXY_SECRET, PROXY_SECRET)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"key\":\"edusec-dev-admin-key\"}"))
            .andExpect(status().isUnauthorized());
    }
}
