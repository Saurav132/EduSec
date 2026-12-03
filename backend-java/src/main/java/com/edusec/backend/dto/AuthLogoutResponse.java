package com.edusec.backend.dto;

/**
 * Response payload confirming session revocation and cookie clearing on logout.
 */
public record AuthLogoutResponse(
    boolean authenticated,
    String message
) {}
