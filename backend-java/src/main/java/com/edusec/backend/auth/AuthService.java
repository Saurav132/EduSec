package com.edusec.backend.auth;

import com.edusec.backend.model.AdminSession;
import com.edusec.backend.storage.AdminSessionRepository;
import com.edusec.backend.util.IpAddressValidator;
import jakarta.annotation.PostConstruct;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseCookie;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.InvalidKeyException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Single-administrator authentication ({@code admin}), database-backed session lifecycle,
 * CSRF token derivation/verification, origin checking, and trusted forward-header IP extraction.
 */
@Service
public class AuthService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);

    public static final String FIXED_ADMIN_USERNAME = "admin";
    public static final String PRODUCTION_COOKIE_NAME = "__Host-edusec_session";
    private static final int TOKEN_BYTE_LENGTH = 32;
    private static final Pattern BCRYPT_HASH_PATTERN =
        Pattern.compile("^\\$2[aby]\\$\\d{2}\\$[./A-Za-z0-9]{53}$");

    private static final BCryptPasswordEncoder PASSWORD_ENCODER = new BCryptPasswordEncoder();
    private static final String DUMMY_BCRYPT_HASH = PASSWORD_ENCODER.encode("edusec-timing-sentinel");

    public record LoginSessionResult(AdminSession session, String rawSessionToken, String rawCsrfToken) {}

    private final AuthProperties properties;
    private final AdminSessionRepository adminSessionRepository;
    private final Clock clock;
    private final SecureRandom secureRandom = new SecureRandom();

    @Value("${spring.profiles.active:}")
    private String activeProfiles = "";

    private volatile byte[] csrfHmacKey;

    @Autowired
    public AuthService(
        AuthProperties properties,
        AdminSessionRepository adminSessionRepository
    ) {
        this(properties, adminSessionRepository, Clock.systemUTC());
    }

    public AuthService(
        AuthProperties properties,
        AdminSessionRepository adminSessionRepository,
        Clock clock
    ) {
        this.properties = properties;
        this.adminSessionRepository = adminSessionRepository;
        this.clock = clock != null ? clock : Clock.systemUTC();
    }

    private boolean isProductionProfile() {
        if (activeProfiles == null || activeProfiles.isBlank()) {
            return false;
        }
        return Arrays.stream(activeProfiles.split(","))
            .map(String::trim)
            .anyMatch(profile -> profile.equalsIgnoreCase("prod")
                || profile.equalsIgnoreCase("production"));
    }

    @PostConstruct
    public void validateAndLogAuthStatus() {
        validateSessionAndCookieSettings();

        if (!properties.isEnabled()) {
            if (isProductionProfile()) {
                throw new IllegalStateException(
                    "Authentication cannot be disabled in the production profile."
                );
            }
            log.warn("EduSec API authentication is DISABLED (non-production mode).");
            return;
        }

        if (isProductionProfile()) {
            if (!isValidBcryptHash(properties.getAdmin().getPasswordHash().trim())) {
                throw new IllegalStateException(
                    "EDUSEC_ADMIN_PASSWORD_HASH must be a valid BCrypt hash in production. Refusing to start."
                );
            }
            if (!properties.getCookie().isSecure()
                || !PRODUCTION_COOKIE_NAME.equals(properties.getCookie().getName())) {
                throw new IllegalStateException(
                    "Production session cookie must use Secure=true and name '" + PRODUCTION_COOKIE_NAME + "'."
                );
            }
            if (getNormalizedTrustedOrigins().isEmpty()) {
                throw new IllegalStateException(
                    "EDUSEC_TRUSTED_ORIGINS must define at least one trusted origin in production."
                );
            }
            log.info("EduSec single-administrator session authentication is ACTIVE (production fail-closed checks passed).");
        } else {
            String configuredHash = properties.getAdmin().getPasswordHash().trim();
            if (configuredHash.isBlank()) {
                log.warn(
                    "Administrator password hash is not configured (set EDUSEC_ADMIN_PASSWORD_HASH). "
                    + "Admin login will fail closed until configured."
                );
            } else if (!isValidBcryptHash(configuredHash)) {
                log.warn(
                    "EDUSEC_ADMIN_PASSWORD_HASH is set (length={}) but is not a valid 60-character BCrypt hash ($2a$/$2b$/$2y$). "
                    + "If exporting in a shell, wrap the hash in single quotes so '$' segments are not expanded. "
                    + "Admin login will fail closed until fixed.",
                    configuredHash.length()
                );
            } else {
                log.info("EduSec single-administrator session authentication is ACTIVE for '{}'.", FIXED_ADMIN_USERNAME);
            }
        }

        if (!properties.getIngestKey().isBlank()) {
            log.info("Dedicated collector ingestion key configured.");
        } else {
            log.warn("EDUSEC_AUTH_INGEST_KEY is not configured. Collector event ingestion will fail closed.");
        }
    }

    private void validateSessionAndCookieSettings() {
        AuthProperties.Session sessionCfg = properties.getSession();
        Duration absLifetime = sessionCfg.getAbsoluteLifetime();
        Duration idleTimeout = sessionCfg.getIdleTimeout();
        Duration touchThrottle = sessionCfg.getTouchThrottle();

        if (absLifetime == null || absLifetime.isZero() || absLifetime.isNegative()) {
            throw new IllegalStateException("edusec.auth.session.absolute-lifetime must be positive.");
        }
        AdminSession.validateIdleTimeout(idleTimeout);
        if (idleTimeout == null) {
            throw new IllegalStateException("edusec.auth.session.idle-timeout must be configured and positive.");
        }
        if (touchThrottle == null || touchThrottle.isNegative()) {
            throw new IllegalStateException("edusec.auth.session.touch-throttle must be non-negative.");
        }
        if (idleTimeout.compareTo(touchThrottle) <= 0) {
            throw new IllegalStateException(
                "edusec.auth.session.idle-timeout must exceed edusec.auth.session.touch-throttle."
            );
        }

        AuthProperties.Cookie cookieCfg = properties.getCookie();
        if (cookieCfg.getName().isBlank()) {
            throw new IllegalStateException("edusec.auth.cookie.name must not be blank.");
        }
        if (cookieCfg.getName().startsWith("__Host-") && !cookieCfg.isSecure()) {
            throw new IllegalStateException(
                "Cookies prefixed with '__Host-' require Secure=true; set EDUSEC_SESSION_COOKIE_NAME=edusec_session for local HTTP."
            );
        }
        String sameSite = cookieCfg.getSameSite();
        if (!"Lax".equalsIgnoreCase(sameSite) && !"Strict".equalsIgnoreCase(sameSite)) {
            throw new IllegalStateException("edusec.auth.cookie.same-site must be 'Lax' or 'Strict'.");
        }
    }

    public static boolean isValidBcryptHash(String candidateHash) {
        return candidateHash != null && BCRYPT_HASH_PATTERN.matcher(candidateHash).matches();
    }

    public boolean verifyAdminCredentials(String candidateUsername, String candidatePassword) {
        if (candidateUsername == null || candidateUsername.isEmpty()
            || candidatePassword == null || candidatePassword.isEmpty()) {
            return false;
        }

        String configuredHash = properties.getAdmin().getPasswordHash().trim();
        if (!isValidBcryptHash(configuredHash)) {
            return false;
        }

        boolean usernameMatches = timingResistantEquals(candidateUsername, FIXED_ADMIN_USERNAME);
        String hashToCheck = usernameMatches ? configuredHash : DUMMY_BCRYPT_HASH;
        boolean passwordMatches = PASSWORD_ENCODER.matches(candidatePassword, hashToCheck);

        return usernameMatches && passwordMatches;
    }

    public LoginSessionResult createLoginSession(Instant now) {
        Instant issuedAt = now != null ? now : clock.instant();
        Instant expiresAt = issuedAt.plus(properties.getSession().getAbsoluteLifetime());

        String rawSessionToken = generateRandomToken();
        String rawCsrfToken = deriveCsrfToken(rawSessionToken);

        AdminSession session = adminSessionRepository.createSession(
            FIXED_ADMIN_USERNAME,
            rawSessionToken,
            rawCsrfToken,
            issuedAt,
            expiresAt
        );
        return new LoginSessionResult(session, rawSessionToken, rawCsrfToken);
    }

    public Optional<AdminSession> validateActiveSession(String rawSessionToken, Instant now) {
        if (rawSessionToken == null || rawSessionToken.isBlank()) {
            return Optional.empty();
        }
        Instant effectiveNow = now != null ? now : clock.instant();
        return adminSessionRepository.findActiveByRawToken(
            rawSessionToken,
            effectiveNow,
            properties.getSession().getIdleTimeout()
        );
    }

    public boolean touchSessionIfStale(String sessionId, Instant now) {
        Instant effectiveNow = now != null ? now : clock.instant();
        return adminSessionRepository.touchLastSeenIfStale(
            sessionId,
            effectiveNow,
            properties.getSession().getTouchThrottle()
        );
    }

    public boolean revokeSession(String sessionId, Instant now) {
        Instant effectiveNow = now != null ? now : clock.instant();
        return adminSessionRepository.revokeById(sessionId, effectiveNow);
    }

    public String deriveCsrfToken(String rawSessionToken) {
        if (rawSessionToken == null || rawSessionToken.isEmpty()) {
            throw new IllegalArgumentException("rawSessionToken must not be empty");
        }
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(getOrInitCsrfHmacKey(), "HmacSHA256"));
            byte[] digest = mac.doFinal(("edusec-csrf-v1:" + rawSessionToken).getBytes(StandardCharsets.UTF_8));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(digest);
        } catch (NoSuchAlgorithmException | InvalidKeyException e) {
            throw new IllegalStateException("Failed to derive CSRF token", e);
        }
    }

    public boolean isValidCsrfToken(String candidateCsrfToken, AdminSession session) {
        if (candidateCsrfToken == null || candidateCsrfToken.isBlank() || session == null) {
            return false;
        }
        String candidateHash = AdminSessionRepository.sha256Hex(candidateCsrfToken);
        return timingResistantEquals(candidateHash, session.csrfTokenHash());
    }

    public ResponseCookie buildSessionCookie(String rawSessionToken) {
        AuthProperties.Cookie cookieCfg = properties.getCookie();
        return ResponseCookie.from(cookieCfg.getName(), rawSessionToken)
            .httpOnly(true)
            .secure(cookieCfg.isSecure())
            .path("/")
            .sameSite(cookieCfg.getSameSite())
            .maxAge(properties.getSession().getAbsoluteLifetime())
            .build();
    }

    public ResponseCookie buildClearSessionCookie() {
        AuthProperties.Cookie cookieCfg = properties.getCookie();
        return ResponseCookie.from(cookieCfg.getName(), "")
            .httpOnly(true)
            .secure(cookieCfg.isSecure())
            .path("/")
            .sameSite(cookieCfg.getSameSite())
            .maxAge(0)
            .build();
    }

    public String getCookieName() {
        return properties.getCookie().getName();
    }

    public boolean isValidIngestKey(String candidate) {
        if (candidate == null || candidate.isEmpty()) {
            return false;
        }
        String expectedIngest = properties.getIngestKey();
        if (expectedIngest.isBlank()) {
            return false;
        }
        return timingResistantEquals(candidate, expectedIngest);
    }

    public boolean isTrustedRequestOrigin(HttpServletRequest request) {
        Set<String> trusted = getNormalizedTrustedOrigins();
        if (trusted.isEmpty()) {
            return false;
        }

        String originHeader = request.getHeader("Origin");
        if (originHeader != null && !originHeader.isBlank()) {
            String normalizedOrigin = normalizeOrigin(originHeader);
            return normalizedOrigin != null && trusted.contains(normalizedOrigin);
        }

        String refererHeader = request.getHeader("Referer");
        if (refererHeader != null && !refererHeader.isBlank()) {
            String normalizedReferer = normalizeOrigin(refererHeader);
            return normalizedReferer != null && trusted.contains(normalizedReferer);
        }

        return false;
    }

    public String resolveClientIp(HttpServletRequest request) {
        String remoteAddr = request.getRemoteAddr();
        if (remoteAddr == null || remoteAddr.isBlank()) {
            remoteAddr = "127.0.0.1";
        } else {
            try {
                String normalizedRemote = IpAddressValidator.validateAndNormalize(remoteAddr);
                if (normalizedRemote != null) {
                    remoteAddr = normalizedRemote;
                }
            } catch (Exception ignored) {
                remoteAddr = "127.0.0.1";
            }
        }

        Set<String> trustedProxies = parseCommaSet(properties.getTrustedProxies());
        if (!isIpInTrustedList(remoteAddr, trustedProxies)) {
            return remoteAddr;
        }

        Enumeration<String> headerValues = request.getHeaders("X-Forwarded-For");
        if (headerValues == null || !headerValues.hasMoreElements()) {
            return remoteAddr;
        }

        List<String> hops = new ArrayList<>();
        while (headerValues.hasMoreElements()) {
            String header = headerValues.nextElement();
            if (header == null || header.isBlank()) {
                continue;
            }
            for (String segment : header.split(",")) {
                String candidate = segment.trim();
                if (!candidate.isEmpty()) {
                    hops.add(candidate);
                }
            }
        }

        for (int i = hops.size() - 1; i >= 0; i--) {
            String candidate = hops.get(i);
            try {
                String normalized = IpAddressValidator.validateAndNormalize(candidate);
                if (normalized != null && !isIpInTrustedList(normalized, trustedProxies)) {
                    return normalized;
                }
            } catch (Exception e) {
                return remoteAddr;
            }
        }

        return remoteAddr;
    }

    private boolean isIpInTrustedList(String ip, Set<String> trustedEntries) {
        if (ip == null || trustedEntries.isEmpty()) {
            return false;
        }
        for (String entry : trustedEntries) {
            if (IpAddressValidator.isIpInCidr(ip, entry)) {
                return true;
            }
        }
        return false;
    }

    private Set<String> getNormalizedTrustedOrigins() {
        Set<String> raw = parseCommaSet(properties.getTrustedOrigins());
        if (raw.isEmpty()) {
            return Collections.emptySet();
        }
        Set<String> normalized = new HashSet<>();
        for (String entry : raw) {
            String norm = normalizeOrigin(entry);
            if (norm != null) {
                normalized.add(norm);
            }
        }
        return normalized;
    }

    static String normalizeOrigin(String rawUrl) {
        if (rawUrl == null) {
            return null;
        }
        String trimmed = rawUrl.trim();
        if (trimmed.isEmpty() || "null".equalsIgnoreCase(trimmed)) {
            return null;
        }
        try {
            URI uri = URI.create(trimmed);
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (scheme == null || host == null) {
                return null;
            }
            String lowerScheme = scheme.toLowerCase(Locale.ROOT);
            if (!"http".equals(lowerScheme) && !"https".equals(lowerScheme)) {
                return null;
            }
            int port = uri.getPort();
            if (port == -1) {
                port = "https".equals(lowerScheme) ? 443 : 80;
            }
            return lowerScheme + "://" + host.toLowerCase(Locale.ROOT) + ":" + port;
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private static Set<String> parseCommaSet(String raw) {
        if (raw == null || raw.isBlank()) {
            return Collections.emptySet();
        }
        return Arrays.stream(raw.split(","))
            .map(String::trim)
            .filter(s -> !s.isEmpty())
            .collect(Collectors.toSet());
    }

    private String generateRandomToken() {
        byte[] bytes = new byte[TOKEN_BYTE_LENGTH];
        secureRandom.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private byte[] getOrInitCsrfHmacKey() {
        byte[] existing = this.csrfHmacKey;
        if (existing != null) {
            return existing;
        }
        synchronized (this) {
            if (this.csrfHmacKey != null) {
                return this.csrfHmacKey;
            }
            try {
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                String configuredSecret = properties.getCsrfSecret();
                if (!configuredSecret.isBlank()) {
                    this.csrfHmacKey = digest.digest(("edusec-csrf-secret:" + configuredSecret).getBytes(StandardCharsets.UTF_8));
                    return this.csrfHmacKey;
                }
                String adminHash = properties.getAdmin().getPasswordHash();
                if (!adminHash.isBlank()) {
                    this.csrfHmacKey = digest.digest(
                        ("edusec-csrf-derived:" + adminHash).getBytes(StandardCharsets.UTF_8)
                    );
                    return this.csrfHmacKey;
                }
                byte[] ephemeral = new byte[TOKEN_BYTE_LENGTH];
                secureRandom.nextBytes(ephemeral);
                this.csrfHmacKey = ephemeral;
                return this.csrfHmacKey;
            } catch (NoSuchAlgorithmException e) {
                throw new IllegalStateException("SHA-256 unavailable", e);
            }
        }
    }

    public static boolean timingResistantEquals(String candidate, String expected) {
        if (candidate == null || expected == null) {
            return false;
        }
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] candidateHash = digest.digest(candidate.getBytes(StandardCharsets.UTF_8));
            byte[] expectedHash = digest.digest(expected.getBytes(StandardCharsets.UTF_8));
            return MessageDigest.isEqual(candidateHash, expectedHash);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 algorithm is unavailable.", e);
        }
    }

    public boolean isAuthEnabled() {
        return properties.isEnabled();
    }

    public Instant now() {
        return clock.instant();
    }
}
