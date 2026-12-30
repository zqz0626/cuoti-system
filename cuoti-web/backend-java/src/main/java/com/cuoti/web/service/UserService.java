package com.cuoti.web.service;

import com.cuoti.web.config.CuotiSettings;
import com.cuoti.web.config.MongoService;
import com.cuoti.web.security.SessionTokens;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.Updates;
import org.bson.Document;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@Service
public class UserService {

    private static final DateTimeFormatter ISO_MILLIS =
            DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC);
    private static final String DUMMY_SALT = "00000000000000000000000000000000";

    private final MongoService mongo;
    private final CuotiSettings settings;

    public UserService(MongoService mongo, CuotiSettings settings) {
        this.mongo = mongo;
        this.settings = settings;
    }

    public boolean authRequired() {
        if (settings.password() != null && !settings.password().isBlank()) return true;
        if (!mongo.configured() || !mongo.ready()) return false;
        try {
            return users().estimatedDocumentCount() > 0;
        } catch (Exception ignored) {
            return false;
        }
    }

    public MongoCollection<Document> users() {
        return mongo.collection("users");
    }

    public record LoginResult(boolean ok, String reason, Map<String, Object> user) {
        static LoginResult fail(String reason) {
            return new LoginResult(false, reason, null);
        }

        static LoginResult success(Map<String, Object> user) {
            return new LoginResult(true, "", user);
        }
    }

    public LoginResult login(String identifier, String password) {
        String raw = String.valueOf(identifier == null ? "" : identifier).trim();
        List<org.bson.conversions.Bson> clauses = new ArrayList<>();
        if (raw.matches("\\d+")) {
            try {
                long accountId = Long.parseLong(raw);
                if (accountId >= 1) clauses.add(Filters.eq("accountId", accountId));
            } catch (NumberFormatException ignored) {
            }
        }
        if (raw.contains("@")) clauses.add(Filters.eq("emailKey", raw.toLowerCase(Locale.ROOT)));
        Document user = clauses.isEmpty() ? null : users().find(Filters.or(clauses)).first();
        if (user == null) {
            // 保持与存在账号时接近的耗时，避免明显的账号枚举时间差
            SessionTokens.scryptHash(String.valueOf(password == null ? "" : password), DUMMY_SALT);
            return LoginResult.fail("invalid");
        }
        String salt = text(user.get("salt"), "");
        String stored = text(user.get("passwordHash"), text(user.get("hash"), ""));
        if (!SessionTokens.passwordMatches(String.valueOf(password == null ? "" : password), salt, stored)) {
            return LoginResult.fail("invalid");
        }
        String status = text(user.get("status"), "active");
        if ("pending".equals(status)) return LoginResult.fail("pending");
        if (!"active".equals(status)) return LoginResult.fail("disabled");
        Date now = new Date();
        try {
            users().updateOne(Filters.eq("_id", user.get("_id")), Updates.set("lastLoginAt", now));
        } catch (Exception ignored) {
        }
        try {
            Map<String, Object> audit = new LinkedHashMap<>();
            audit.put("at", new Date());
            audit.put("event", "login_success");
            audit.put("userId", user.get("id"));
            audit.put("channel", "password");
            mongo.collection("account_audit").insertOne(BsonValues.toDocument(audit));
        } catch (Exception ignored) {
        }
        user.put("lastLoginAt", now);
        return LoginResult.success(publicUser(user));
    }

    public Map<String, Object> getSessionUser(String id, long sessionVersion) {
        if (id == null || id.isBlank()) return null;
        Document user = users().find(Filters.eq("id", id)).first();
        if (user == null) return null;
        if (!"active".equals(text(user.get("status"), "inactive"))) return null;
        if (number(user.get("sessionVersion")) != sessionVersion) return null;
        return publicUser(user);
    }

    public Map<String, Object> getAccount(String id) {
        if (id == null || id.isBlank()) return null;
        Document user = users().find(Filters.eq("id", id)).first();
        return user == null ? null : publicUser(user);
    }

    public Map<String, Object> publicUser(Document user) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", text(user.get("id"), ""));
        Object accountId = user.get("accountId");
        out.put("accountId", accountId instanceof Number number ? number.longValue() : null);
        out.put("username", text(user.get("username"), ""));
        String displayName = text(user.get("displayName"), "");
        out.put("displayName", displayName.isBlank() ? text(user.get("username"), "") : displayName);
        out.put("role", "super_admin".equals(text(user.get("role"), "")) ? "super_admin" : "user");
        out.put("status", text(user.get("status"), "active"));
        out.put("profile", profile(user.get("profile")));
        out.put("email", text(user.get("email"), ""));
        out.put("emailVerifiedAt", iso(user.get("emailVerifiedAt")));
        out.put("createdAt", iso(user.get("createdAt")));
        out.put("updatedAt", iso(user.get("updatedAt")));
        out.put("lastLoginAt", iso(user.get("lastLoginAt")));
        out.put("sessionVersion", number(user.get("sessionVersion")));
        return out;
    }

    private Map<String, Object> profile(Object raw) {
        Map<String, Object> out = new LinkedHashMap<>();
        Document source = raw instanceof Document document ? document : new Document();
        for (String key : new String[]{"school", "subject", "contact", "bio", "birthday", "avatar"}) {
            out.put(key, text(source.get(key), ""));
        }
        Object crop = source.get("avatarCrop");
        out.put("avatarCrop", crop instanceof Document document ? document : new LinkedHashMap<>());
        return out;
    }

    private static String text(Object value, String fallback) {
        return value == null ? fallback : String.valueOf(value);
    }

    private static long number(Object value) {
        if (value instanceof Number number) return number.longValue();
        try {
            return Long.parseLong(String.valueOf(value));
        } catch (Exception ignored) {
            return 0;
        }
    }

    public static String iso(Object value) {
        if (value == null) return "";
        try {
            if (value instanceof Date date) return ISO_MILLIS.format(date.toInstant());
            if (value instanceof Instant instant) return ISO_MILLIS.format(instant);
            if (value instanceof String text) {
                if (text.isBlank()) return "";
                try {
                    return ISO_MILLIS.format(Instant.parse(text));
                } catch (Exception ignored) {
                    return ISO_MILLIS.format(OffsetDateTime.parse(text).toInstant());
                }
            }
            return "";
        } catch (Exception ignored) {
            return "";
        }
    }
}
