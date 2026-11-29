package com.edusec.backend.controller;

import com.edusec.backend.auth.AuthService;
import com.edusec.backend.auth.RateLimiter;
import com.edusec.backend.dto.AuthVerifyRequest;
import com.edusec.backend.dto.AuthVerifyResponse;
import com.edusec.backend.util.IpAddressValidator;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Controller providing hardened authentication verification for EduSec clients.
 * Enforces atomic in-memory rate limiting, trusted reverse-proxy IP resolution,
 * and timing-resistant credential checks without logging submitted secrets.
 */
@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private final AuthService authService;
    private final RateLimiter rateLimiter;

    @Value("${edusec.security.proxy.trust-render-proxy:false}")
    private boolean trustRenderProxy;

    @Value("${edusec.security.proxy.trusted-proxies:}")
    private String trustedProxiesConfig;

    public AuthController(AuthService authService, RateLimiter rateLimiter) {
        this.authService = authService;
        this.rateLimiter = rateLimiter;
    }

    @PostMapping("/verify")
    public ResponseEntity<AuthVerifyResponse> verifyKey(
        @RequestBody(required = false) AuthVerifyRequest request,
        HttpServletRequest httpRequest
    ) {
        if (!authService.isAuthEnabled()) {
            return ResponseEntity.ok(new AuthVerifyResponse(true, "admin", "Authentication is disabled in server configuration"));
        }

        // 1. Resolve client IP through trusted proxy boundary
        String clientIp = resolveClientIp(httpRequest);

        // 2. Atomic per-IP rate-limiting check (5 attempts per minute max)
        RateLimiter.RateLimitResult rateLimit = rateLimiter.checkAndConsume(clientIp, Instant.now());
        if (!rateLimit.allowed()) {
            HttpHeaders headers = new HttpHeaders();
            headers.set("Retry-After", String.valueOf(rateLimit.retryAfterSeconds()));
            return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .headers(headers)
                .body(new AuthVerifyResponse(false, null, "Too many authentication verification attempts. Please retry later."));
        }

        // 3. Extract candidate token without trimming to preserve exact secret bytes
        String candidateKey = null;
        if (request != null && request.key() != null && !request.key().isEmpty()) {
            candidateKey = request.key();
        }

        if (candidateKey == null) {
            String authHeader = httpRequest.getHeader("Authorization");
            if (authHeader != null && authHeader.toLowerCase().startsWith("bearer ")) {
                candidateKey = authHeader.substring(7);
            } else {
                candidateKey = httpRequest.getHeader("X-EduSec-Admin-Key");
                if (candidateKey == null) {
                    candidateKey = httpRequest.getHeader("X-EduSec-API-Key");
                }
            }
        }

        // 4. Validate credentials without logging candidate values
        if (candidateKey == null || candidateKey.isEmpty()) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(new AuthVerifyResponse(false, null, "Invalid authentication credentials"));
        }

        if (authService.isValidAdminKey(candidateKey)) {
            return ResponseEntity.ok(new AuthVerifyResponse(true, "admin", "Admin authentication successful"));
        }

        if (authService.isValidIngestKey(candidateKey)) {
            return ResponseEntity.ok(new AuthVerifyResponse(true, "ingest", "Ingest authentication successful"));
        }

        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
            .body(new AuthVerifyResponse(false, null, "Invalid authentication credentials"));
    }

    public String resolveClientIp(HttpServletRequest request) {
        String remoteAddr = request.getRemoteAddr();
        if (remoteAddr == null || remoteAddr.isBlank()) {
            remoteAddr = "127.0.0.1";
        }

        Set<String> trustedSet = getTrustedProxies();
        boolean isPeerTrusted = trustRenderProxy || trustedSet.contains(remoteAddr);

        // If the immediate connection peer is not a trusted proxy, reject forwarding headers entirely
        if (!isPeerTrusted) {
            return remoteAddr;
        }

        String xForwardedFor = request.getHeader("X-Forwarded-For");
        if (xForwardedFor == null || xForwardedFor.isBlank()) {
            return remoteAddr;
        }

        String[] hops = xForwardedFor.split(",");
        // Peel off trusted proxies from right to left
        for (int i = hops.length - 1; i >= 0; i--) {
            String candidate = hops[i].trim();
            if (candidate.isEmpty()) {
                continue;
            }
            try {
                String normalized = IpAddressValidator.validateAndNormalize(candidate);
                if (!trustedSet.contains(normalized)) {
                    return normalized;
                }
            } catch (Exception e) {
                // Malformed or spoofed IP in forwarding chain; abort traversal safely
                return remoteAddr;
            }
        }

        return remoteAddr;
    }

    private Set<String> getTrustedProxies() {
        if (trustedProxiesConfig == null || trustedProxiesConfig.isBlank()) {
            return new HashSet<>();
        }
        return Arrays.stream(trustedProxiesConfig.split(","))
            .map(String::trim)
            .filter(s -> !s.isEmpty())
            .collect(Collectors.toSet());
    }
}
