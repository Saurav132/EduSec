package com.edusec.backend.auth;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * Configuration properties for EduSec API authentication and authorization.
 */
@Component
@ConfigurationProperties(prefix = "edusec.auth")
public class AuthProperties {

    /**
     * Whether API authentication is enforced on sensitive and administrative operations.
     */
    private boolean enabled = true;

    /**
     * Secret key for administrative and SOC analyst operations (create/update incidents, run detections).
     */
    private String adminKey = "";

    /**
     * Optional secret key for automated event ingestion collectors.
     * If blank, the adminKey can also be used for event ingestion.
     */
    private String ingestKey = "";

    /**
     * Fallback key used ONLY when running locally without an environment-provided adminKey.
     */
    private String devFallbackKey = "edusec-dev-admin-key";

    /**
     * Whether public read-only inspection of demo events/alerts/incidents is permitted.
     */
    private boolean publicDemoMode = true;

    public boolean isEnabled() {
        return enabled;
    }

    public void setEnabled(boolean enabled) {
        this.enabled = enabled;
    }

    public boolean isPublicDemoMode() {
        return publicDemoMode;
    }

    public void setPublicDemoMode(boolean publicDemoMode) {
        this.publicDemoMode = publicDemoMode;
    }

    public String getAdminKey() {
        return adminKey != null ? adminKey : "";
    }

    public void setAdminKey(String adminKey) {
        this.adminKey = adminKey;
    }

    public String getIngestKey() {
        return ingestKey != null ? ingestKey : "";
    }

    public void setIngestKey(String ingestKey) {
        this.ingestKey = ingestKey;
    }

    public String getDevFallbackKey() {
        return devFallbackKey != null ? devFallbackKey : "";
    }

    public void setDevFallbackKey(String devFallbackKey) {
        this.devFallbackKey = devFallbackKey;
    }
}
