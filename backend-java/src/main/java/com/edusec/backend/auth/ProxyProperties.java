package com.edusec.backend.auth;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * Trusted reverse-proxy and Cloudflare Worker boundary configuration.
 */
@Component
@ConfigurationProperties(prefix = "edusec.security.proxy")
public class ProxyProperties {

    /**
     * When true, all non-health browser/API endpoints require a valid X-EduSec-Proxy-Secret header.
     * Production profile enforces this as mandatory (fail closed).
     */
    private boolean requireSecret = false;

    /**
     * Shared secret sent by the trusted Cloudflare Worker in X-EduSec-Proxy-Secret.
     */
    private String secret = "";

    /**
     * Comma-delimited list of trusted upstream proxy IPs or CIDR ranges (e.g. 127.0.0.1,::1).
     */
    private String trustedProxies = "127.0.0.1,::1";

    public boolean isRequireSecret() {
        return requireSecret;
    }

    public void setRequireSecret(boolean requireSecret) {
        this.requireSecret = requireSecret;
    }

    public String getSecret() {
        return secret != null ? secret : "";
    }

    public void setSecret(String secret) {
        this.secret = secret;
    }

    public String getTrustedProxies() {
        return trustedProxies != null ? trustedProxies : "";
    }

    public void setTrustedProxies(String trustedProxies) {
        this.trustedProxies = trustedProxies;
    }
}
