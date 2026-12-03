package com.edusec.backend.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * Safe response payload for authenticated administrator login and /auth/me session restoration.
 * Never returns session tokens, password hashes, or internal session digests.
 */
public record AuthSessionResponse(
    boolean authenticated,
    String username,
    String role,
    @JsonProperty("csrf_token") String csrfToken,
    @JsonProperty("expires_at") String expiresAt
) {}
