package com.cuoti.web.config;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;

import java.nio.file.Files;
import java.nio.file.Path;
import java.security.SecureRandom;
import java.util.HexFormat;

@Configuration
public class CuotiConfig {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    @Bean
    public CuotiSettings cuotiSettings(Environment env) {
        Path home = Path.of(property(env, "cuoti.home", "CUOTI_HOME",
                Path.of(System.getProperty("user.home"), ".cuoti-system").toString())).toAbsolutePath().normalize();
        JsonNode mongoJson = readJson(home.resolve("mongo.json"));

        String mongoUri = property(env, "cuoti.mongo-uri", "MONGODB_URI", "");
        if (mongoUri.isBlank()) mongoUri = text(mongoJson, "uri");
        String mongoDb = property(env, "cuoti.mongo-db", "MONGODB_DB", "");
        if (mongoDb.isBlank()) mongoDb = text(mongoJson, "db");
        if (mongoDb.isBlank()) mongoDb = "cuoti";

        String sessionSecret = property(env, "cuoti.session-secret", "CUOTI_SESSION_SECRET", "");
        if (sessionSecret.isBlank()) {
            byte[] random = new byte[32];
            new SecureRandom().nextBytes(random);
            sessionSecret = HexFormat.of().formatHex(random);
        }
        String password = property(env, "cuoti.password", "CUOTI_PASSWORD", "");
        String username = property(env, "cuoti.username", "CUOTI_USERNAME", "admin");
        String registrationMode = property(env, "cuoti.registration-mode", "CUOTI_REGISTRATION_MODE", "approval");
        String publicDir = resolvePublicDir(property(env, "cuoti.public-dir", "CUOTI_PUBLIC_DIR", "../public"));
        boolean secureCookie = "1".equals(property(env, "cuoti.secure-cookie", "CUOTI_SECURE_COOKIE", ""));
        boolean smtpConfigured = !property(env, "cuoti.smtp-host", "CUOTI_SMTP_HOST", "").isBlank();
        String aiSettingsFile = property(env, "cuoti.ai-settings-file", "CUOTI_AI_SETTINGS_FILE",
                home.resolve("ai-settings.json").toString());
        String aiBaseUrl = property(env, "cuoti.ai-base-url", "CUOTI_AI_BASE_URL", "");
        String aiApiKey = property(env, "cuoti.ai-api-key", "CUOTI_AI_API_KEY", "");
        String aiModel = property(env, "cuoti.ai-model", "CUOTI_AI_MODEL", "");
        return new CuotiSettings(home, mongoUri, mongoDb, sessionSecret, username, password,
                registrationMode, publicDir, secureCookie, smtpConfigured,
                aiSettingsFile, aiBaseUrl, aiApiKey, aiModel);
    }

    private static String property(Environment env, String springKey, String envKey, String fallback) {
        String value = env.getProperty(springKey);
        if (value == null || value.isBlank()) value = env.getProperty(envKey);
        return value == null || value.isBlank() ? fallback : value;
    }

    private static JsonNode readJson(Path file) {
        try {
            return Files.isRegularFile(file) ? MAPPER.readTree(Files.readString(file)) : MAPPER.createObjectNode();
        } catch (Exception ignored) {
            return MAPPER.createObjectNode();
        }
    }

    private static String text(JsonNode node, String field) {
        JsonNode value = node == null ? null : node.get(field);
        return value == null || value.isNull() ? "" : value.asText("");
    }

    private static String resolvePublicDir(String configured) {
        Path candidate = Path.of(configured).toAbsolutePath().normalize();
        if (Files.isDirectory(candidate)) return candidate.toString();
        for (String fallback : new String[]{"../public", "public", "cuoti-web/public"}) {
            Path path = Path.of(fallback).toAbsolutePath().normalize();
            if (Files.isDirectory(path)) return path.toString();
        }
        return candidate.toString();
    }
}
