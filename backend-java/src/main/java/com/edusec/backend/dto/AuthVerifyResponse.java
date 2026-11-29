package com.edusec.backend.dto;

/**
 * Response payload returning authentication verification status.
 */
public record AuthVerifyResponse(
    boolean authenticated,
    String role,
    String message
) {}
