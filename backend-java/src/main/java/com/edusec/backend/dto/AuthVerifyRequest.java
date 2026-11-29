package com.edusec.backend.dto;

/**
 * Request payload for verifying an administrator or analyst key.
 */
public record AuthVerifyRequest(
    String key
) {}
