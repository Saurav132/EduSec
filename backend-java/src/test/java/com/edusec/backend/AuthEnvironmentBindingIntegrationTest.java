package com.edusec.backend;

import com.edusec.backend.auth.AuthProperties;
import com.edusec.backend.auth.SecurityAuthInterceptor;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.util.Map;
import java.util.UUID;

import static org.hamcrest.Matchers.is;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Verifies real placeholder-based environment binding from EDUSEC_ADMIN_USERNAME /
 * EDUSEC_ADMIN_PASSWORD_HASH ($2b$ format matching Python bcrypt) through application.properties,
 * AuthProperties, AuthService, AuthController, and /api/v1/auth/me session restoration.
 */
@SpringBootTest(properties = {
    "edusec.auth.enabled=${EDUSEC_AUTH_ENABLED:true}",
    "edusec.auth.admin.username=${EDUSEC_ADMIN_USERNAME:}",
    "edusec.auth.admin.password-hash=${EDUSEC_ADMIN_PASSWORD_HASH:}",
    "edusec.auth.trusted-origins=${EDUSEC_TRUSTED_ORIGINS:http://localhost:5173}",
    "edusec.auth.cookie.name=${EDUSEC_SESSION_COOKIE_NAME:edusec_session}",
    "edusec.auth.cookie.secure=${EDUSEC_SESSION_COOKIE_SECURE:false}",
    "edusec.security.proxy.require-secret=${EDUSEC_PROXY_REQUIRE_SECRET:false}",
    "edusec.auth.local-env.enabled=false"
})
@AutoConfigureMockMvc
class AuthEnvironmentBindingIntegrationTest {

    private static final String TEST_USERNAME = "admin";
    private static final String TEST_PLAINTEXT_PASSWORD = "Dyn-" + UUID.randomUUID();
    private static final String TEST_BCRYPT_2B_HASH =
        new BCryptPasswordEncoder(BCryptPasswordEncoder.BCryptVersion.$2B, 4).encode(TEST_PLAINTEXT_PASSWORD);

    @DynamicPropertySource
    static void registerEnvironmentStyleProperties(DynamicPropertyRegistry registry) {
        registry.add("EDUSEC_AUTH_ENABLED", () -> "true");
        registry.add("EDUSEC_ADMIN_USERNAME", () -> TEST_USERNAME);
        registry.add("EDUSEC_ADMIN_PASSWORD_HASH", () -> TEST_BCRYPT_2B_HASH);
        registry.add("EDUSEC_TRUSTED_ORIGINS", () -> "http://localhost:5173,http://127.0.0.1:5173");
        registry.add("EDUSEC_SESSION_COOKIE_NAME", () -> "edusec_session");
        registry.add("EDUSEC_SESSION_COOKIE_SECURE", () -> "false");
        registry.add("EDUSEC_PROXY_REQUIRE_SECRET", () -> "false");
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private AuthProperties authProperties;

    @Autowired
    private ObjectMapper objectMapper;

    @BeforeEach
    void cleanSessions() {
        jdbcTemplate.execute("DELETE FROM admin_sessions;");
    }

    @Test
    void environmentVariablesBindToAuthPropertiesWithTwoBBcryptHash() {
        assertTrue(authProperties.isEnabled());
        assertEquals(TEST_USERNAME, authProperties.getAdmin().getUsername());
        assertEquals(TEST_BCRYPT_2B_HASH, authProperties.getAdmin().getPasswordHash());
        assertTrue(authProperties.getAdmin().getPasswordHash().startsWith("$2b$"));
        assertEquals("edusec_session", authProperties.getCookie().getName());
        assertFalse(authProperties.getCookie().isSecure());
    }

    @Test
    void rejectsWrongPasswordAndWrongUsernameWithUnauthorized() throws Exception {
        String wrongPasswordBody = objectMapper.writeValueAsString(Map.of(
            "username", TEST_USERNAME,
            "password", "wrong-password-123"
        ));

        mockMvc.perform(post("/api/v1/auth/login")
                .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                .header("X-Forwarded-For", "198.51.100.201")
                .contentType(MediaType.APPLICATION_JSON)
                .content(wrongPasswordBody))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.detail", is("Invalid authentication credentials")));

        String wrongUsernameBody = objectMapper.writeValueAsString(Map.of(
            "username", "not_admin",
            "password", TEST_PLAINTEXT_PASSWORD
        ));

        mockMvc.perform(post("/api/v1/auth/login")
                .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                .header("X-Forwarded-For", "198.51.100.202")
                .contentType(MediaType.APPLICATION_JSON)
                .content(wrongUsernameBody))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.detail", is("Invalid authentication credentials")));
    }

    @Test
    void validLoginCreatesSessionCookieAndAuthenticatesAuthMeThenLogoutRevokes() throws Exception {
        String validBody = objectMapper.writeValueAsString(Map.of(
            "username", TEST_USERNAME,
            "password", TEST_PLAINTEXT_PASSWORD
        ));

        MvcResult loginResult = mockMvc.perform(post("/api/v1/auth/login")
                .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                .header("X-Forwarded-For", "198.51.100.203")
                .contentType(MediaType.APPLICATION_JSON)
                .content(validBody))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.authenticated", is(true)))
            .andExpect(jsonPath("$.username", is(TEST_USERNAME)))
            .andExpect(jsonPath("$.role", is("admin")))
            .andReturn();

        String setCookie = loginResult.getResponse().getHeader(HttpHeaders.SET_COOKIE);
        assertNotNull(setCookie);
        assertTrue(setCookie.startsWith("edusec_session="));

        String rawToken = setCookie.substring("edusec_session=".length()).split(";", 2)[0];
        Cookie sessionCookie = new Cookie("edusec_session", rawToken);
        JsonNode loginJson = objectMapper.readTree(loginResult.getResponse().getContentAsString());
        String csrfToken = loginJson.get("csrf_token").asString();

        mockMvc.perform(get("/api/v1/auth/me").cookie(sessionCookie))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.authenticated", is(true)))
            .andExpect(jsonPath("$.username", is(TEST_USERNAME)))
            .andExpect(jsonPath("$.csrf_token", is(csrfToken)));

        mockMvc.perform(post("/api/v1/auth/logout")
                .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                .header(SecurityAuthInterceptor.HEADER_CSRF_TOKEN, csrfToken)
                .cookie(sessionCookie))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.authenticated", is(false)));

        mockMvc.perform(get("/api/v1/auth/me").cookie(sessionCookie))
            .andExpect(status().isUnauthorized());
    }
}
