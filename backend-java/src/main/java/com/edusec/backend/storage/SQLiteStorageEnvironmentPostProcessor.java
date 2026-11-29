package com.edusec.backend.storage;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.env.EnvironmentPostProcessor;
import org.springframework.core.Ordered;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.MapPropertySource;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.HashMap;
import java.util.Map;

/**
 * Pre-flight environment processor for SQLite storage.
 *
 * Guarantees:
 * 1. Automatic resolution of Weeny Cloud persistent storage ($WEENY_DATA_DIR/edusec.db).
 * 2. Pre-creation of database parent directories BEFORE HikariCP attempts to establish connections.
 * 3. Preservation of local development defaults (data/edusec.db).
 */
public class SQLiteStorageEnvironmentPostProcessor implements EnvironmentPostProcessor, Ordered {

    private static final Logger log = LoggerFactory.getLogger(SQLiteStorageEnvironmentPostProcessor.class);

    @Override
    public void postProcessEnvironment(ConfigurableEnvironment environment, SpringApplication application) {
        String dbUrl = environment.getProperty("EDUSEC_DB_URL");
        String weenyDataDir = environment.getProperty("WEENY_DATA_DIR");

        String effectiveUrl;
        if (dbUrl != null && !dbUrl.isBlank()) {
            effectiveUrl = dbUrl.trim();
            Map<String, Object> props = new HashMap<>();
            props.put("spring.datasource.url", effectiveUrl);
            environment.getPropertySources().addFirst(new MapPropertySource("edusecExplicitStorageProps", props));
        } else if (weenyDataDir != null && !weenyDataDir.isBlank()) {
            Path weenyDbPath = Paths.get(weenyDataDir.trim(), "edusec.db").toAbsolutePath().normalize();
            effectiveUrl = "jdbc:sqlite:" + weenyDbPath.toString();
            Map<String, Object> props = new HashMap<>();
            props.put("spring.datasource.url", effectiveUrl);
            environment.getPropertySources().addFirst(new MapPropertySource("edusecWeenyStorageProps", props));
            log.info("Detected WEENY_DATA_DIR: Configured persistent SQLite database at {}", effectiveUrl);
        } else {
            effectiveUrl = environment.getProperty("spring.datasource.url", "jdbc:sqlite:data/edusec.db");
        }

        // Ensure database directory exists before connection pool starts
        ensureDirectoryPreflight(effectiveUrl);
    }

    private void ensureDirectoryPreflight(String jdbcUrl) {
        if (jdbcUrl == null || !jdbcUrl.startsWith("jdbc:sqlite:")) {
            return;
        }

        String rawPath = jdbcUrl.substring("jdbc:sqlite:".length()).trim();
        if (rawPath.isEmpty() || ":memory:".equals(rawPath) || rawPath.contains("?mode=memory")) {
            return;
        }

        // Strip query params if present (e.g. ?busy_timeout=5000)
        int queryIdx = rawPath.indexOf('?');
        if (queryIdx > 0) {
            rawPath = rawPath.substring(0, queryIdx);
        }

        try {
            Path path = Paths.get(rawPath).toAbsolutePath().normalize();
            Path parent = path.getParent();
            if (parent != null && !Files.exists(parent)) {
                Files.createDirectories(parent);
                log.info("Created SQLite parent directory: {}", parent);
            }
        } catch (Exception e) {
            log.warn("Could not pre-create SQLite parent directory for '{}': {}", rawPath, e.getMessage());
        }
    }

    @Override
    public int getOrder() {
        return Ordered.HIGHEST_PRECEDENCE + 10;
    }
}
