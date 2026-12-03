package com.edusec.backend.model;

import java.time.Duration;
import java.time.Instant;

/**
 * Immutable domain model representing a server-side administrator session.
 * Persists only SHA-256 digests of the session and CSRF tokens.
 */
public record AdminSession(
    String id,
    String username,
    String tokenHash,
    String csrfTokenHash,
    Instant createdAt,
    Instant lastSeenAt,
    Instant expiresAt,
    Instant revokedAt
) {
    public boolean isRevoked() {
        return revokedAt != null;
    }

    public boolean isExpired(Instant now) {
        if (now == null || expiresAt == null) {
            return true;
        }
        return !expiresAt.isAfter(now);
    }

    public static void validateIdleTimeout(Duration idleTimeout) {
        if (idleTimeout != null && (idleTimeout.isZero() || idleTimeout.isNegative())) {
            throw new IllegalArgumentException("idleTimeout must be positive when non-null");
        }
    }

    public boolean isIdleExpired(Instant now, Duration idleTimeout) {
        validateIdleTimeout(idleTimeout);
        if (idleTimeout == null) {
            return false;
        }
        if (now == null || lastSeenAt == null) {
            return true;
        }
        return lastSeenAt.plus(idleTimeout).isBefore(now);
    }

    public boolean isActive(Instant now, Duration idleTimeout) {
        validateIdleTimeout(idleTimeout);
        return !isRevoked() && !isExpired(now) && !isIdleExpired(now, idleTimeout);
    }
}
