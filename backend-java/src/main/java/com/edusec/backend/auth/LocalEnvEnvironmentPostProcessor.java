package com.edusec.backend.auth;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.EnvironmentPostProcessor;
import org.springframework.boot.SpringApplication;
import org.springframework.core.Ordered;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.MutablePropertySources;
import org.springframework.core.env.StandardEnvironment;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Loads gitignored local-development defaults from {@code .env.local} strictly in
 * non-production local environments, with lower precedence than OS environment variables
 * and JVM system properties.
 */
public class LocalEnvEnvironmentPostProcessor implements EnvironmentPostProcessor, Ordered {

    private static final Logger log = LoggerFactory.getLogger(LocalEnvEnvironmentPostProcessor.class);

    public static final String PROPERTY_SOURCE_NAME = "edusecLocalEnvFile";
    public static final String LOCAL_ENV_ENABLED_PROPERTY = "edusec.auth.local-env.enabled";

    private static final Set<String> FORBIDDEN_IN_LOCAL_FILE = Set.of(
        "SPRING_PROFILES_ACTIVE",
        "spring.profiles.active"
    );

    private final List<Path> candidateFiles;

    public LocalEnvEnvironmentPostProcessor() {
        this(
            Paths.get(".env.local"),
            Paths.get("backend-java", ".env.local")
        );
    }

    public LocalEnvEnvironmentPostProcessor(Path... candidateFiles) {
        this.candidateFiles = Arrays.asList(candidateFiles);
    }

    @Override
    public void postProcessEnvironment(ConfigurableEnvironment environment, SpringApplication application) {
        if (shouldSkip(environment)) {
            return;
        }

        Path envFile = findFirstExistingFile();
        if (envFile == null) {
            return;
        }

        try {
            List<String> lines = Files.readAllLines(envFile, StandardCharsets.UTF_8);
            Map<String, Object> parsed = parseEnvLines(lines);
            if (parsed.isEmpty()) {
                return;
            }

            MutablePropertySources sources = environment.getPropertySources();
            MapPropertySource localSource = new MapPropertySource(PROPERTY_SOURCE_NAME, parsed);
            if (sources.contains(StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME)) {
                sources.addAfter(StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME, localSource);
            } else {
                sources.addLast(localSource);
            }
            log.info("Loaded {} local development setting(s) from {}", parsed.size(), envFile.normalize());
        } catch (IOException e) {
            log.warn("Unable to read local env file {}: {}", envFile.normalize(), e.getMessage());
        }
    }

    boolean shouldSkip(ConfigurableEnvironment environment) {
        String enabledFlag = environment.getProperty(LOCAL_ENV_ENABLED_PROPERTY, "true");
        if ("false".equalsIgnoreCase(enabledFlag.trim())) {
            return true;
        }

        if (isProductionProfile(environment)) {
            return true;
        }

        if (isTrue(environment.getProperty("RENDER"))
            || !isBlank(environment.getProperty("RENDER_SERVICE_ID"))) {
            return true;
        }

        String dbUrl = firstNonBlank(
            environment.getProperty("EDUSEC_DB_URL"),
            environment.getProperty("spring.datasource.url")
        );
        if (dbUrl != null && dbUrl.toLowerCase(Locale.ROOT).startsWith("jdbc:postgresql:")) {
            return true;
        }

        if (isTrue(environment.getProperty("EDUSEC_PROXY_REQUIRE_SECRET"))
            || isTrue(environment.getProperty("edusec.security.proxy.require-secret"))) {
            return true;
        }

        return false;
    }

    private Path findFirstExistingFile() {
        for (Path candidate : candidateFiles) {
            if (candidate != null && Files.isRegularFile(candidate)) {
                return candidate;
            }
        }
        return null;
    }

    static Map<String, Object> parseEnvLines(List<String> lines) {
        Map<String, Object> entries = new LinkedHashMap<>();
        if (lines == null) {
            return entries;
        }

        for (String rawLine : lines) {
            if (rawLine == null) {
                continue;
            }
            String line = rawLine.trim();
            if (line.isEmpty() || line.startsWith("#")) {
                continue;
            }
            if (line.startsWith("export ")) {
                line = line.substring("export ".length()).trim();
            }

            int equalsIdx = line.indexOf('=');
            if (equalsIdx <= 0) {
                continue;
            }

            String key = line.substring(0, equalsIdx).trim();
            if (key.isEmpty() || FORBIDDEN_IN_LOCAL_FILE.contains(key)) {
                continue;
            }

            String value = stripOuterQuotes(line.substring(equalsIdx + 1).trim());
            entries.put(key, value);
        }
        return entries;
    }

    private static String stripOuterQuotes(String value) {
        if (value.length() >= 2) {
            char first = value.charAt(0);
            char last = value.charAt(value.length() - 1);
            if ((first == '\'' && last == '\'') || (first == '"' && last == '"')) {
                return value.substring(1, value.length() - 1);
            }
        }
        return value;
    }

    private static boolean isProductionProfile(ConfigurableEnvironment environment) {
        for (String profile : environment.getActiveProfiles()) {
            if (isProdName(profile)) {
                return true;
            }
        }
        String rawActive = firstNonBlank(
            environment.getProperty("spring.profiles.active"),
            environment.getProperty("SPRING_PROFILES_ACTIVE")
        );
        if (rawActive == null) {
            return false;
        }
        return Arrays.stream(rawActive.split(","))
            .map(String::trim)
            .anyMatch(LocalEnvEnvironmentPostProcessor::isProdName);
    }

    private static boolean isProdName(String profile) {
        return profile != null
            && ("prod".equalsIgnoreCase(profile) || "production".equalsIgnoreCase(profile));
    }

    private static boolean isTrue(String value) {
        return value != null && "true".equalsIgnoreCase(value.trim());
    }

    private static boolean isBlank(String value) {
        return value == null || value.trim().isEmpty();
    }

    private static String firstNonBlank(String first, String second) {
        if (!isBlank(first)) {
            return first.trim();
        }
        if (!isBlank(second)) {
            return second.trim();
        }
        return null;
    }

    @Override
    public int getOrder() {
        return Ordered.HIGHEST_PRECEDENCE + 15;
    }
}
