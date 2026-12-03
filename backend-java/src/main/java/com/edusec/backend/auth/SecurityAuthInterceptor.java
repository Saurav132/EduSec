package com.edusec.backend.auth;

import com.edusec.backend.model.AdminSession;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

import java.io.IOException;
import java.time.Instant;
import java.util.Optional;

/**
 * Default-deny HTTP security interceptor enforcing:
 * 1. Minimal public health endpoint (GET /api/v1/health).
 * 2. Collector event ingestion using X-EduSec-Ingest-Key strictly on POST /api/v1/events.
 * 3. Trusted Cloudflare Worker proxy boundary verification (X-EduSec-Proxy-Secret) when required.
 * 4. Database-backed HttpOnly session cookie validation and Origin/Referer + X-EduSec-CSRF checks
 *    across all administrator endpoints.
 */
@Component
public class SecurityAuthInterceptor implements HandlerInterceptor {

    public static final String HEADER_PROXY_SECRET = "X-EduSec-Proxy-Secret";
    public static final String HEADER_INGEST_KEY = "X-EduSec-Ingest-Key";
    public static final String HEADER_CSRF_TOKEN = "X-EduSec-CSRF";
    public static final String ATTR_ADMIN_SESSION = "edusec.auth.session";
    public static final String ATTR_RAW_SESSION_TOKEN = "edusec.auth.rawSessionToken";

    private final AuthService authService;

    public SecurityAuthInterceptor(AuthService authService) {
        this.authService = authService;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {
        String method = request.getMethod() != null ? request.getMethod().toUpperCase() : "GET";
        if ("OPTIONS".equals(method)) {
            return true;
        }

        String path = request.getRequestURI();

        // 1. Minimal public health check endpoint (kept accessible for direct health probes)
        if ("GET".equals(method) && "/api/v1/health".equals(path)) {
            return true;
        }

        // 2. Dedicated collector ingestion credential path on POST /api/v1/events
        String ingestKey = request.getHeader(HEADER_INGEST_KEY);
        if ("POST".equals(method) && "/api/v1/events".equals(path) && ingestKey != null && !ingestKey.isEmpty()) {
            if (!authService.isAuthEnabled()) {
                return true;
            }
            if (authService.isValidIngestKey(ingestKey)) {
                return true;
            }
            sendJsonError(response, HttpServletResponse.SC_UNAUTHORIZED,
                "Invalid authentication credentials for event ingestion.");
            return false;
        }

        // 3. Trusted Worker proxy boundary check (when required, e.g., production)
        if (authService.isProxySecretRequired()) {
            String proxySecret = request.getHeader(HEADER_PROXY_SECRET);
            if (!authService.isValidProxySecret(proxySecret)) {
                sendJsonError(response, HttpServletResponse.SC_FORBIDDEN,
                    "Forbidden. Trusted proxy boundary authentication required.");
                return false;
            }
        }

        // 4. Local/isolated test bypass when authentication is explicitly disabled
        if (!authService.isAuthEnabled()) {
            return true;
        }

        // 5. Collector ingest credentials are strictly forbidden on non-ingestion routes
        if (ingestKey != null && !ingestKey.isEmpty() && authService.isValidIngestKey(ingestKey)) {
            sendJsonError(response, HttpServletResponse.SC_FORBIDDEN,
                "Forbidden. Collector credentials cannot access dashboard or administrative endpoints.");
            return false;
        }

        // 6. Login endpoint: public within trusted proxy boundary, protected against cross-origin login CSRF
        if ("POST".equals(method) && "/api/v1/auth/login".equals(path)) {
            if (!authService.isTrustedRequestOrigin(request)) {
                sendJsonError(response, HttpServletResponse.SC_FORBIDDEN,
                    "Forbidden. Invalid or missing request origin.");
                return false;
            }
            return true;
        }

        // 7. Default-deny: all other endpoints require an active administrator session cookie
        String rawSessionToken = extractSessionCookie(request, authService.getCookieName());
        if (rawSessionToken == null || rawSessionToken.isEmpty()) {
            sendJsonError(response, HttpServletResponse.SC_UNAUTHORIZED,
                "Authentication required.");
            return false;
        }

        Instant now = authService.now();
        Optional<AdminSession> activeSession = authService.validateActiveSession(rawSessionToken, now);
        if (activeSession.isEmpty()) {
            sendJsonError(response, HttpServletResponse.SC_UNAUTHORIZED,
                "Session is invalid, expired, or revoked.");
            return false;
        }

        AdminSession session = activeSession.get();

        // 8. CSRF + Origin/Referer protection on all state-changing administrator requests
        if (!"GET".equals(method) && !"HEAD".equals(method)) {
            if (!authService.isTrustedRequestOrigin(request)) {
                sendJsonError(response, HttpServletResponse.SC_FORBIDDEN,
                    "Forbidden. Invalid or missing request origin.");
                return false;
            }

            String csrfToken = request.getHeader(HEADER_CSRF_TOKEN);
            if (!authService.isValidCsrfToken(csrfToken, session)) {
                sendJsonError(response, HttpServletResponse.SC_FORBIDDEN,
                    "Forbidden. Invalid or missing CSRF token.");
                return false;
            }
        }

        request.setAttribute(ATTR_ADMIN_SESSION, session);
        request.setAttribute(ATTR_RAW_SESSION_TOKEN, rawSessionToken);

        // 9. Throttled last_seen_at update (skipped on logout since session is about to be revoked)
        if (!"/api/v1/auth/logout".equals(path)) {
            authService.touchSessionIfStale(session.id(), now);
        }

        return true;
    }

    private String extractSessionCookie(HttpServletRequest request, String cookieName) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null || cookieName == null || cookieName.isBlank()) {
            return null;
        }
        for (Cookie cookie : cookies) {
            if (cookieName.equals(cookie.getName()) && cookie.getValue() != null && !cookie.getValue().isEmpty()) {
                return cookie.getValue();
            }
        }
        return null;
    }

    private void sendJsonError(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding("UTF-8");
        String safeMessage = message.replace("\\", "\\\\").replace("\"", "\\\"");
        response.getWriter().write("{\"detail\":\"" + safeMessage + "\"}");
        response.getWriter().flush();
    }
}
