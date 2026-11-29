package com.edusec.backend.config;

import com.edusec.backend.auth.SecurityAuthInterceptor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.util.Arrays;

/**
 * Web MVC configuration for EduSec REST APIs:
 * 1. Global CORS policy supporting local dev and Cloudflare production origins.
 * 2. Registration of SecurityAuthInterceptor for role-based endpoint protection.
 */
@Configuration
public class CorsConfig implements WebMvcConfigurer {

    @Value("${edusec.cors.allowed-origins:http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174,http://localhost:3000,http://127.0.0.1:3000,https://edusec.sauravdhapola17.workers.dev}")
    private String allowedOriginsConfig;

    private final SecurityAuthInterceptor securityAuthInterceptor;

    public CorsConfig(SecurityAuthInterceptor securityAuthInterceptor) {
        this.securityAuthInterceptor = securityAuthInterceptor;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(securityAuthInterceptor)
            .addPathPatterns("/api/v1/**");
    }

    @Override
    public void addCorsMappings(CorsRegistry registry) {
        String[] origins = Arrays.stream(allowedOriginsConfig.split(","))
            .map(String::trim)
            .filter(s -> !s.isEmpty())
            .toArray(String[]::new);

        registry.addMapping("/**")
            .allowedOrigins(origins)
            .allowedMethods("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS")
            .allowedHeaders(
                "Content-Type",
                "Authorization",
                "X-EduSec-Admin-Key",
                "X-EduSec-Ingest-Key",
                "X-EduSec-API-Key",
                "Accept",
                "Origin",
                "X-Requested-With"
            )
            .exposedHeaders("X-Total-Count")
            .allowCredentials(false)
            .maxAge(3600);
    }
}
