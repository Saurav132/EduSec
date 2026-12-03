package com.edusec.backend.dto;

/**
 * Request payload for single-administrator username and password authentication.
 */
public record LoginRequest(
    String username,
    String password
) {}
