package com.edusec.backend;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.test.web.servlet.MockMvc;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
class ProductionCorsIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void optionsPreflightFromCloudflareFrontendIsAllowed() throws Exception {
        mockMvc.perform(options("/api/v1/health")
                .header(HttpHeaders.ORIGIN, "https://edusec.sauravdhapola17.workers.dev")
                .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "GET")
                .header(HttpHeaders.ACCESS_CONTROL_REQUEST_HEADERS, "authorization,content-type"))
            .andExpect(status().isOk())
            .andExpect(header().string("Access-Control-Allow-Origin", "https://edusec.sauravdhapola17.workers.dev"))
            .andExpect(header().string("Access-Control-Allow-Methods", containsString("GET")))
            .andExpect(header().string("Access-Control-Allow-Methods", containsString("POST")));
    }

    @Test
    void getRequestFromCloudflareFrontendReturnsCorsHeaders() throws Exception {
        mockMvc.perform(get("/api/v1/health")
                .header(HttpHeaders.ORIGIN, "https://edusec.sauravdhapola17.workers.dev"))
            .andExpect(status().isOk())
            .andExpect(header().string("Access-Control-Allow-Origin", "https://edusec.sauravdhapola17.workers.dev"));
    }

    @Test
    void localViteDevelopmentOriginIsPreserved() throws Exception {
        mockMvc.perform(options("/api/v1/events")
                .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "GET"))
            .andExpect(status().isOk())
            .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:5173"));
    }

    @Test
    void disallowedOriginDoesNotReceiveAllowOriginHeader() throws Exception {
        mockMvc.perform(get("/api/v1/health")
                .header(HttpHeaders.ORIGIN, "https://malicious-attacker-domain.org"))
            .andExpect(header().doesNotExist("Access-Control-Allow-Origin"));
    }
}
