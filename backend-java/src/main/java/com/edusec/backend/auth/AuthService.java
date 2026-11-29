package com.edusec.backend.auth;

import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;

@Service
public class AuthService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);

    private final AuthProperties properties;

    @Value("${spring.profiles.active:}")
    private String activeProfiles = "";

    public AuthService(AuthProperties properties) {
        this.properties = properties;
    }

    private boolean isProductionProfile() {
        return Arrays.stream(activeProfiles.split(","))
                .map(String::trim)
                .anyMatch(profile -> profile.equalsIgnoreCase("prod")
                        || profile.equalsIgnoreCase("production"));
    }

    @PostConstruct
    public void logAuthStatus() {
        if (!properties.isEnabled()) {
            if (isProductionProfile()) {
                throw new IllegalStateException(
                        "Authentication cannot be disabled in the production profile."
                );
            }

            log.warn("EduSec API authentication is DISABLED. Sensitive write endpoints may be public.");
            return;
        }

        if (properties.getAdminKey() == null || properties.getAdminKey().isEmpty()) {
            if (isProductionProfile()) {
                throw new IllegalStateException(
                        "EDUSEC_AUTH_ADMIN_KEY must be configured in production. Refusing to start."
                );
            }

            log.warn("No EDUSEC_AUTH_ADMIN_KEY configured. Using the local development fallback.");
        } else {
            log.info("EduSec API authentication is ACTIVE with a configured admin key.");
        }

        if (properties.getIngestKey() != null
                && !properties.getIngestKey().isEmpty()) {
            log.info("Dedicated ingestion key configured.");
        }
    }

    public String getEffectiveAdminKey() {
        String adminKey = properties.getAdminKey();

        if (adminKey != null && !adminKey.isEmpty()) {
            return adminKey;
        }

        // Never use the development fallback in production.
        if (isProductionProfile()) {
            return "";
        }

        return properties.getDevFallbackKey();
    }

    public String getEffectiveIngestKey() {
        String ingestKey = properties.getIngestKey();

        if (ingestKey != null && !ingestKey.isEmpty()) {
            return ingestKey;
        }

        return getEffectiveAdminKey();
    }

    public boolean isValidAdminKey(String candidate) {
        if (candidate == null || candidate.isEmpty()) {
            return false;
        }

        String expected = getEffectiveAdminKey();

        if (expected == null || expected.isEmpty()) {
            return false;
        }

        return timingResistantEquals(candidate, expected);
    }

    public boolean isValidIngestKey(String candidate) {
        if (candidate == null || candidate.isEmpty()) {
            return false;
        }

        if (isValidAdminKey(candidate)) {
            return true;
        }

        String expectedIngest = properties.getIngestKey();

        if (expectedIngest != null && !expectedIngest.isEmpty()) {
            return timingResistantEquals(candidate, expectedIngest);
        }

        return false;
    }

    static boolean timingResistantEquals(String candidate, String expected) {
        if (candidate == null || expected == null) {
            return false;
        }

        if (candidate == null || expected == null) {
            return false;
        }

        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");

            byte[] candidateHash = digest.digest(
                    candidate.getBytes(StandardCharsets.UTF_8)
            );

            byte[] expectedHash = digest.digest(
                    expected.getBytes(StandardCharsets.UTF_8)
            );

            return MessageDigest.isEqual(candidateHash, expectedHash);

        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException(
                    "SHA-256 algorithm is unavailable.", exception
            );
        }
    }

    public boolean isAuthEnabled() {
        return properties.isEnabled();
    }

    public boolean isPublicDemoMode() {
        return properties.isPublicDemoMode();
    }
}
