package com.cuoti.web;

import com.cuoti.web.security.SessionTokens;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mongodb.client.MongoClient;
import com.mongodb.client.MongoClients;
import com.mongodb.client.MongoDatabase;
import org.bson.Document;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.PrintWriter;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 登录与验证全链路集成测试（真实 MongoDB 临时库 + 临时 home + 本地假 SMTP 服务器）：
 * 注册邮箱验证码与审批、邮箱验证码登录、登录后修改密码（会话版本升级使旧 cookie 失效）、找回密码、
 * 个人资料更新与头像上传/替换/读取、身份修改转申请、未登录拦截。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class AuthVerificationIntegrationTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final HttpClient HTTP = HttpClient.newHttpClient();
    private static final String MONGO_URI = firstNonBlank(
            System.getenv("CUOTI_TEST_MONGODB_URI"), System.getenv("MONGODB_URI"), "mongodb://127.0.0.1:27017");
    private static final String DB_NAME = "cuoti_java_auth_test_" + System.currentTimeMillis() + "_"
            + Long.toString(System.nanoTime() & 0xffffff, 16);
    private static final String SECRET = "java-auth-verification-secret";
    private static final String SALT = "0123456789abcdef0123456789abcdef";
    private static final String ADMIN_PASSWORD = "AdminPass123";
    private static final String USER_PASSWORD = "UserPass123";
    private static final Path HOME;
    private static final Path ROOT;
    private static final FakeSmtp SMTP;

    static {
        try {
            HOME = Files.createTempDirectory("cuoti-java-auth-");
            ROOT = Files.createDirectories(HOME.resolve("library"));
            Files.writeString(HOME.resolve("config.json"),
                    "{\"root\":\"" + ROOT.toString().replace("\\", "\\\\") + "\"}");
            SMTP = new FakeSmtp();
        } catch (IOException error) {
            throw new IllegalStateException(error);
        }
    }

    @LocalServerPort
    private int port;

    private MongoClient rawClient;
    private MongoDatabase db;
    private boolean mongoAvailable = true;

    private record Resp(int status, String body, String setCookie, String contentType) {
    }

    private static String firstNonBlank(String... values) {
        for (String value : values) {
            if (value != null && !value.isBlank()) return value;
        }
        return "";
    }

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("cuoti.mongo-uri", () -> MONGO_URI);
        registry.add("cuoti.mongo-db", () -> DB_NAME);
        registry.add("cuoti.home", HOME::toString);
        registry.add("cuoti.password", () -> "");
        registry.add("cuoti.session-secret", () -> SECRET);
        registry.add("cuoti.registration-mode", () -> "approval");
        registry.add("cuoti.public-dir", () -> Path.of("../public").toAbsolutePath().normalize().toString());
    }

    @BeforeAll
    void setUp() {
        System.setProperty("CUOTI_SMTP_HOST", "127.0.0.1");
        System.setProperty("CUOTI_SMTP_PORT", String.valueOf(SMTP.port()));
        System.setProperty("CUOTI_SMTP_SECURE", "0");
        System.setProperty("CUOTI_SMTP_STARTTLS", "0");
        System.setProperty("CUOTI_SMTP_USER", "smtp-user");
        System.setProperty("CUOTI_SMTP_PASS", "smtp-pass");
        System.setProperty("CUOTI_SMTP_FROM", "错题系统 <noreply@example.com>");
        System.setProperty("CUOTI_SMTP_TIMEOUT_MS", "5000");
        try {
            rawClient = MongoClients.create(MONGO_URI);
            rawClient.getDatabase(DB_NAME).runCommand(new Document("ping", 1));
            db = rawClient.getDatabase(DB_NAME);
            db.drop();
        } catch (Exception error) {
            mongoAvailable = false;
            return;
        }
        Date now = new Date();
        seedUser("u_admin", 1, "admin", "管理员", "super_admin", "active", "admin@example.com", ADMIN_PASSWORD, now);
        seedUser("u_user", 2, "user1", "普通用户", "user", "active", "user@example.com", USER_PASSWORD, now);
    }

    private void seedUser(String id, int accountId, String username, String displayName, String role, String status,
                          String email, String password, Date now) {
        db.getCollection("users").insertOne(new Document()
                .append("id", id)
                .append("accountId", accountId)
                .append("username", username)
                .append("usernameKey", username)
                .append("displayName", displayName)
                .append("email", email)
                .append("emailKey", email)
                .append("emailVerifiedAt", now)
                .append("role", role)
                .append("status", status)
                .append("profile", new Document())
                .append("createdAt", now)
                .append("updatedAt", now)
                .append("sessionVersion", 0)
                .append("salt", SALT)
                .append("passwordHash", SessionTokens.scryptHash(password, SALT)));
    }

    @AfterAll
    void tearDown() {
        SMTP.close();
        for (String key : List.of("CUOTI_SMTP_HOST", "CUOTI_SMTP_PORT", "CUOTI_SMTP_SECURE", "CUOTI_SMTP_STARTTLS",
                "CUOTI_SMTP_USER", "CUOTI_SMTP_PASS", "CUOTI_SMTP_FROM", "CUOTI_SMTP_TIMEOUT_MS")) {
            System.clearProperty(key);
        }
        if (rawClient != null) {
            try {
                rawClient.getDatabase(DB_NAME).drop();
            } catch (Exception ignored) {
            }
            try {
                rawClient.close();
            } catch (Exception ignored) {
            }
        }
        try (var paths = Files.walk(HOME)) {
            paths.sorted(Comparator.reverseOrder()).forEach(path -> {
                try {
                    Files.deleteIfExists(path);
                } catch (IOException ignored) {
                }
            });
        } catch (IOException ignored) {
        }
    }

    private void requireMongo() {
        Assumptions.assumeTrue(mongoAvailable, "MongoDB 不可达，跳过登录/验证集成测试");
    }

    private Resp request(String method, String path, Object body, String cookie, String clientIp) {
        try {
            HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path));
            if (cookie != null && !cookie.isEmpty()) builder.header("Cookie", cookie);
            builder.header("X-Forwarded-For", clientIp == null ? "203.0.113.1" : clientIp);
            if (body != null) {
                builder.header("Content-Type", "application/json");
                builder.method(method, HttpRequest.BodyPublishers.ofString(MAPPER.writeValueAsString(body)));
            } else {
                builder.method(method, HttpRequest.BodyPublishers.noBody());
            }
            HttpResponse<String> response = HTTP.send(builder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            return new Resp(response.statusCode(), response.body(),
                    response.headers().firstValue("set-cookie").orElse(""),
                    response.headers().firstValue("content-type").orElse(""));
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }

    private Resp get(String path, String cookie) {
        return request("GET", path, null, cookie, null);
    }

    private Resp post(String path, Object body, String cookie, String clientIp) {
        return request("POST", path, body, cookie, clientIp);
    }

    private Resp patch(String path, Object body, String cookie) {
        return request("PATCH", path, body, cookie, null);
    }

    private JsonNode json(Resp response) {
        try {
            return MAPPER.readTree(response.body());
        } catch (IOException error) {
            throw new IllegalArgumentException("非 JSON 响应: " + response.status() + " " + response.body(), error);
        }
    }

    private String errorOf(Resp response) {
        return json(response).path("error").asText();
    }

    private static Map<String, Object> mapOf(Object... pairs) {
        Map<String, Object> map = new LinkedHashMap<>();
        for (int index = 0; index < pairs.length; index += 2) map.put(String.valueOf(pairs[index]), pairs[index + 1]);
        return map;
    }

    private static String cookieOf(Resp response) {
        String raw = response.setCookie();
        assertTrue(raw.contains("cuoti_session="), "响应缺少会话 cookie：" + raw + " / " + response.body());
        return raw.split(";", 2)[0];
    }

    private Resp login(String identifier, String password) {
        return post("/api/login", mapOf("username", identifier, "password", password), null, null);
    }

    private String loginCookie(String identifier, String password) {
        Resp response = login(identifier, password);
        assertEquals(200, response.status(), response.body());
        return cookieOf(response);
    }

    private String lastCode() {
        List<String> messages = SMTP.messages();
        assertFalse(messages.isEmpty(), "假 SMTP 没有收到邮件");
        String raw = messages.get(messages.size() - 1);
        int split = raw.indexOf("\n\n");
        assertTrue(split >= 0, "邮件没有正文：" + raw);
        String body = raw.substring(split + 2).replaceAll("\\s+", "");
        String decoded;
        try {
            decoded = new String(Base64.getDecoder().decode(body), StandardCharsets.UTF_8);
        } catch (Exception error) {
            throw new IllegalStateException("无法解码验证码邮件正文: " + raw, error);
        }
        Matcher matcher = Pattern.compile("验证码：(\\d{6})").matcher(decoded);
        assertTrue(matcher.find(), "邮件正文中找不到验证码：" + decoded);
        return matcher.group(1);
    }

    private static String wrongCode(String code) {
        return "000000".equals(code) ? "111111" : "000000";
    }

    @Test
    void registrationVerificationPasswordProfileAndAvatarFlows() throws Exception {
        requireMongo();

        // ---- 配置：邮件已配置、注册开放（approval 模式）----
        Resp config = get("/api/auth/config", null);
        assertEquals(200, config.status(), config.body());
        JsonNode configData = json(config).path("data");
        assertTrue(configData.path("authRequired").asBoolean());
        assertTrue(configData.path("accountsReady").asBoolean());
        assertTrue(configData.path("emailConfigured").asBoolean());
        assertTrue(configData.path("registrationEnabled").asBoolean());
        assertEquals("approval", configData.path("registrationMode").asText());
        assertTrue(configData.path("registrationEmailRequired").asBoolean());

        // ---- 注册：邮箱验证码 ----
        String regIp = "203.0.113.10";
        Resp sent = post("/api/register/email/send", mapOf("email", "new@example.com"), null, regIp);
        assertEquals(200, sent.status(), sent.body());
        assertTrue(json(sent).at("/data/sent").asBoolean());
        assertTrue(json(sent).path("data").path("message").asText().contains("如果该邮箱可以注册"));
        String registerCode = lastCode();
        assertTrue(registerCode.matches("\\d{6}"));
        Resp cooldown = post("/api/register/email/send", mapOf("email", "new@example.com"), null, regIp);
        assertEquals(429, cooldown.status(), cooldown.body());
        assertTrue(errorOf(cooldown).contains("验证码刚刚发送过，请"), errorOf(cooldown));
        Resp badEmail = post("/api/register/email/send", mapOf("email", "not-an-email"), null, regIp);
        assertEquals(400, badEmail.status(), badEmail.body());
        assertEquals("邮箱格式不正确", errorOf(badEmail));

        Resp wrongRegister = post("/api/register", mapOf("displayName", "新用户", "email", "new@example.com",
                "password", "NewPass123", "emailCode", wrongCode(registerCode)), null, regIp);
        assertEquals(400, wrongRegister.status(), wrongRegister.body());
        assertEquals("验证码不正确，请检查后重试", errorOf(wrongRegister));
        Resp registered = post("/api/register", mapOf("displayName", "新用户", "email", "new@example.com",
                "password", "NewPass123", "emailCode", registerCode), null, regIp);
        assertEquals(201, registered.status(), registered.body());
        assertTrue(json(registered).at("/data/pending").asBoolean());
        assertEquals("注册申请已提交，等待超级管理员审批", json(registered).path("data").path("message").asText());
        assertEquals(3, json(registered).path("data").path("accountId").asInt());
        Document newUser = db.getCollection("users").find(new Document("emailKey", "new@example.com")).first();
        assertNotNull(newUser, "注册用户未写入");
        String newUserId = newUser.getString("id");
        assertEquals("pending", newUser.getString("status"));
        assertEquals("user", newUser.getString("role"));
        assertEquals("new@example.com", newUser.getString("email"));
        assertNotNull(newUser.get("emailVerifiedAt"));
        assertEquals(0, newUser.get("sessionVersion", Number.class).intValue());
        assertEquals(32, newUser.getString("salt").length());
        assertEquals("新用户", newUser.getString("displayName"));
        assertNotNull(db.getCollection("account_audit").find(new Document("event", "registration_created")
                .append("userId", newUserId)).first());
        assertNotNull(db.getCollection("account_audit").find(new Document("event", "verification_sent")).first());

        // 另一个 IP 验证注册校验错误（避免触发注册频率限制）
        String regIp2 = "203.0.113.11";
        Resp noName = post("/api/register", mapOf("displayName", " ", "email", "x@example.com",
                "password", "LongEnough1", "emailCode", "123456"), null, regIp2);
        assertEquals(400, noName.status(), noName.body());
        assertEquals("请填写显示名或姓名", errorOf(noName));
        Resp shortPassword = post("/api/register", mapOf("displayName", "短密码", "email", "y@example.com",
                "password", "short", "emailCode", "123456"), null, regIp2);
        assertEquals(400, shortPassword.status(), shortPassword.body());
        assertEquals("密码至少需要 8 个字符", errorOf(shortPassword));
        Resp duplicateEmail = post("/api/register", mapOf("displayName", "重复", "email", "new@example.com",
                "password", "LongEnough1", "emailCode", "123456"), null, regIp2);
        assertEquals(409, duplicateEmail.status(), duplicateEmail.body());
        assertEquals("该邮箱已被注册", errorOf(duplicateEmail));
        int messageCount = SMTP.messages().size();
        Resp existingSend = post("/api/register/email/send", mapOf("email", "new@example.com"), null, regIp2);
        assertEquals(200, existingSend.status(), existingSend.body());
        assertTrue(json(existingSend).at("/data/sent").asBoolean());
        assertEquals(messageCount, SMTP.messages().size(), "已注册邮箱不应再发送注册验证码");

        // 待审批账号不能密码登录
        Resp pendingLogin = login("new@example.com", "NewPass123");
        assertEquals(403, pendingLogin.status(), pendingLogin.body());
        assertEquals("账号正在等待超级管理员审批", errorOf(pendingLogin));

        // 超管审批通过后可以登录
        String adminCookie = loginCookie("1", ADMIN_PASSWORD);
        Resp approved = post("/api/admin/users/review", mapOf("id", newUserId, "action", "approve"), adminCookie, null);
        assertEquals(200, approved.status(), approved.body());
        assertEquals("active", json(approved).path("data").path("status").asText());
        assertNotNull(db.getCollection("account_audit").find(new Document("event", "registration_approved")
                .append("userId", newUserId)).first());
        String passwordCookie = loginCookie("new@example.com", "NewPass123");

        // ---- 邮箱验证码登录 ----
        String loginIp = "203.0.113.12";
        Resp loginCodeSent = post("/api/auth/login-code/send", mapOf("identifier", "new@example.com"), null, loginIp);
        assertEquals(200, loginCodeSent.status(), loginCodeSent.body());
        assertTrue(json(loginCodeSent).at("/data/sent").asBoolean());
        assertEquals("如果该已验证邮箱已绑定账号，登录验证码已发送", json(loginCodeSent).path("data").path("message").asText());
        String loginCode = lastCode();
        Resp badLoginCode = post("/api/auth/login-code/verify",
                mapOf("identifier", "new@example.com", "code", wrongCode(loginCode)), null, loginIp);
        assertEquals(400, badLoginCode.status(), badLoginCode.body());
        assertEquals("验证码不正确，请检查后重试", errorOf(badLoginCode));
        Resp loginCodeOk = post("/api/auth/login-code/verify",
                mapOf("identifier", "new@example.com", "code", loginCode), null, loginIp);
        assertEquals(200, loginCodeOk.status(), loginCodeOk.body());
        assertEquals("new@example.com", json(loginCodeOk).at("/data/user/email").asText());
        String codeCookie = cookieOf(loginCodeOk);
        assertNotNull(db.getCollection("users").find(new Document("id", newUserId)).first().get("lastLoginAt"));
        assertNotNull(db.getCollection("account_audit").find(new Document("event", "login_code")
                .append("userId", newUserId)).first());
        Resp reusedCode = post("/api/auth/login-code/verify",
                mapOf("identifier", "new@example.com", "code", loginCode), null, loginIp);
        assertEquals(400, reusedCode.status(), reusedCode.body());
        assertEquals("验证码不存在或已过期，请重新发送", errorOf(reusedCode));
        Resp notEmail = post("/api/auth/login-code/send", mapOf("identifier", "newuser"), null, loginIp);
        assertEquals(400, notEmail.status(), notEmail.body());
        assertEquals("登录验证码只支持已验证的邮箱", errorOf(notEmail));
        Resp unknownLogin = post("/api/auth/login-code/verify",
                mapOf("identifier", "nobody@example.com", "code", "123456"), null, loginIp);
        assertEquals(400, unknownLogin.status(), unknownLogin.body());
        assertEquals("验证码不正确或已过期，请重新发送", errorOf(unknownLogin));
        // 登录后 /api/account 带通知配置
        Resp accountInfo = get("/api/account", codeCookie);
        assertEquals(200, accountInfo.status(), accountInfo.body());
        assertTrue(json(accountInfo).at("/notification/emailConfigured").asBoolean());

        // ---- 登录后修改密码（邮箱验证码）----
        Resp changeCodeResp = post("/api/account/password/email-code", null, passwordCookie, null);
        assertEquals(200, changeCodeResp.status(), changeCodeResp.body());
        String changeCode = lastCode();
        Resp wrongCurrent = post("/api/account/password",
                mapOf("currentPassword", "WrongPass123", "newPassword", "NewPass456", "emailCode", changeCode),
                passwordCookie, null);
        assertEquals(400, wrongCurrent.status(), wrongCurrent.body());
        assertEquals("当前密码不正确", errorOf(wrongCurrent));
        Resp shortNew = post("/api/account/password",
                mapOf("currentPassword", "NewPass123", "newPassword", "short", "emailCode", changeCode),
                passwordCookie, null);
        assertEquals(400, shortNew.status(), shortNew.body());
        assertEquals("新密码至少需要 8 个字符", errorOf(shortNew));
        Resp samePassword = post("/api/account/password",
                mapOf("currentPassword", "NewPass123", "newPassword", "NewPass123", "emailCode", changeCode),
                passwordCookie, null);
        assertEquals(400, samePassword.status(), samePassword.body());
        assertEquals("新密码不能和当前密码相同", errorOf(samePassword));
        Resp wrongChangeCode = post("/api/account/password",
                mapOf("currentPassword", "NewPass123", "newPassword", "NewPass456", "emailCode", wrongCode(changeCode)),
                passwordCookie, null);
        assertEquals(400, wrongChangeCode.status(), wrongChangeCode.body());
        assertEquals("验证码不正确，请检查后重试", errorOf(wrongChangeCode));
        Resp changed = post("/api/account/password",
                mapOf("currentPassword", "NewPass123", "newPassword", "NewPass456", "emailCode", changeCode),
                passwordCookie, null);
        assertEquals(200, changed.status(), changed.body());
        assertEquals("新用户", json(changed).path("data").path("displayName").asText());
        String newCookie = cookieOf(changed);
        Document changedUser = db.getCollection("users").find(new Document("id", newUserId)).first();
        assertEquals(1, changedUser.get("sessionVersion", Number.class).intValue());
        assertEquals(401, get("/api/account", passwordCookie).status(), "改密后旧会话应失效");
        assertEquals(200, get("/api/account", newCookie).status(), "改密响应应下发新会话");
        assertEquals(401, login("new@example.com", "NewPass123").status(), "旧密码应失效");
        assertEquals(200, login("new@example.com", "NewPass456").status());
        assertNotNull(db.getCollection("account_audit").find(new Document("event", "password_changed")
                .append("userId", newUserId)).first());
        assertEquals(401, post("/api/account/password", mapOf("currentPassword", "x", "newPassword", "y"), null, null).status());
        assertEquals("需要登录", errorOf(post("/api/account/password", mapOf("currentPassword", "x", "newPassword", "y"), null, null)));

        // ---- 找回密码 ----
        String resetIp = "203.0.113.13";
        Resp resetSent = post("/api/auth/password/send", mapOf("identifier", "new@example.com"), null, resetIp);
        assertEquals(200, resetSent.status(), resetSent.body());
        assertTrue(json(resetSent).path("data").path("message").asText().contains("如果该已验证邮箱已绑定账号"));
        String resetCode = lastCode();
        Resp resetNotEmail = post("/api/auth/password/send", mapOf("identifier", "newuser"), null, resetIp);
        assertEquals(400, resetNotEmail.status(), resetNotEmail.body());
        assertEquals("找回密码请填写已验证的邮箱", errorOf(resetNotEmail));
        Resp resetShort = post("/api/auth/password/reset",
                mapOf("identifier", "new@example.com", "code", resetCode, "newPassword", "short"), null, resetIp);
        assertEquals(400, resetShort.status(), resetShort.body());
        assertEquals("新密码至少需要 8 个字符", errorOf(resetShort));
        Resp resetWrongCode = post("/api/auth/password/reset",
                mapOf("identifier", "new@example.com", "code", wrongCode(resetCode), "newPassword", "ResetPass123"), null, resetIp);
        assertEquals(400, resetWrongCode.status(), resetWrongCode.body());
        assertEquals("验证码不正确，请检查后重试", errorOf(resetWrongCode));
        Resp reset = post("/api/auth/password/reset",
                mapOf("identifier", "new@example.com", "code", resetCode, "newPassword", "ResetPass123"), null, resetIp);
        assertEquals(200, reset.status(), reset.body());
        assertEquals("密码已重置，请使用新密码登录", json(reset).path("data").path("message").asText());
        assertEquals(2, db.getCollection("users").find(new Document("id", newUserId)).first()
                .get("sessionVersion", Number.class).intValue());
        assertEquals(401, login("new@example.com", "NewPass456").status(), "找回密码后旧密码应失效");
        assertEquals(401, get("/api/account", newCookie).status(), "找回密码后旧会话应失效");
        String profileCookie = loginCookie("new@example.com", "ResetPass123");
        assertNotNull(db.getCollection("account_audit").find(new Document("event", "password_reset")
                .append("userId", newUserId)).first());

        // ---- 个人资料与头像 ----
        String pngBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3Q6wAAAABJRU5ErkJggg==";
        byte[] pngBytes = Base64.getDecoder().decode(pngBase64);
        Resp updatedProfile = patch("/api/account", mapOf("displayName", "改名用户", "school", "实验中学", "subject", "数学",
                "contact", "13800000000", "bio", "个人简介", "birthday", "2000-02-29",
                "avatarCrop", mapOf("left", 0.1, "top", 0.2, "width", 0.5, "height", 0.6)), profileCookie);
        assertEquals(200, updatedProfile.status(), updatedProfile.body());
        JsonNode profile = json(updatedProfile).path("data");
        assertEquals("改名用户", profile.path("displayName").asText());
        assertEquals("实验中学", profile.at("/profile/school").asText());
        assertEquals("数学", profile.at("/profile/subject").asText());
        assertEquals("2000-02-29", profile.at("/profile/birthday").asText());
        assertEquals(0.1, profile.at("/profile/avatarCrop/left").asDouble(), 1e-9);
        assertEquals("", profile.at("/profile/avatar").asText());
        assertNotNull(db.getCollection("account_audit").find(new Document("event", "profile_updated")
                .append("userId", newUserId)).first());
        Resp badBirthday = patch("/api/account", mapOf("displayName", "改名用户", "birthday", "2000-13-40"), profileCookie);
        assertEquals(400, badBirthday.status(), badBirthday.body());
        assertEquals("生日日期无效", errorOf(badBirthday));
        Resp futureBirthday = patch("/api/account", mapOf("displayName", "改名用户", "birthday", "2999-01-01"), profileCookie);
        assertEquals(400, futureBirthday.status(), futureBirthday.body());
        assertEquals("生日不能晚于今天", errorOf(futureBirthday));
        Resp malformedBirthday = patch("/api/account", mapOf("displayName", "改名用户", "birthday", "2000/01/01"), profileCookie);
        assertEquals(400, malformedBirthday.status(), malformedBirthday.body());
        assertEquals("生日格式不正确", errorOf(malformedBirthday));
        Resp emptyName = patch("/api/account", mapOf("school", "x"), profileCookie);
        assertEquals(400, emptyName.status(), emptyName.body());
        assertEquals("用户名不能为空", errorOf(emptyName));
        assertEquals(401, patch("/api/account", mapOf("displayName", "x"), null).status());

        Resp avatarSet = patch("/api/account", mapOf("displayName", "改名用户",
                "avatar", "data:image/png;base64," + pngBase64), profileCookie);
        assertEquals(200, avatarSet.status(), avatarSet.body());
        String avatarUrl = json(avatarSet).at("/data/profile/avatar").asText();
        assertTrue(avatarUrl.matches("^/api/account/avatar/[a-f0-9]{24}$"), avatarUrl);
        Resp avatarGet = get(avatarUrl, profileCookie);
        assertEquals(200, avatarGet.status(), avatarGet.body());
        assertTrue(avatarGet.contentType().startsWith("image/png"), avatarGet.contentType());
        assertEquals(401, get(avatarUrl, null).status(), "未登录不能读取头像");
        assertEquals(404, get(avatarUrl, adminCookie).status(), "其他账号不能读取头像");
        assertEquals("头像不存在", errorOf(get(avatarUrl, adminCookie)));

        String gifBase64 = "R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==";
        Resp avatarReplace = patch("/api/account", mapOf("displayName", "改名用户",
                "avatar", "data:image/gif;base64," + gifBase64), profileCookie);
        assertEquals(200, avatarReplace.status(), avatarReplace.body());
        String newAvatarUrl = json(avatarReplace).at("/data/profile/avatar").asText();
        assertNotEquals(avatarUrl, newAvatarUrl);
        assertEquals(404, get(avatarUrl, profileCookie).status(), "替换头像后旧头像应删除");
        Resp gifGet = get(newAvatarUrl, profileCookie);
        assertEquals(200, gifGet.status());
        assertTrue(gifGet.contentType().startsWith("image/gif"), gifGet.contentType());
        long avatarFiles = db.getCollection("account_avatars.files").countDocuments(new Document("metadata.userId", newUserId));
        assertEquals(1L, avatarFiles);
        Resp badAvatar = patch("/api/account", mapOf("displayName", "改名用户",
                "avatar", "data:text/html;base64,AAAA"), profileCookie);
        assertEquals(400, badAvatar.status(), badAvatar.body());
        assertEquals("头像仅支持 PNG、JPG、WebP 或 GIF 图片", errorOf(badAvatar));

        // ---- 身份修改：统一提示走账号申请 ----
        Resp identity = post("/api/account/identities/send-code",
                mapOf("type", "email", "value", "another@example.com"), profileCookie, null);
        assertEquals(403, identity.status(), identity.body());
        assertEquals("修改邮箱需要提交申请并由管理员审核", errorOf(identity));
        Resp identity2 = post("/api/account/identities/verify",
                mapOf("type", "email", "value", "another@example.com", "code", "123456"), profileCookie, null);
        assertEquals(403, identity2.status(), identity2.body());
        assertEquals(401, post("/api/account/identities/send-code", mapOf(), null, null).status());

        assertNotNull(pngBytes);
    }

    /**
     * 极简假 SMTP 服务器：只实现 EHLO / AUTH LOGIN / MAIL FROM / RCPT TO / DATA / QUIT，
     * 收下的邮件原文存进 messages，供测试解析验证码（不校验账号密码，只验证 Java 端 SMTP 流程）。
     */
    private static final class FakeSmtp implements AutoCloseable {
        private final ServerSocket server;
        private final Thread thread;
        private final List<String> messages = Collections.synchronizedList(new ArrayList<>());
        private volatile boolean running = true;

        FakeSmtp() throws IOException {
            server = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
            thread = new Thread(this::acceptLoop, "fake-smtp");
            thread.setDaemon(true);
            thread.start();
        }

        int port() {
            return server.getLocalPort();
        }

        List<String> messages() {
            synchronized (messages) {
                return new ArrayList<>(messages);
            }
        }

        private void acceptLoop() {
            while (running) {
                try (Socket socket = server.accept()) {
                    handle(socket);
                } catch (Exception ignored) {
                }
            }
        }

        private void handle(Socket socket) throws IOException {
            socket.setSoTimeout(10000);
            BufferedReader in = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
            PrintWriter out = new PrintWriter(new OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8), true);
            out.print("220 localhost ESMTP\r\n");
            out.flush();
            String line;
            while ((line = in.readLine()) != null) {
                String upper = line.toUpperCase(Locale.ROOT);
                if (upper.startsWith("EHLO")) {
                    out.print("250-localhost\r\n250-AUTH LOGIN PLAIN\r\n250 OK\r\n");
                } else if (upper.startsWith("HELO") || upper.startsWith("MAIL FROM") || upper.startsWith("RCPT TO")
                        || upper.startsWith("RSET") || upper.startsWith("NOOP")) {
                    out.print("250 OK\r\n");
                } else if (upper.startsWith("AUTH LOGIN")) {
                    if (line.trim().split("\\s+").length <= 2) {
                        out.print("334 VXNlcm5hbWU6\r\n");
                        out.flush();
                        in.readLine();
                    }
                    out.print("334 UGFzc3dvcmQ6\r\n");
                    out.flush();
                    in.readLine();
                    out.print("235 2.7.0 Authentication successful\r\n");
                } else if (upper.startsWith("AUTH")) {
                    out.print("235 2.7.0 Authentication successful\r\n");
                } else if (upper.startsWith("DATA")) {
                    out.print("354 End data with <CR><LF>.<CR><LF>\r\n");
                    out.flush();
                    StringBuilder message = new StringBuilder();
                    String dataLine;
                    while ((dataLine = in.readLine()) != null && !dataLine.equals(".")) {
                        message.append(dataLine).append("\n");
                    }
                    messages.add(message.toString());
                    out.print("250 OK queued\r\n");
                } else if (upper.startsWith("QUIT")) {
                    out.print("221 Bye\r\n");
                    out.flush();
                    break;
                } else {
                    out.print("250 OK\r\n");
                }
                out.flush();
            }
        }

        @Override
        public void close() {
            running = false;
            try {
                server.close();
            } catch (IOException ignored) {
            }
        }
    }
}
