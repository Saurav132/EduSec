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
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import static org.hamcrest.Matchers.is;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = {
    "edusec.auth.enabled=true",
    "edusec.auth.admin.username=local_admin",
    "edusec.auth.admin.password-hash=$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy",
    "edusec.auth.trusted-origins=http://localhost:5173",
    "edusec.auth.cookie.name=edusec_session",
    "edusec.auth.cookie.secure=false",
    "edusec.auth.cookie.same-site=Lax",
    "edusec.security.proxy.require-secret=false"
})
class LocalHttpAuthIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private AuthProperties authProperties;

    @Autowired
    private ObjectMapper objectMapper;

    @BeforeEach
    void setUp() {
        jdbcTemplate.execute("DELETE FROM admin_sessions;");
        authProperties.getAdmin().setPasswordHash(new BCryptPasswordEncoder(4).encode("LocalDevPass!1"));
    }

    @Test
    void localHttpCookieFlowWorksWhenExplicitlyConfigured() throws Exception {
        MvcResult loginResult = mockMvc.perform(post("/api/v1/auth/login")
                .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"local_admin\",\"password\":\"LocalDevPass!1\"}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.authenticated", is(true)))
            .andExpect(jsonPath("$.username", is("local_admin")))
            .andReturn();

        String setCookie = loginResult.getResponse().getHeader(HttpHeaders.SET_COOKIE);
        assertNotNull(setCookie);
        assertTrue(setCookie.startsWith("edusec_session="));
        assertTrue(setCookie.contains("HttpOnly"));
        assertFalse(setCookie.contains("Secure"));
        assertTrue(setCookie.contains("SameSite=Lax"));
        assertTrue(setCookie.contains("Path=/"));

        String rawToken = setCookie.substring("edusec_session=".length()).split(";", 2)[0];
        Cookie cookie = new Cookie("edusec_session", rawToken);
        JsonNode json = objectMapper.readTree(loginResult.getResponse().getContentAsString());
        String csrf = json.get("csrf_token").asString();

        mockMvc.perform(get("/api/v1/auth/me").cookie(cookie))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.username", is("local_admin")))
            .andExpect(jsonPath("$.csrf_token", is(csrf)));

        MvcResult logoutResult = mockMvc.perform(post("/api/v1/auth/logout")
                .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                .header(SecurityAuthInterceptor.HEADER_CSRF_TOKEN, csrf)
                .cookie(cookie))
            .andExpect(status().isOk())
            .andReturn();

        String cleared = logoutResult.getResponse().getHeader(HttpHeaders.SET_COOKIE);
        assertNotNull(cleared);
        assertTrue(cleared.startsWith("edusec_session=;"));
        assertTrue(cleared.contains("Max-Age=0"));
        assertFalse(cleared.contains("Secure"));
    }
}
