package com.edusec.backend.storage;

import com.edusec.backend.model.AdminSession;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest
class AdminSessionRepositoryTest {

    @Autowired
    private AdminSessionRepository sessionRepository;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    private static final Instant BASE_TIME = Instant.parse("2026-12-02T10:00:00.000Z");

    @BeforeEach
    @AfterEach
    void cleanSessions() {
        jdbcTemplate.execute("DELETE FROM admin_sessions;");
    }

    @Test
    void createsSessionWithSha256HashedTokensOnly() {
        String rawSession = "raw-session-token-secret-xyz";
        String rawCsrf = "raw-csrf-token-secret-abc";

        AdminSession created = sessionRepository.createSession(
            "soc_admin",
            rawSession,
            rawCsrf,
            BASE_TIME,
            BASE_TIME.plus(Duration.ofHours(8))
        );

        assertNotNull(created.id());
        assertEquals("soc_admin", created.username());
        assertEquals(AdminSessionRepository.sha256Hex(rawSession), created.tokenHash());
        assertEquals(AdminSessionRepository.sha256Hex(rawCsrf), created.csrfTokenHash());
        assertNotEquals(rawSession, created.tokenHash());
        assertNotEquals(rawCsrf, created.csrfTokenHash());

        Map<String, Object> rawRow = jdbcTemplate.queryForMap(
            "SELECT * FROM admin_sessions WHERE id = ?",
            created.id()
        );
        assertEquals(created.tokenHash(), rawRow.get("token_hash"));
        assertEquals(created.csrfTokenHash(), rawRow.get("csrf_token_hash"));
        assertFalse(rawRow.toString().contains(rawSession), "Raw session token must never be persisted");
        assertFalse(rawRow.toString().contains(rawCsrf), "Raw CSRF token must never be persisted");
    }

    @Test
    void enforcesUniqueTokenHashConstraint() {
        String rawSession = "duplicate-raw-token";
        sessionRepository.createSession(
            "soc_admin",
            rawSession,
            "csrf-1",
            BASE_TIME,
            BASE_TIME.plus(Duration.ofHours(1))
        );

        assertThrows(RuntimeException.class, () ->
            sessionRepository.createSession(
                "soc_admin",
                rawSession,
                "csrf-2",
                BASE_TIME,
                BASE_TIME.plus(Duration.ofHours(1))
            )
        );
    }

    @Test
    void findActiveEnforcesExpiryAndIdleTimeout() {
        String rawSession = "active-session-token";
        sessionRepository.createSession(
            "soc_admin",
            rawSession,
            "csrf-token",
            BASE_TIME,
            BASE_TIME.plus(Duration.ofHours(8))
        );

        Duration idleTimeout = Duration.ofMinutes(30);

        // Active within idle and absolute limits
        Optional<AdminSession> withinIdle = sessionRepository.findActiveByRawToken(
            rawSession,
            BASE_TIME.plus(Duration.ofMinutes(20)),
            idleTimeout
        );
        assertTrue(withinIdle.isPresent());

        // Rejected after idle timeout (> 30m since last_seen_at)
        Optional<AdminSession> idleExpired = sessionRepository.findActiveByRawToken(
            rawSession,
            BASE_TIME.plus(Duration.ofMinutes(31)),
            idleTimeout
        );
        assertTrue(idleExpired.isEmpty());

        // Rejected after absolute expiration (>= 8h)
        Optional<AdminSession> absExpired = sessionRepository.findActiveByRawToken(
            rawSession,
            BASE_TIME.plus(Duration.ofHours(8)),
            Duration.ofHours(12)
        );
        assertTrue(absExpired.isEmpty());

        // Wrong token rejected
        assertTrue(sessionRepository.findActiveByRawToken("wrong-token", BASE_TIME, idleTimeout).isEmpty());
    }

    @Test
    void touchLastSeenIsThrottledToSixtySeconds() {
        String rawSession = "throttled-session-token";
        AdminSession created = sessionRepository.createSession(
            "soc_admin",
            rawSession,
            "csrf-token",
            BASE_TIME,
            BASE_TIME.plus(Duration.ofHours(8))
        );

        // Within 60s -> skipped
        assertFalse(sessionRepository.touchLastSeenIfStale(
            created.id(),
            BASE_TIME.plusSeconds(30),
            AdminSessionRepository.DEFAULT_TOUCH_THROTTLE
        ));
        assertFalse(sessionRepository.touchLastSeenIfStale(
            created.id(),
            BASE_TIME.plusSeconds(59),
            AdminSessionRepository.DEFAULT_TOUCH_THROTTLE
        ));
        assertEquals(BASE_TIME, sessionRepository.findById(created.id()).orElseThrow().lastSeenAt());

        // At 60s -> updated
        Instant atSixty = BASE_TIME.plusSeconds(60);
        assertTrue(sessionRepository.touchLastSeenIfStale(
            created.id(),
            atSixty,
            AdminSessionRepository.DEFAULT_TOUCH_THROTTLE
        ));
        assertEquals(atSixty, sessionRepository.findById(created.id()).orElseThrow().lastSeenAt());

        // Subsequent update 10s later -> skipped again
        assertFalse(sessionRepository.touchLastSeenIfStale(
            created.id(),
            atSixty.plusSeconds(10),
            AdminSessionRepository.DEFAULT_TOUCH_THROTTLE
        ));
    }

    @Test
    void revocationAndCleanupBehaveCorrectly() {
        String activeToken = "keep-active-token";
        String revokedToken = "revoke-me-token";
        String expiredToken = "expired-token";

        AdminSession active = sessionRepository.createSession(
            "soc_admin",
            activeToken,
            "csrf-1",
            BASE_TIME,
            BASE_TIME.plus(Duration.ofHours(8))
        );
        AdminSession toRevoke = sessionRepository.createSession(
            "soc_admin",
            revokedToken,
            "csrf-2",
            BASE_TIME,
            BASE_TIME.plus(Duration.ofHours(8))
        );
        AdminSession expired = sessionRepository.createSession(
            "soc_admin",
            expiredToken,
            "csrf-3",
            BASE_TIME.minus(Duration.ofHours(10)),
            BASE_TIME.minus(Duration.ofHours(2))
        );

        // Revoke session
        assertTrue(sessionRepository.revokeByRawToken(revokedToken, BASE_TIME.plus(Duration.ofMinutes(5))));
        // Second revoke returns false (already revoked)
        assertFalse(sessionRepository.revokeById(toRevoke.id(), BASE_TIME.plus(Duration.ofMinutes(6))));
        // Revoked session is no longer active and cannot be touched
        assertTrue(sessionRepository.findActiveByRawToken(revokedToken, BASE_TIME.plus(Duration.ofMinutes(6)), Duration.ofMinutes(30)).isEmpty());
        assertFalse(sessionRepository.touchLastSeenIfStale(toRevoke.id(), BASE_TIME.plus(Duration.ofMinutes(10)), Duration.ZERO));

        // Cleanup before BASE_TIME + 1h removes expired (expires_at < cutoff) and revoked (revoked_at < cutoff)
        int deleted = sessionRepository.deleteExpiredOrRevokedBefore(BASE_TIME.plus(Duration.ofHours(1)));
        assertEquals(2, deleted);
        assertTrue(sessionRepository.findById(active.id()).isPresent());
        assertTrue(sessionRepository.findById(toRevoke.id()).isEmpty());
        assertTrue(sessionRepository.findById(expired.id()).isEmpty());
    }

    @Test
    void zeroAndNegativeIdleTimeoutsAreRejectedAcrossModelAndRepository() {
        String rawSession = "idle-validation-token";
        AdminSession created = sessionRepository.createSession(
            "soc_admin",
            rawSession,
            "csrf-token",
            BASE_TIME,
            BASE_TIME.plus(Duration.ofHours(8))
        );
        AdminSession revoked = new AdminSession(
            created.id(),
            created.username(),
            created.tokenHash(),
            created.csrfTokenHash(),
            created.createdAt(),
            created.lastSeenAt(),
            created.expiresAt(),
            BASE_TIME.plus(Duration.ofMinutes(1))
        );

        for (Duration invalidTimeout : new Duration[] { Duration.ZERO, Duration.ofSeconds(-1), Duration.ofMinutes(-30) }) {
            assertThrows(IllegalArgumentException.class, () -> created.isIdleExpired(BASE_TIME, invalidTimeout));
            assertThrows(IllegalArgumentException.class, () -> created.isActive(BASE_TIME, invalidTimeout));
            // Must validate even if session is already revoked (no short-circuit bypass)
            assertThrows(IllegalArgumentException.class, () -> revoked.isActive(BASE_TIME, invalidTimeout));
            assertThrows(
                IllegalArgumentException.class,
                () -> sessionRepository.findActiveByRawToken(rawSession, BASE_TIME, invalidTimeout)
            );
            assertThrows(
                IllegalArgumentException.class,
                () -> sessionRepository.findActiveByTokenHash(created.tokenHash(), BASE_TIME, invalidTimeout)
            );
        }
    }

    @Test
    void nullIdleTimeoutDisablesIdleCheckWhilePreservingAbsoluteExpiryAndRevocation() {
        String rawSession = "null-idle-token";
        AdminSession created = sessionRepository.createSession(
            "soc_admin",
            rawSession,
            "csrf-token",
            BASE_TIME,
            BASE_TIME.plus(Duration.ofHours(8))
        );

        Instant sixHoursLater = BASE_TIME.plus(Duration.ofHours(6));
        assertFalse(created.isIdleExpired(sixHoursLater, null));
        assertTrue(created.isActive(sixHoursLater, null));

        // Remains active after 6 hours without touches when idleTimeout is explicitly null
        Optional<AdminSession> found = sessionRepository.findActiveByRawToken(rawSession, sixHoursLater, null);
        assertTrue(found.isPresent());
        assertTrue(sessionRepository.findActiveByTokenHash(created.tokenHash(), sixHoursLater, null).isPresent());

        // Still rejects past absolute expiration even when idleTimeout is null
        Instant atExpiry = BASE_TIME.plus(Duration.ofHours(8));
        assertFalse(created.isActive(atExpiry, null));
        assertTrue(sessionRepository.findActiveByRawToken(rawSession, atExpiry, null).isEmpty());

        // Still rejects revoked session even when idleTimeout is null
        assertTrue(sessionRepository.revokeById(created.id(), BASE_TIME.plus(Duration.ofMinutes(5))));
        assertTrue(sessionRepository.findActiveByRawToken(rawSession, sixHoursLater, null).isEmpty());
    }
}
