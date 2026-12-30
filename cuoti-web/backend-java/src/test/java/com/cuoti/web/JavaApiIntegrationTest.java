package com.cuoti.web;

import com.cuoti.web.security.SessionTokens;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mongodb.client.MongoClient;
import com.mongodb.client.MongoClients;
import org.bson.Document;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 真实 MongoDB 的 Java API 集成测试：临时库 + 临时 CUOTI_HOME，不触碰真实数据。
 * 覆盖：健康检查、鉴权、Node 兼容登录（scrypt + HMAC cookie）、跨语言 cookie 互认、看板计算、静态页面。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class JavaApiIntegrationTest {

    private static final String MONGO_URI = firstNonBlank(
            System.getenv("CUOTI_TEST_MONGODB_URI"), System.getenv("MONGODB_URI"), "mongodb://127.0.0.1:27017");
    private static final String DB_NAME = "cuoti_java_test_" + System.currentTimeMillis();
    private static final String USER_ID = "11111111-2222-3333-4444-555555555555";
    private static final String SALT = "00112233445566778899aabbccddeeff";
    private static final String PASSWORD = "test-password-123";
    private static final String SECRET = "java-test-secret";
    private static final String NODE_SESSION_TOKEN = "4102444800000.11111111-2222-3333-4444-555555555555.0.a8546587de521c038b1995d02b6f0f4af7b5b2d0234ad9c1d2cff5e8661a685d";
    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static Path homeDir;

    @Autowired
    private TestRestTemplate rest;

    private MongoClient rawClient;
    private boolean mongoAvailable = true;

    private static String firstNonBlank(String... values) {
        for (String value : values) {
            if (value != null && !value.isBlank()) return value;
        }
        return "";
    }

    private static synchronized Path home() {
        if (homeDir == null) {
            try {
                homeDir = Files.createTempDirectory("cuoti-java-test-");
                String root = homeDir.resolve("library").toString().replace("\\", "\\\\");
                Files.writeString(homeDir.resolve("config.json"), "{\"root\":\"" + root + "\"}");
            } catch (IOException error) {
                throw new IllegalStateException(error);
            }
        }
        return homeDir;
    }

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("cuoti.mongo-uri", () -> MONGO_URI);
        registry.add("cuoti.mongo-db", () -> DB_NAME);
        registry.add("cuoti.home", () -> home().toString());
        registry.add("cuoti.password", () -> "");
        registry.add("cuoti.session-secret", () -> SECRET);
        registry.add("cuoti.public-dir", () -> Path.of("../public").toAbsolutePath().normalize().toString());
    }

    @BeforeAll
    void seed() {
        try {
            rawClient = MongoClients.create(MONGO_URI);
            rawClient.getDatabase(DB_NAME).runCommand(new Document("ping", 1));
        } catch (Exception error) {
            mongoAvailable = false;
            return;
        }
        rawClient.getDatabase(DB_NAME).drop();
        var db = rawClient.getDatabase(DB_NAME);
        Date now = new Date(1_800_000_000_000L);
        Document user = new Document()
                .append("id", USER_ID)
                .append("accountId", 1)
                .append("username", "admin")
                .append("usernameKey", "admin")
                .append("displayName", "超级管理员")
                .append("role", "super_admin")
                .append("status", "active")
                .append("email", "")
                .append("createdAt", now)
                .append("updatedAt", now)
                .append("sessionVersion", 0)
                .append("salt", SALT)
                .append("passwordHash", SessionTokens.scryptHash(PASSWORD, SALT));
        db.getCollection("users").insertOne(user);
        String today = LocalDate.now().toString();
        db.getCollection("students").insertMany(List.of(
                new Document("_id", USER_ID + ":小明").append("ownerId", USER_ID).append("name", "小明").append("grade", "七上").append("group", "一班"),
                new Document("_id", USER_ID + ":小红").append("ownerId", USER_ID).append("name", "小红").append("grade", "八下").append("group", "")
        ));
        Document wrong = new Document()
                .append("_id", "card_eq")
                .append("ownerId", USER_ID)
                .append("relPath", "card_eq")
                .append("type", "wrong")
                .append("student", "小明")
                .append("grade", "七上")
                .append("date", today)
                .append("topic", "有理数")
                .append("point", "有理数加法")
                .append("cause", "粗心")
                .append("difficulty", "易")
                .append("status", "待分析")
                .append("reviewCount", 2)
                .append("tags", List.of("计算"))
                .append("meta", new Document("grade", "七上").append("source", "手动录入").append("tags", List.of("计算")));
        Document similar = new Document()
                .append("_id", "similar_1")
                .append("ownerId", USER_ID)
                .append("relPath", "similar_1")
                .append("type", "similar")
                .append("student", "")
                .append("date", today)
                .append("topic", "有理数")
                .append("point", "有理数加法")
                .append("cause", "待分析")
                .append("difficulty", "中")
                .append("status", "待分析")
                .append("question", "计算 (-7) + 3")
                .append("answer", "-4")
                .append("analysis", "异号相加")
                .append("similarity", "同法")
                .append("relatedWrongIds", List.of("card_eq"));
        db.getCollection("cards").insertMany(List.of(wrong, similar));
    }

    @AfterAll
    void cleanup() {
        try {
            if (rawClient != null) {
                rawClient.getDatabase(DB_NAME).drop();
                rawClient.close();
            }
        } catch (Exception ignored) {
        }
        try {
            if (homeDir != null && Files.exists(homeDir)) {
                try (var walk = Files.walk(homeDir)) {
                    walk.sorted(Comparator.reverseOrder()).forEach(path -> {
                        try {
                            Files.deleteIfExists(path);
                        } catch (IOException ignored) {
                        }
                    });
                }
            }
        } catch (Exception ignored) {
        }
    }

    private void requireMongo() {
        Assumptions.assumeTrue(mongoAvailable, "MongoDB 不可达，跳过 Java API 集成测试");
    }

    private JsonNode json(ResponseEntity<String> response) {
        try {
            return MAPPER.readTree(response.getBody());
        } catch (Exception error) {
            throw new AssertionError("响应不是 JSON：" + response.getBody(), error);
        }
    }

    private String loginCookie() {
        ResponseEntity<String> response = rest.postForEntity("/api/login",
                Map.of("username", "1", "password", PASSWORD), String.class);
        assertEquals(HttpStatus.OK, response.getStatusCode(), String.valueOf(response.getBody()));
        List<String> setCookies = response.getHeaders().get(HttpHeaders.SET_COOKIE);
        assertNotNull(setCookies);
        String rawCookie = setCookies.get(0);
        assertTrue(rawCookie.contains("cuoti_session="));
        assertTrue(rawCookie.contains("HttpOnly"));
        return rawCookie.split(";", 2)[0];
    }

    private ResponseEntity<String> getWithCookie(String url, String cookie) {
        HttpHeaders headers = new HttpHeaders();
        if (cookie != null) headers.add(HttpHeaders.COOKIE, cookie);
        return rest.exchange(url, HttpMethod.GET, new HttpEntity<>(headers), String.class);
    }

    @Test
    void healthEndpointWorksWithoutLogin() {
        requireMongo();
        ResponseEntity<String> response = rest.getForEntity("/api/health", String.class);
        assertEquals(HttpStatus.OK, response.getStatusCode());
        JsonNode body = json(response);
        assertTrue(body.get("ok").asBoolean());
        assertEquals("ok", body.at("/data/status").asText());
        assertTrue(body.at("/data/mongoReady").asBoolean());
        // MongoDB 可用时，后台任务队列在启动完成后即就绪
        assertTrue(body.at("/data/jobQueueReady").asBoolean());
        assertTrue(body.at("/data/uptimeSeconds").isNumber());
    }

    @Test
    void authConfigAndProtectedEndpoints() {
        requireMongo();
        ResponseEntity<String> config = rest.getForEntity("/api/auth/config", String.class);
        assertEquals(HttpStatus.OK, config.getStatusCode());
        JsonNode configBody = json(config);
        assertTrue(configBody.at("/data/authRequired").asBoolean());
        assertTrue(configBody.at("/data/accountsReady").asBoolean());
        ResponseEntity<String> dashboard = rest.getForEntity("/api/dashboard", String.class);
        assertEquals(HttpStatus.UNAUTHORIZED, dashboard.getStatusCode());
        assertEquals("需要登录", json(dashboard).get("error").asText());
    }

    @Test
    void nodeCompatibleLoginAndDashboard() {
        requireMongo();
        ResponseEntity<String> wrong = rest.postForEntity("/api/login",
                Map.of("username", "1", "password", "wrong-password"), String.class);
        assertEquals(HttpStatus.UNAUTHORIZED, wrong.getStatusCode());
        assertEquals("账号 ID、邮箱或密码不正确", json(wrong).get("error").asText());
        String cookie = loginCookie();
        ResponseEntity<String> account = getWithCookie("/api/account", cookie);
        assertEquals(HttpStatus.OK, account.getStatusCode());
        JsonNode accountBody = json(account);
        assertTrue(accountBody.get("ok").asBoolean());
        assertEquals(1, accountBody.at("/data/accountId").asInt());
        assertEquals("超级管理员", accountBody.at("/data/displayName").asText());
        assertTrue(accountBody.get("authRequired").asBoolean());
        ResponseEntity<String> dashboard = getWithCookie("/api/dashboard", cookie);
        assertEquals(HttpStatus.OK, dashboard.getStatusCode(), String.valueOf(dashboard.getBody()));
        JsonNode body = json(dashboard);
        assertTrue(body.get("ok").asBoolean());
        assertEquals(2, body.at("/data/totals/students").asInt());
        assertEquals(1, body.at("/data/totals/cards").asInt());
        assertEquals(1, body.at("/data/totals/unanalyzed").asInt());
        assertEquals(2, body.at("/data/totals/reviewTotal").asInt());
        assertEquals(1, body.at("/data/totals/similar").asInt());
        assertEquals(2, body.at("/data/students").size());
        assertEquals("小明", body.at("/data/students/0/name").asText());
        assertEquals(1, body.at("/data/students/0/count").asInt());
        assertEquals(1, body.at("/data/students/0/similarCount").asInt());
        assertEquals("card_eq", body.at("/data/students/0/cards/0/relPath").asText());
        assertEquals("similar", body.at("/data/similarQuestions/0/type").asText());
        assertEquals("card_eq", body.at("/data/similarQuestions/0/relatedWrongIds/0").asText());
        assertEquals("card_eq", body.at("/data/similarQuestions/0/relatedWrongs/0/id").asText());
        assertEquals(8, body.at("/data/trend").size());
        assertEquals(1, body.at("/data/topics/0/count").asInt());
    }

    @Test
    void acceptsSessionCookieIssuedByNode() {
        requireMongo();
        ResponseEntity<String> account = getWithCookie("/api/account", "cuoti_session=" + NODE_SESSION_TOKEN);
        assertEquals(HttpStatus.OK, account.getStatusCode(), String.valueOf(account.getBody()));
        JsonNode body = json(account);
        assertEquals(USER_ID, body.at("/data/id").asText());
        assertEquals("super_admin", body.at("/data/role").asText());
    }

    @Test
    void logoutClearsSessionCookie() {
        requireMongo();
        String cookie = loginCookie();
        HttpHeaders headers = new HttpHeaders();
        headers.add(HttpHeaders.COOKIE, cookie);
        ResponseEntity<String> logout = rest.exchange("/api/logout", HttpMethod.POST,
                new HttpEntity<>(headers), String.class);
        assertEquals(HttpStatus.OK, logout.getStatusCode());
        List<String> setCookies = logout.getHeaders().get(HttpHeaders.SET_COOKIE);
        assertNotNull(setCookies);
        assertTrue(setCookies.get(0).contains("Max-Age=0"));
        assertEquals(HttpStatus.OK, getWithCookie("/api/account", cookie).getStatusCode());
    }

    @Test
    void servesVueAppAndLoginPage() {
        requireMongo();
        ResponseEntity<String> loginPage = rest.getForEntity("/login", String.class);
        assertEquals(HttpStatus.OK, loginPage.getStatusCode());
        assertTrue(loginPage.getBody() != null && loginPage.getBody().contains("<html"));
        String cookie = loginCookie();
        ResponseEntity<String> app = getWithCookie("/app/", cookie);
        assertEquals(HttpStatus.OK, app.getStatusCode());
        assertTrue(app.getBody() != null && app.getBody().contains("/app/assets/"));
    }
}
