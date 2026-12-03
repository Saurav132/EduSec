package com.edusec.backend.storage;

import com.edusec.backend.exception.StorageException;
import com.edusec.backend.model.AdminSession;
import com.edusec.backend.util.DateTimeUtil;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Dual-database (PostgreSQL & SQLite) repository for server-side administrator sessions.
 * Stores and queries only SHA-256 token digests; never persists or logs raw tokens.
 */
@Repository
public class AdminSessionRepository {

    private static final Logger log = LoggerFactory.getLogger(AdminSessionRepository.class);

    public static final Duration DEFAULT_TOUCH_THROTTLE = Duration.ofSeconds(60);

    private final JdbcTemplate jdbcTemplate;
    private final RowMapper<AdminSession> rowMapper;

    public AdminSessionRepository(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
        this.rowMapper = this::mapRow;
    }

    /**
     * Computes lowercase SHA-256 hex digest of a raw token string.
     */
    public static String sha256Hex(String rawToken) {
        if (rawToken == null || rawToken.isEmpty()) {
            throw new IllegalArgumentException("Token must not be null or empty");
        }
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(rawToken.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 algorithm is unavailable", e);
        }
    }

    /**
     * Creates and persists a new administrator session, hashing raw tokens prior to storage.
     */
    public AdminSession createSession(
        String username,
        String rawSessionToken,
        String rawCsrfToken,
        Instant createdAt,
        Instant expiresAt
    ) {
        if (username == null || username.isBlank()) {
            throw new IllegalArgumentException("username must not be blank");
        }
        if (createdAt == null || expiresAt == null) {
            throw new IllegalArgumentException("createdAt and expiresAt are required");
        }

        String id = UUID.randomUUID().toString();
        String tokenHash = sha256Hex(rawSessionToken);
        String csrfTokenHash = sha256Hex(rawCsrfToken);
        Instant normalizedCreatedAt = createdAt.truncatedTo(ChronoUnit.MILLIS);
        Instant normalizedExpiresAt = expiresAt.truncatedTo(ChronoUnit.MILLIS);

        AdminSession session = new AdminSession(
            id,
            username.trim(),
            tokenHash,
            csrfTokenHash,
            normalizedCreatedAt,
            normalizedCreatedAt,
            normalizedExpiresAt,
            null
        );

        String sql = """
            INSERT INTO admin_sessions (
                id, username, token_hash, csrf_token_hash, created_at, last_seen_at, expires_at, revoked_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL);
        """;

        try {
            jdbcTemplate.update(
                sql,
                session.id(),
                session.username(),
                session.tokenHash(),
                session.csrfTokenHash(),
                DateTimeUtil.toFixedUtcIsoString(session.createdAt()),
                DateTimeUtil.toFixedUtcIsoString(session.lastSeenAt()),
                DateTimeUtil.toFixedUtcIsoString(session.expiresAt())
            );
            return session;
        } catch (DataAccessException e) {
            log.error("Failed to persist admin session id {}: {}", session.id(), e.getMessage());
            throw new StorageException("Failed to persist administrator session", e);
        }
    }

    public Optional<AdminSession> findById(String sessionId) {
        if (sessionId == null || sessionId.isBlank()) {
            return Optional.empty();
        }
        String sql = """
            SELECT id, username, token_hash, csrf_token_hash, created_at, last_seen_at, expires_at, revoked_at
            FROM admin_sessions
            WHERE id = ?;
        """;
        try {
            List<AdminSession> results = jdbcTemplate.query(sql, rowMapper, sessionId.trim());
            return results.isEmpty() ? Optional.empty() : Optional.of(results.get(0));
        } catch (DataAccessException e) {
            log.error("Failed to fetch admin session {}: {}", sessionId, e.getMessage());
            throw new StorageException("Failed to fetch administrator session", e);
        }
    }

    /**
     * Looks up an active (non-revoked, non-expired, non-idle-expired) session by raw session token.
     */
    public Optional<AdminSession> findActiveByRawToken(
        String rawSessionToken,
        Instant now,
        Duration idleTimeout
    ) {
        AdminSession.validateIdleTimeout(idleTimeout);
        if (rawSessionToken == null || rawSessionToken.isEmpty() || now == null) {
            return Optional.empty();
        }
        return findActiveByTokenHash(sha256Hex(rawSessionToken), now, idleTimeout);
    }

    public Optional<AdminSession> findActiveByTokenHash(
        String tokenHash,
        Instant now,
        Duration idleTimeout
    ) {
        AdminSession.validateIdleTimeout(idleTimeout);
        if (tokenHash == null || tokenHash.isBlank() || now == null) {
            return Optional.empty();
        }
        Instant normalizedNow = now.truncatedTo(ChronoUnit.MILLIS);
        String nowStr = DateTimeUtil.toFixedUtcIsoString(normalizedNow);

        StringBuilder sql = new StringBuilder("""
            SELECT id, username, token_hash, csrf_token_hash, created_at, last_seen_at, expires_at, revoked_at
            FROM admin_sessions
            WHERE token_hash = ?
              AND revoked_at IS NULL
              AND expires_at > ?
        """);

        Object[] params;
        if (idleTimeout != null) {
            Instant idleCutoff = normalizedNow.minus(idleTimeout);
            sql.append(" AND last_seen_at >= ?");
            params = new Object[] { tokenHash, nowStr, DateTimeUtil.toFixedUtcIsoString(idleCutoff) };
        } else {
            params = new Object[] { tokenHash, nowStr };
        }

        try {
            List<AdminSession> results = jdbcTemplate.query(sql.toString(), rowMapper, params);
            if (results.isEmpty()) {
                return Optional.empty();
            }
            AdminSession session = results.get(0);
            return session.isActive(normalizedNow, idleTimeout) ? Optional.of(session) : Optional.empty();
        } catch (DataAccessException e) {
            log.error("Failed to look up active admin session: {}", e.getMessage());
            throw new StorageException("Failed to look up administrator session", e);
        }
    }

    /**
     * Updates last_seen_at at most once per throttle window (default 60 seconds)
     * to prevent excessive writes during periodic dashboard polling.
     */
    public boolean touchLastSeenIfStale(String sessionId, Instant now, Duration throttleWindow) {
        if (sessionId == null || sessionId.isBlank() || now == null) {
            return false;
        }
        Duration effectiveThrottle =
            (throttleWindow != null && !throttleWindow.isNegative()) ? throttleWindow : DEFAULT_TOUCH_THROTTLE;

        Instant normalizedNow = now.truncatedTo(ChronoUnit.MILLIS);
        String nowStr = DateTimeUtil.toFixedUtcIsoString(normalizedNow);
        String staleCutoffStr = DateTimeUtil.toFixedUtcIsoString(normalizedNow.minus(effectiveThrottle));

        String sql = """
            UPDATE admin_sessions
               SET last_seen_at = ?
             WHERE id = ?
               AND revoked_at IS NULL
               AND expires_at > ?
               AND last_seen_at <= ?;
        """;

        try {
            int updated = jdbcTemplate.update(sql, nowStr, sessionId.trim(), nowStr, staleCutoffStr);
            return updated > 0;
        } catch (DataAccessException e) {
            log.error("Failed to update last_seen_at for session {}: {}", sessionId, e.getMessage());
            throw new StorageException("Failed to update administrator session activity", e);
        }
    }

    public boolean revokeById(String sessionId, Instant revokedAt) {
        if (sessionId == null || sessionId.isBlank() || revokedAt == null) {
            return false;
        }
        String revokedStr = DateTimeUtil.toFixedUtcIsoString(revokedAt.truncatedTo(ChronoUnit.MILLIS));
        String sql = """
            UPDATE admin_sessions
               SET revoked_at = ?
             WHERE id = ?
               AND revoked_at IS NULL;
        """;
        try {
            return jdbcTemplate.update(sql, revokedStr, sessionId.trim()) > 0;
        } catch (DataAccessException e) {
            log.error("Failed to revoke admin session {}: {}", sessionId, e.getMessage());
            throw new StorageException("Failed to revoke administrator session", e);
        }
    }

    public boolean revokeByRawToken(String rawSessionToken, Instant revokedAt) {
        if (rawSessionToken == null || rawSessionToken.isEmpty() || revokedAt == null) {
            return false;
        }
        String tokenHash = sha256Hex(rawSessionToken);
        String revokedStr = DateTimeUtil.toFixedUtcIsoString(revokedAt.truncatedTo(ChronoUnit.MILLIS));
        String sql = """
            UPDATE admin_sessions
               SET revoked_at = ?
             WHERE token_hash = ?
               AND revoked_at IS NULL;
        """;
        try {
            return jdbcTemplate.update(sql, revokedStr, tokenHash) > 0;
        } catch (DataAccessException e) {
            log.error("Failed to revoke admin session by token hash: {}", e.getMessage());
            throw new StorageException("Failed to revoke administrator session", e);
        }
    }

    /**
     * Removes sessions whose expiry or revocation timestamp is strictly before cutoff.
     */
    public int deleteExpiredOrRevokedBefore(Instant cutoff) {
        if (cutoff == null) {
            return 0;
        }
        String cutoffStr = DateTimeUtil.toFixedUtcIsoString(cutoff.truncatedTo(ChronoUnit.MILLIS));
        String sql = """
            DELETE FROM admin_sessions
             WHERE expires_at < ?
                OR (revoked_at IS NOT NULL AND revoked_at < ?);
        """;
        try {
            return jdbcTemplate.update(sql, cutoffStr, cutoffStr);
        } catch (DataAccessException e) {
            log.error("Failed to clean up expired/revoked admin sessions: {}", e.getMessage());
            throw new StorageException("Failed to clean up administrator sessions", e);
        }
    }

    private AdminSession mapRow(ResultSet rs, int rowNum) throws SQLException {
        String rawRevoked = rs.getString("revoked_at");
        return new AdminSession(
            rs.getString("id"),
            rs.getString("username"),
            rs.getString("token_hash"),
            rs.getString("csrf_token_hash"),
            DateTimeUtil.parseToUtc(rs.getString("created_at")),
            DateTimeUtil.parseToUtc(rs.getString("last_seen_at")),
            DateTimeUtil.parseToUtc(rs.getString("expires_at")),
            (rawRevoked != null && !rawRevoked.isBlank()) ? DateTimeUtil.parseToUtc(rawRevoked) : null
        );
    }
}
