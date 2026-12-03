package com.edusec.backend.auth;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.SpringApplication;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class LocalEnvEnvironmentPostProcessorTest {

    @TempDir
    Path tempDir;

    @Test
    void loadsLocalEnvFilePreservingBcryptDollarsWithoutShellExpansion() throws Exception {
        String runtimePass = "ephemeral-" + UUID.randomUUID();
        String bcrypt2b = new BCryptPasswordEncoder(BCryptPasswordEncoder.BCryptVersion.$2B, 4).encode(runtimePass);

        Path envFile = tempDir.resolve(".env.local");
        Files.writeString(envFile, """
            # Comment line should be ignored
            PORT=8085
            export EDUSEC_ADMIN_USERNAME=local_dev_admin
            EDUSEC_ADMIN_PASSWORD_HASH='%s'
            SPRING_PROFILES_ACTIVE=prod
            EDUSEC_SESSION_COOKIE_NAME=edusec_session
            EDUSEC_SESSION_COOKIE_SECURE=false
            """.formatted(bcrypt2b), StandardCharsets.UTF_8);

        StandardEnvironment env = new StandardEnvironment();
        LocalEnvEnvironmentPostProcessor processor = new LocalEnvEnvironmentPostProcessor(envFile);
        processor.postProcessEnvironment(env, new SpringApplication());

        assertEquals("8085", env.getProperty("PORT"));
        assertEquals("local_dev_admin", env.getProperty("EDUSEC_ADMIN_USERNAME"));
        assertEquals(bcrypt2b, env.getProperty("EDUSEC_ADMIN_PASSWORD_HASH"));
        assertTrue(env.getProperty("EDUSEC_ADMIN_PASSWORD_HASH", "").startsWith("$2b$"));
        assertTrue(new BCryptPasswordEncoder().matches(runtimePass, env.getProperty("EDUSEC_ADMIN_PASSWORD_HASH")));
        assertEquals("edusec_session", env.getProperty("EDUSEC_SESSION_COOKIE_NAME"));
        assertEquals("false", env.getProperty("EDUSEC_SESSION_COOKIE_SECURE"));
        // Forbidden profile override in .env.local must be ignored
        assertNull(env.getProperty("SPRING_PROFILES_ACTIVE"));
    }

    @Test
    void osEnvironmentVariablesAlwaysOverrideLocalEnvFile() throws Exception {
        Path envFile = tempDir.resolve(".env.local");
        Files.writeString(envFile, """
            EDUSEC_ADMIN_USERNAME=file_admin
            PORT=8085
            """, StandardCharsets.UTF_8);

        StandardEnvironment env = new StandardEnvironment();
        env.getPropertySources().replace(
            StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME,
            new MapPropertySource(
                StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME,
                Map.of("EDUSEC_ADMIN_USERNAME", "os_env_admin")
            )
        );

        LocalEnvEnvironmentPostProcessor processor = new LocalEnvEnvironmentPostProcessor(envFile);
        processor.postProcessEnvironment(env, new SpringApplication());

        assertEquals("os_env_admin", env.getProperty("EDUSEC_ADMIN_USERNAME"));
        assertEquals("8085", env.getProperty("PORT"));
    }

    @Test
    void skipsLocalEnvInProductionPostgresProxyOrDisabledEnvironments() throws Exception {
        Path envFile = tempDir.resolve(".env.local");
        Files.writeString(envFile, "EDUSEC_ADMIN_USERNAME=should_never_load\n", StandardCharsets.UTF_8);
        LocalEnvEnvironmentPostProcessor processor = new LocalEnvEnvironmentPostProcessor(envFile);

        // 1. prod profile
        StandardEnvironment prodEnv = new StandardEnvironment();
        prodEnv.setActiveProfiles("prod");
        processor.postProcessEnvironment(prodEnv, new SpringApplication());
        assertFalse(prodEnv.getPropertySources().contains(LocalEnvEnvironmentPostProcessor.PROPERTY_SOURCE_NAME));

        // 2. production profile via property
        StandardEnvironment productionPropEnv = new StandardEnvironment();
        productionPropEnv.getPropertySources().addFirst(
            new MapPropertySource("test", Map.of("spring.profiles.active", "production"))
        );
        processor.postProcessEnvironment(productionPropEnv, new SpringApplication());
        assertFalse(productionPropEnv.getPropertySources().contains(LocalEnvEnvironmentPostProcessor.PROPERTY_SOURCE_NAME));

        // 3. PostgreSQL JDBC URL
        StandardEnvironment pgEnv = new StandardEnvironment();
        pgEnv.getPropertySources().addFirst(
            new MapPropertySource("test", Map.of("EDUSEC_DB_URL", "jdbc:postgresql://neon.example:5432/edusec"))
        );
        processor.postProcessEnvironment(pgEnv, new SpringApplication());
        assertFalse(pgEnv.getPropertySources().contains(LocalEnvEnvironmentPostProcessor.PROPERTY_SOURCE_NAME));

        // 4. Proxy secret required
        StandardEnvironment proxyEnv = new StandardEnvironment();
        proxyEnv.getPropertySources().addFirst(
            new MapPropertySource("test", Map.of("EDUSEC_PROXY_REQUIRE_SECRET", "true"))
        );
        processor.postProcessEnvironment(proxyEnv, new SpringApplication());
        assertFalse(proxyEnv.getPropertySources().contains(LocalEnvEnvironmentPostProcessor.PROPERTY_SOURCE_NAME));

        // 5. Render host marker
        StandardEnvironment renderEnv = new StandardEnvironment();
        renderEnv.getPropertySources().addFirst(
            new MapPropertySource("test", Map.of("RENDER", "true"))
        );
        processor.postProcessEnvironment(renderEnv, new SpringApplication());
        assertFalse(renderEnv.getPropertySources().contains(LocalEnvEnvironmentPostProcessor.PROPERTY_SOURCE_NAME));

        // 6. Explicitly disabled (e.g. test suite)
        StandardEnvironment disabledEnv = new StandardEnvironment();
        disabledEnv.getPropertySources().addFirst(
            new MapPropertySource("test", Map.of(LocalEnvEnvironmentPostProcessor.LOCAL_ENV_ENABLED_PROPERTY, "false"))
        );
        processor.postProcessEnvironment(disabledEnv, new SpringApplication());
        assertNull(disabledEnv.getProperty("EDUSEC_ADMIN_USERNAME"));
    }
}
