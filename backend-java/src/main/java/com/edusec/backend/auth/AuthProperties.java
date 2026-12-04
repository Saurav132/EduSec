package com.edusec.backend.auth;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.time.Duration;

/**
 * Configuration properties for EduSec single-administrator session authentication,
 * CSRF origin enforcement, and collector ingestion credentials.
 */
@Component
@ConfigurationProperties(prefix = "edusec.auth")
public class AuthProperties {

    /**
     * Whether API authentication is enforced across protected endpoints.
     * Production profile requires this to be true.
     */
    private boolean enabled = true;

    /**
     * Dedicated secret key for automated Linux collector event ingestion (POST /api/v1/events).
     */
    private String ingestKey = "";

    /**
     * Comma-delimited list of trusted browser Origin values permitted for login and state-changing requests.
     */
    private String trustedOrigins =
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174,"
        + "http://localhost:3000,http://127.0.0.1:3000,https://edusec.sauravdhapola17.workers.dev";

    /**
     * Optional dedicated secret used to bind session-scoped CSRF tokens across server restarts.
     */
    private String csrfSecret = "";

    /**
     * Comma-delimited trusted reverse-proxy IPs or CIDRs whose right-most X-Forwarded-For hops
     * are stripped when resolving client IP addresses for login rate limiting.
     */
    private String trustedProxies = "127.0.0.1,::1";

    private Admin admin = new Admin();
    private Session session = new Session();
    private Cookie cookie = new Cookie();

    public boolean isEnabled() {
        return enabled;
    }

    public void setEnabled(boolean enabled) {
        this.enabled = enabled;
    }

    public String getIngestKey() {
        return ingestKey != null ? ingestKey : "";
    }

    public void setIngestKey(String ingestKey) {
        this.ingestKey = ingestKey;
    }

    public String getTrustedOrigins() {
        return trustedOrigins != null ? trustedOrigins : "";
    }

    public void setTrustedOrigins(String trustedOrigins) {
        this.trustedOrigins = trustedOrigins;
    }

    public String getCsrfSecret() {
        return csrfSecret != null ? csrfSecret : "";
    }

    public void setCsrfSecret(String csrfSecret) {
        this.csrfSecret = csrfSecret;
    }

    public String getTrustedProxies() {
        return trustedProxies != null ? trustedProxies : "";
    }

    public void setTrustedProxies(String trustedProxies) {
        this.trustedProxies = trustedProxies;
    }

    public Admin getAdmin() {
        return admin;
    }

    public void setAdmin(Admin admin) {
        this.admin = admin != null ? admin : new Admin();
    }

    public Session getSession() {
        return session;
    }

    public void setSession(Session session) {
        this.session = session != null ? session : new Session();
    }

    public Cookie getCookie() {
        return cookie;
    }

    public void setCookie(Cookie cookie) {
        this.cookie = cookie != null ? cookie : new Cookie();
    }

    public static class Admin {
        private String passwordHash = "";

        public String getPasswordHash() {
            return passwordHash != null ? passwordHash : "";
        }

        public void setPasswordHash(String passwordHash) {
            this.passwordHash = passwordHash;
        }
    }

    public static class Session {
        private Duration absoluteLifetime = Duration.ofHours(8);
        private Duration idleTimeout = Duration.ofMinutes(30);
        private Duration touchThrottle = Duration.ofSeconds(60);

        public Duration getAbsoluteLifetime() {
            return absoluteLifetime;
        }

        public void setAbsoluteLifetime(Duration absoluteLifetime) {
            this.absoluteLifetime = absoluteLifetime;
        }

        public Duration getIdleTimeout() {
            return idleTimeout;
        }

        public void setIdleTimeout(Duration idleTimeout) {
            this.idleTimeout = idleTimeout;
        }

        public Duration getTouchThrottle() {
            return touchThrottle;
        }

        public void setTouchThrottle(Duration touchThrottle) {
            this.touchThrottle = touchThrottle;
        }
    }

    public static class Cookie {
        private String name = "__Host-edusec_session";
        private boolean secure = true;
        private String sameSite = "Lax";

        public String getName() {
            return name != null ? name : "";
        }

        public void setName(String name) {
            this.name = name;
        }

        public boolean isSecure() {
            return secure;
        }

        public void setSecure(boolean secure) {
            this.secure = secure;
        }

        public String getSameSite() {
            return sameSite != null ? sameSite : "Lax";
        }

        public void setSameSite(String sameSite) {
            this.sameSite = sameSite;
        }
    }
}
