package com.edusec.backend.controller;

import com.edusec.backend.auth.AuthService;
import com.edusec.backend.auth.RateLimiter;
import com.edusec.backend.auth.SecurityAuthInterceptor;
import com.edusec.backend.dto.AuthLogoutResponse;
import com.edusec.backend.dto.AuthSessionResponse;
import com.edusec.backend.dto.ErrorResponse;
import com.edusec.backend.dto.LoginRequest;
import com.edusec.backend.model.AdminSession;
import com.edusec.backend.storage.AdminSessionRepository;
import com.edusec.backend.util.DateTimeUtil;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;

/**
 * Single-administrator session authentication endpoints:
 * POST /api/v1/auth/login, GET /api/v1/auth/me, and POST /api/v1/auth/logout.
 */
@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private final AuthService authService;
    private final RateLimiter rateLimiter;

    public AuthController(AuthService authService, RateLimiter rateLimiter) {
        this.authService = authService;
        this.rateLimiter = rateLimiter;
    }

    @PostMapping("/login")
    public ResponseEntity<?> login(
        @RequestBody(required = false) LoginRequest request,
        HttpServletRequest httpRequest
    ) {
        String clientIp = authService.resolveClientIp(httpRequest);
        Instant now = authService.now();

        RateLimiter.RateLimitResult rateLimit = rateLimiter.checkAndConsume(clientIp, now);
        if (!rateLimit.allowed()) {
            HttpHeaders headers = new HttpHeaders();
            headers.set("Retry-After", String.valueOf(rateLimit.retryAfterSeconds()));
            return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .headers(headers)
                .body(new ErrorResponse("Too many authentication attempts. Please retry later."));
        }

        if (request == null || !authService.verifyAdminCredentials(request.username(), request.password())) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(new ErrorResponse("Invalid authentication credentials"));
        }

        AuthService.LoginSessionResult loginResult = authService.createLoginSession(now);
        ResponseCookie sessionCookie = authService.buildSessionCookie(loginResult.rawSessionToken());

        AuthSessionResponse body = new AuthSessionResponse(
            true,
            loginResult.session().username(),
            "admin",
            loginResult.rawCsrfToken(),
            DateTimeUtil.toFixedUtcIsoString(loginResult.session().expiresAt())
        );

        return ResponseEntity.ok()
            .header(HttpHeaders.SET_COOKIE, sessionCookie.toString())
            .body(body);
    }

    @GetMapping("/me")
    public ResponseEntity<?> me(HttpServletRequest httpRequest) {
        AdminSession session = (AdminSession) httpRequest.getAttribute(SecurityAuthInterceptor.ATTR_ADMIN_SESSION);
        String rawSessionToken = (String) httpRequest.getAttribute(SecurityAuthInterceptor.ATTR_RAW_SESSION_TOKEN);

        if (session == null || rawSessionToken == null || rawSessionToken.isEmpty()) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(new ErrorResponse("Authentication required."));
        }

        String csrfToken = authService.deriveCsrfToken(rawSessionToken);
        if (!AuthService.timingResistantEquals(
                AdminSessionRepository.sha256Hex(csrfToken),
                session.csrfTokenHash()
        )) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(new ErrorResponse("Session CSRF context is no longer valid. Please sign in again."));
        }

        AuthSessionResponse body = new AuthSessionResponse(
            true,
            session.username(),
            "admin",
            csrfToken,
            DateTimeUtil.toFixedUtcIsoString(session.expiresAt())
        );
        return ResponseEntity.ok(body);
    }

    @PostMapping("/logout")
    public ResponseEntity<AuthLogoutResponse> logout(HttpServletRequest httpRequest) {
        AdminSession session = (AdminSession) httpRequest.getAttribute(SecurityAuthInterceptor.ATTR_ADMIN_SESSION);
        if (session != null) {
            authService.revokeSession(session.id(), authService.now());
        }

        ResponseCookie clearedCookie = authService.buildClearSessionCookie();
        return ResponseEntity.ok()
            .header(HttpHeaders.SET_COOKIE, clearedCookie.toString())
            .body(new AuthLogoutResponse(false, "Logged out successfully"));
    }
}
