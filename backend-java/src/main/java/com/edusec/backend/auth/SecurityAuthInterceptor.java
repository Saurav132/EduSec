package com.edusec.backend.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

import java.io.IOException;

/**
 * Lightweight HTTP security interceptor enforcing role-based authentication
 * across sensitive and administrative REST endpoints while keeping
 * public dashboard inspection read-only.
 */
@Component
public class SecurityAuthInterceptor implements HandlerInterceptor {

    private final AuthService authService;

    public SecurityAuthInterceptor(AuthService authService) {
        this.authService = authService;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {
        // Preflight CORS requests are always permitted
        if ("OPTIONS".equalsIgnoreCase(request.getMethod())) {
            return true;
        }

        if (!authService.isAuthEnabled()) {
            return true;
        }

        String path = request.getRequestURI();
        String method = request.getMethod().toUpperCase();

        // 1. Health check & verification endpoints are public
        if (path.equals("/api/v1/health") || path.startsWith("/api/v1/auth/verify")) {
            return true;
        }

        // 2. Public Read-Only Inspection for Demo Dashboard (Conditional on publicDemoMode)
        if ("GET".equals(method)) {
            if (path.startsWith("/api/v1/events") ||
                path.startsWith("/api/v1/alerts") ||
                path.startsWith("/api/v1/incidents")) {
                if (authService.isPublicDemoMode()) {
                    return true;
                }
                // If public demo mode is disabled, continue to enforce authentication
            }
        }

        // 3. Extract candidate token from standard headers (preserves raw bytes without trimming)
        String token = extractToken(request);

        // 4. Ingestion Endpoint: accepts either ingest key or admin key
        if ("POST".equals(method) && path.equals("/api/v1/events")) {
            if (token == null || token.isEmpty()) {
                sendJsonError(response, HttpServletResponse.SC_UNAUTHORIZED,
                    "Authentication required. Event ingestion requires a valid ingest or admin key.");
                return false;
            }
            if (authService.isValidIngestKey(token)) {
                return true;
            }
            sendJsonError(response, HttpServletResponse.SC_UNAUTHORIZED,
                "Invalid authentication credentials for event ingestion.");
            return false;
        }

        // 5. Sensitive Write and Administrative Endpoints: require Admin Key
        if (token == null || token.isEmpty()) {
            sendJsonError(response, HttpServletResponse.SC_UNAUTHORIZED,
                "Authentication required. Administrator privileges required for this operation.");
            return false;
        }

        if (authService.isValidAdminKey(token)) {
            return true;
        }

        // If caller used an ingest key for an admin endpoint, return 403 Forbidden
        if (authService.isValidIngestKey(token)) {
            sendJsonError(response, HttpServletResponse.SC_FORBIDDEN,
                "Forbidden. Ingestion credentials cannot perform administrative or incident modifications.");
            return false;
        }

        sendJsonError(response, HttpServletResponse.SC_UNAUTHORIZED,
            "Invalid administrator authentication credentials.");
        return false;
    }

    private String extractToken(HttpServletRequest request) {
        String authHeader = request.getHeader("Authorization");
        if (authHeader != null && authHeader.toLowerCase().startsWith("bearer ")) {
            return authHeader.substring(7);
        }
        String adminKey = request.getHeader("X-EduSec-Admin-Key");
        if (adminKey != null && !adminKey.isEmpty()) {
            return adminKey;
        }
        String ingestKey = request.getHeader("X-EduSec-Ingest-Key");
        if (ingestKey != null && !ingestKey.isEmpty()) {
            return ingestKey;
        }
        String apiKey = request.getHeader("X-EduSec-API-Key");
        if (apiKey != null && !apiKey.isEmpty()) {
            return apiKey;
        }
        return null;
    }

    private void sendJsonError(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding("UTF-8");
        // Escape quotes safely
        String safeMessage = message.replace("\"", "\\\"");
        response.getWriter().write("{\"detail\":\"" + safeMessage + "\"}");
        response.getWriter().flush();
    }
}
