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

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 数据审计详细分栏（第一批）集成测试：
 * /api/superadmin/audit/accounts（筛选/排序/分页/汇总/可选值）与 /api/superadmin/audit/logs（账号审计 + 数据审计合并日志）。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class AuditDetailIntegrationTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final HttpClient HTTP = HttpClient.newHttpClient();
    private static final String MONGO_URI = firstNonBlank(
            System.getenv("CUOTI_TEST_MONGODB_URI"), System.getenv("MONGODB_URI"), "mongodb://127.0.0.1:27017");
    private static final String DB_NAME = "cuoti_java_auditdetail_test_" + System.currentTimeMillis() + "_"
            + Long.toString(System.nanoTime() & 0xffffff, 16);
    private static final String SECRET = "java-audit-detail-secret";
    private static final String SALT = "0123456789abcdef0123456789abcdef";
    private static final String ADMIN_PASSWORD = "AdminPass123";
    private static final String USER_PASSWORD = "UserPass123";
    private static final Path HOME;
    private static final Path ROOT;

    static {
        try {
            HOME = Files.createTempDirectory("cuoti-java-auditdetail-");
            ROOT = Files.createDirectories(HOME.resolve("library"));
            Files.writeString(HOME.resolve("config.json"),
                    "{\"root\":\"" + ROOT.toString().replace("\\", "\\\\") + "\"}");
        } catch (IOException error) {
            throw new IllegalStateException(error);
        }
    }

    @LocalServerPort
    private int port;

    private MongoClient rawClient;
    private MongoDatabase db;
    private boolean mongoAvailable = true;

    private record Resp(int status, String body, String setCookie) {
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
        registry.add("cuoti.public-dir", () -> Path.of("../public").toAbsolutePath().normalize().toString());
    }

    @BeforeAll
    void setUp() {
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
        Date hourAgo = new Date(now.getTime() - 3600_000L);
        seedUser("u_admin", 1, "admin", "管理员", "super_admin", "active", "admin@example.com", ADMIN_PASSWORD, now);
        seedUser("u_a", 2, "user1", "甲老师", "user", "active", "a@example.com", USER_PASSWORD, now);
        seedUser("u_b", 3, "user2", "乙老师", "user", "disabled", "b@example.com", USER_PASSWORD, hourAgo);

        // u_a 的工作区数据（counts）
        db.getCollection("students").insertMany(List.of(
                new Document("_id", "u_a:s1").append("ownerId", "u_a").append("name", "学生一").append("grade", "七上"),
                new Document("_id", "u_a:s2").append("ownerId", "u_a").append("name", "学生二").append("grade", "八上")));
        db.getCollection("cards").insertMany(List.of(
                new Document("_id", "u_a:c1").append("ownerId", "u_a").append("student", "学生一").append("type", "wrong").append("date", "2026-12-01"),
                new Document("_id", "u_a:c2").append("ownerId", "u_a").append("student", "学生一").append("type", "similar").append("date", "2026-12-02"),
                new Document("_id", "u_a:c3").append("ownerId", "u_a").append("student", "学生二").append("type", "wrong").append("date", "2026-12-03")));
        db.getCollection("papers").insertOne(new Document("_id", "u_a:p1").append("ownerId", "u_a").append("student", "学生一")
                .append("title", "组卷一").append("date", "2026-12-01").append("items", List.of()).append("createdAt", now));
        db.getCollection("documents").insertMany(List.of(
                new Document("_id", "u_a:d1").append("ownerId", "u_a").append("student", "学生一").append("type", "学习报告")
                        .append("title", "报告一").append("createdAt", now),
                new Document("_id", "u_a:d2").append("ownerId", "u_a").append("student", "学生一").append("type", "学生画像分析")
                        .append("title", "画像一").append("createdAt", now)));
        db.getCollection("imported_files").insertOne(new Document("_id", "u_a:f1").append("ownerId", "u_a").append("student", "学生一")
                .append("kind", "imported_file").append("name", "导入.pdf").append("title", "导入文件").append("createdAt", now)
                .append("data", new org.bson.types.Binary(new byte[]{1, 2, 3})));

        // 账号审计（account_audit）：u_a 与管理员之间的事件
        db.getCollection("account_audit").insertMany(List.of(
                new Document("event", "login_success").append("userId", "u_a").append("actorId", "u_a").append("channel", "password").append("at", new Date(now.getTime() - 60_000L)),
                new Document("event", "registration_approved").append("userId", "u_a").append("actorId", "u_admin").append("at", new Date(now.getTime() - 120_000L)),
                new Document("event", "superadmin_user_updated").append("userId", "u_a").append("actorId", "u_admin").append("status", "disabled").append("at", new Date(now.getTime() - 180_000L)),
                new Document("event", "account_request_approved").append("userId", "u_a").append("actorId", "u_admin").append("requestId", "areq_1").append("type", "email_change").append("at", new Date(now.getTime() - 240_000L)),
                new Document("event", "verification_sent").append("userId", "u_a").append("purpose", "login_code").append("at", new Date(now.getTime() - 300_000L))));

        // 数据审计日志（data_audit_log）
        db.getCollection("data_audit_log").insertMany(List.of(
                new Document("event", "data_exported").append("actorId", "u_a").append("actorAccountId", 2).append("actorDisplayName", "甲老师")
                        .append("details", new Document("exportId", "export_x").append("counts", new Document("students", 2))).append("at", new Date(now.getTime() - 30_000L)),
                new Document("event", "data_imported").append("actorId", "u_admin").append("actorAccountId", 1).append("actorDisplayName", "管理员")
                        .append("details", new Document("exportId", "export_y").append("targetAccountId", 2)).append("at", new Date(now.getTime() - 90_000L)),
                new Document("event", "account_deleted_archive").append("actorId", "u_admin").append("actorAccountId", 1)
                        .append("details", new Document("archiveId", "audit_arch1").append("targetAccountId", 3).append("targetDisplayName", "乙老师")).append("at", new Date(now.getTime() - 150_000L)),
                new Document("event", "account_deleted_archive").append("actorId", "u_admin").append("actorAccountId", 1)
                        .append("details", new Document("archiveId", "audit_99").append("targetAccountId", 99)).append("at", new Date(now.getTime() - 400_000L))));

        // 归档（用于账户审计日志回退到已注销账号，以及后续归档分栏测试的数据基础）
        db.getCollection("data_audits").insertMany(List.of(
                new Document("_id", "audit_arch1").append("type", "account_deleted").append("hostOwnerId", "u_admin").append("hostAccountId", 1)
                        .append("hostDisplayName", "管理员").append("targetOwnerId", "u_b").append("targetAccountId", 3).append("targetDisplayName", "乙老师")
                        .append("targetEmail", "b@example.com").append("counts", new Document("students", 1).append("cards", 2)).append("totalRecords", 3).append("createdAt", new Date(now.getTime() - 7_200_000L)),
                new Document("_id", "audit_99").append("type", "account_deleted").append("hostOwnerId", "u_admin").append("hostAccountId", 1)
                        .append("hostDisplayName", "管理员").append("targetOwnerId", "u_gone").append("targetAccountId", 99).append("targetDisplayName", "已删账号")
                        .append("targetEmail", "").append("counts", new Document("students", 0)).append("totalRecords", 0).append("createdAt", new Date(now.getTime() - 9_000_000L))));
        db.getCollection("data_audit_records").insertMany(List.of(
                new Document("archiveId", "audit_arch1").append("collection", "students").append("originalId", "s_old")
                        .append("data", new Document("_id", "s_old").append("name", "档案学生").append("grade", "八上").append("group", "2班"))
                        .append("createdAt", now),
                new Document("archiveId", "audit_arch1").append("collection", "cards").append("originalId", "c_old")
                        .append("data", new Document("_id", "c_old").append("student", "档案学生").append("type", "wrong").append("question", "2+2=?"))
                        .append("createdAt", now)));
    }

    private void seedUser(String id, int accountId, String username, String displayName, String role, String status,
                          String email, String password, Date createdAt) {
        db.getCollection("users").insertOne(new Document()
                .append("id", id).append("accountId", accountId).append("username", username).append("usernameKey", username)
                .append("displayName", displayName).append("role", role).append("status", status)
                .append("email", email).append("emailKey", email).append("emailVerifiedAt", createdAt)
                .append("profile", new Document()).append("createdAt", createdAt).append("updatedAt", createdAt)
                .append("sessionVersion", 0).append("salt", SALT).append("passwordHash", SessionTokens.scryptHash(password, SALT)));
    }

    @AfterAll
    void tearDown() {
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
        Assumptions.assumeTrue(mongoAvailable, "MongoDB 不可达，跳过审计详情集成测试");
    }

    private Resp request(String method, String path, Object body, String cookie) {
        try {
            HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path));
            if (cookie != null) builder.header("Cookie", cookie);
            if (body != null) {
                builder.header("Content-Type", "application/json");
                builder.method(method, HttpRequest.BodyPublishers.ofString(MAPPER.writeValueAsString(body)));
            } else {
                builder.method(method, HttpRequest.BodyPublishers.noBody());
            }
            HttpResponse<String> response = HTTP.send(builder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            return new Resp(response.statusCode(), response.body(), response.headers().firstValue("set-cookie").orElse(""));
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }

    private Resp get(String path, String cookie) {
        return request("GET", path, null, cookie);
    }

    private Resp post(String path, Object body, String cookie) {
        return request("POST", path, body, cookie);
    }

    private JsonNode json(Resp response) {
        try {
            return MAPPER.readTree(response.body());
        } catch (IOException error) {
            throw new IllegalStateException(error);
        }
    }

    private List<JsonNode> items(Resp response) {
        JsonNode items = json(response).path("data").path("items");
        assertTrue(items.isArray(), response.body());
        java.util.List<JsonNode> out = new java.util.ArrayList<>();
        items.forEach(out::add);
        return out;
    }

    private String loginCookie(String account, String password) {
        Resp response = post("/api/login", Map.of("username", account, "password", password), null);
        assertEquals(200, response.status(), response.body());
        String raw = response.setCookie();
        assertTrue(raw.contains("cuoti_session="), raw);
        return raw.split(";", 2)[0];
    }

    @Test
    void auditAccountsAndLogsRequireSuperAdmin() {
        requireMongo();
        assertEquals(401, get("/api/superadmin/audit/accounts", null).status());
        assertEquals(401, get("/api/superadmin/audit/logs", null).status());
        String userCookie = loginCookie("2", USER_PASSWORD);
        for (String path : List.of("/api/superadmin/audit/accounts", "/api/superadmin/audit/logs")) {
            Resp forbidden = get(path, userCookie);
            assertEquals(403, forbidden.status(), path + " -> " + forbidden.body());
            assertEquals("需要超级管理员权限", json(forbidden).path("error").asText());
        }
    }

    @Test
    void auditAccountsFiltersSortsPagesAndSummarises() {
        requireMongo();
        String admin = loginCookie("1", ADMIN_PASSWORD);

        Resp all = get("/api/superadmin/audit/accounts", admin);
        assertEquals(200, all.status(), all.body());
        JsonNode data = json(all).path("data");
        assertEquals(3, data.path("total").asInt());
        assertEquals(3, data.path("totalAll").asInt());
        assertEquals(1, data.path("page").asInt());
        assertEquals(10, data.path("pageSize").asInt());
        assertEquals(1, data.path("totalPages").asInt());
        assertEquals(3, data.at("/totals/accounts").asInt());
        assertEquals(2, data.at("/totals/students").asInt(), data.path("totals").toString());
        assertEquals(3, data.at("/totals/cards").asInt());
        assertEquals(2, data.at("/totals/wrongCards").asInt());
        assertEquals(1, data.at("/totals/similarCards").asInt());
        assertEquals(1, data.at("/totals/papers").asInt());
        assertEquals(2, data.at("/totals/documents").asInt());
        assertEquals(1, data.at("/totals/reports").asInt());
        assertEquals(1, data.at("/totals/profiles").asInt());
        assertEquals(1, data.at("/totals/importedFiles").asInt());
        assertEquals(3, data.path("items").size());
        assertEquals("u_admin", data.at("/items/0/id").asText());
        assertEquals("u_a", data.at("/items/1/id").asText());
        assertEquals("u_b", data.at("/items/2/id").asText());
        assertEquals("甲老师", data.at("/items/1/displayName").asText());
        assertEquals(2, data.at("/items/1/counts/students").asInt());
        assertEquals(3, data.at("/items/1/counts/cards").asInt());
        assertTrue(data.at("/facets/statuses").toString().contains("active"));
        assertTrue(data.at("/facets/statuses").toString().contains("disabled"));
        assertTrue(data.at("/facets/roles").toString().contains("super_admin"));
        assertTrue(data.at("/facets/roles").toString().contains("user"));

        Resp keyword = get("/api/superadmin/audit/accounts?keyword=" + enc("甲"), admin);
        assertEquals(1, json(keyword).path("data").path("total").asInt(), keyword.body());
        assertEquals("u_a", json(keyword).at("/data/items/0/id").asText());

        Resp hasData = get("/api/superadmin/audit/accounts?hasData=yes", admin);
        assertEquals(1, json(hasData).path("data").path("total").asInt(), hasData.body());
        assertEquals("u_a", json(hasData).at("/data/items/0/id").asText());
        Resp noData = get("/api/superadmin/audit/accounts?hasData=no", admin);
        assertEquals(2, json(noData).path("data").path("total").asInt(), noData.body());

        Resp role = get("/api/superadmin/audit/accounts?role=super_admin", admin);
        assertEquals(1, json(role).path("data").path("total").asInt(), role.body());
        Resp disabled = get("/api/superadmin/audit/accounts?status=disabled", admin);
        assertEquals(1, json(disabled).path("data").path("total").asInt(), disabled.body());
        assertEquals("u_b", json(disabled).at("/data/items/0/id").asText());

        Resp byAccount = get("/api/superadmin/audit/accounts?accountId=2", admin);
        assertEquals(1, json(byAccount).path("data").path("total").asInt(), byAccount.body());
        assertEquals("u_a", json(byAccount).at("/data/items/0/id").asText());
        Resp byId = get("/api/superadmin/audit/accounts?accountId=u_b", admin);
        assertEquals(1, json(byId).path("data").path("total").asInt(), byId.body());
        assertEquals("u_b", json(byId).at("/data/items/0/id").asText());

        Resp sortedStudents = get("/api/superadmin/audit/accounts?sort=studentsDesc", admin);
        assertEquals("u_a", json(sortedStudents).at("/data/items/0/id").asText(), sortedStudents.body());
        Resp sortedLogin = get("/api/superadmin/audit/accounts?sort=lastLoginDesc", admin);
        assertEquals("u_admin", json(sortedLogin).at("/data/items/0/id").asText(), sortedLogin.body());

        Resp page2 = get("/api/superadmin/audit/accounts?page=2&pageSize=5", admin);
        assertEquals(3, json(page2).path("data").path("total").asInt());
        assertEquals(2, json(page2).path("data").path("page").asInt());
        assertEquals(0, json(page2).path("data").path("items").size());
        Resp paged = get("/api/superadmin/audit/accounts?page=1&pageSize=5", admin);
        assertEquals(3, json(paged).path("data").path("items").size());
    }

    @Test
    void auditLogsMergeAccountAndDataEventsWithFilters() {
        requireMongo();
        String admin = loginCookie("1", ADMIN_PASSWORD);

        Resp all = get("/api/superadmin/audit/logs", admin);
        assertEquals(200, all.status(), all.body());
        JsonNode data = json(all).path("data");
        // 登录测试会额外写入 login_success 账号审计，所以按数据库实际条数计算期望
        long accountTotal = db.getCollection("account_audit").countDocuments();
        long dataTotal = db.getCollection("data_audit_log").countDocuments();
        long allTotal = accountTotal + dataTotal;
        assertEquals(allTotal, data.path("total").asInt(), all.body());
        assertEquals(1, data.path("page").asInt());
        assertEquals(15, data.path("pageSize").asInt());
        assertEquals((long) Math.ceil(allTotal / 15.0), data.path("totalPages").asInt());
        List<JsonNode> allItems = items(all);
        assertEquals((int) Math.min(allTotal, 15), allItems.size());
        JsonNode login = null;
        JsonNode exported = null;
        JsonNode imported = null;
        for (JsonNode item : allItems) {
            if ("login_success".equals(item.path("event").asText())) login = item;
            if ("data_exported".equals(item.path("event").asText())) exported = item;
            if ("data_imported".equals(item.path("event").asText())) imported = item;
        }
        assertNotNull(login);
        assertEquals("account", login.path("source").asText());
        assertEquals("密码登录成功", login.path("eventLabel").asText());
        assertEquals("使用密码登录成功", login.path("description").asText());
        assertEquals("u_a", login.at("/actor/id").asText());
        assertEquals("甲老师", login.at("/actor/displayName").asText());
        assertEquals("u_a", login.at("/subject/id").asText());
        assertEquals("", login.path("direction").asText());
        assertTrue(login.at("/details").has("type"));
        assertTrue(login.at("/details").has("status"));
        assertTrue(login.at("/details").has("count"));
        assertTrue(login.at("/details").has("requestId"));
        assertTrue(login.at("/details").has("archiveId"));
        assertNotNull(exported);
        assertEquals("data", exported.path("source").asText());
        assertEquals("导出数据包", exported.path("eventLabel").asText());
        assertEquals("导出数据包（export_x）", exported.path("description").asText());
        assertEquals("甲老师", exported.at("/actor/displayName").asText());
        assertEquals(2, exported.at("/actor/accountId").asInt());
        assertEquals("2", exported.at("/details/counts/students").asText());
        assertNotNull(imported);
        assertEquals("导入数据包（export_y）", imported.path("description").asText());
        assertEquals("管理员", imported.at("/actor/displayName").asText());
        assertEquals(2, imported.at("/subject/accountId").asInt());
        assertEquals("甲老师", imported.at("/subject/displayName").asText());
        assertTrue(data.path("eventOptions").toString().contains("login_success"));
        assertTrue(data.path("eventOptions").toString().contains("data_exported"));
        assertFalse(data.path("eventOptions").size() == 0);
        // 账号审计中文描述
        boolean updated = false;
        boolean requestApproved = false;
        for (JsonNode item : allItems) {
            if ("superadmin_user_updated".equals(item.path("event").asText())) {
                updated = true;
                assertEquals("管理员更新账号信息（状态 disabled）", item.path("description").asText());
            }
            if ("account_request_approved".equals(item.path("event").asText())) {
                requestApproved = true;
                assertEquals("通过账号申请（邮箱修改）", item.path("description").asText());
            }
        }
        assertTrue(updated);
        assertTrue(requestApproved);

        assertEquals(dataTotal, json(get("/api/superadmin/audit/logs?category=data", admin)).path("data").path("total").asInt());
        assertEquals(accountTotal, json(get("/api/superadmin/audit/logs?category=account", admin)).path("data").path("total").asInt());
        assertEquals(1, json(get("/api/superadmin/audit/logs?event=data_exported", admin)).path("data").path("total").asInt());
        assertEquals(1, json(get("/api/superadmin/audit/logs?q=" + enc("导入数据包"), admin)).path("data").path("total").asInt());
        assertEquals(1, json(get("/api/superadmin/audit/logs?q=export_x", admin)).path("data").path("total").asInt());
        assertEquals(0, json(get("/api/superadmin/audit/logs?dateFrom=2099-01-01", admin)).path("data").path("total").asInt());

        Resp page2 = get("/api/superadmin/audit/logs?page=2&pageSize=5", admin);
        assertEquals(allTotal, json(page2).path("data").path("total").asInt());
        assertEquals((int) Math.max(0, Math.min(5, allTotal - 5)), items(page2).size());
        assertEquals(2, json(page2).path("data").path("page").asInt());
        assertEquals((long) Math.ceil(allTotal / 5.0), json(page2).path("data").path("totalPages").asInt());

        // 按账号筛选：账号 2（甲老师）的账号日志 + 作为 actor 或 targetAccountId 命中的数据日志
        long scopedAccount = db.getCollection("account_audit").countDocuments(com.mongodb.client.model.Filters.or(
                com.mongodb.client.model.Filters.eq("userId", "u_a"), com.mongodb.client.model.Filters.eq("actorId", "u_a")));
        long scopedData = db.getCollection("data_audit_log").countDocuments(com.mongodb.client.model.Filters.or(
                com.mongodb.client.model.Filters.eq("actorId", "u_a"), com.mongodb.client.model.Filters.eq("details.targetAccountId", 2)));
        long scopedTotal = scopedAccount + scopedData;
        Resp scoped = get("/api/superadmin/audit/logs?accountId=2", admin);
        assertEquals(200, scoped.status(), scoped.body());
        assertEquals(scopedTotal, json(scoped).path("data").path("total").asInt(), scoped.body());
        boolean actorDirection = false;
        boolean subjectDirection = false;
        for (JsonNode item : items(scoped)) {
            if ("actor".equals(item.path("direction").asText())) actorDirection = true;
            if ("subject".equals(item.path("direction").asText())) subjectDirection = true;
        }
        assertTrue(actorDirection);
        assertTrue(subjectDirection);
        long actorTotal = db.getCollection("account_audit").countDocuments(com.mongodb.client.model.Filters.eq("actorId", "u_a"))
                + db.getCollection("data_audit_log").countDocuments(com.mongodb.client.model.Filters.eq("actorId", "u_a"));
        assertEquals(actorTotal, json(get("/api/superadmin/audit/logs?accountId=2&direction=actor", admin)).path("data").path("total").asInt());
        assertEquals(scopedTotal, json(get("/api/superadmin/audit/logs?accountId=u_a", admin)).path("data").path("total").asInt());
        // 账号 3（乙老师，已冻结）：只有一条以 targetAccountId=3 命中的数据日志
        Resp scopedB = get("/api/superadmin/audit/logs?accountId=3", admin);
        assertEquals(1, json(scopedB).path("data").path("total").asInt(), scopedB.body());
        assertEquals("account_deleted_archive", json(scopedB).at("/data/items/0/event").asText());
        // 账号 99（用户不存在，但归档里有）：回退到归档的 targetOwnerId
        Resp archived = get("/api/superadmin/audit/logs?accountId=99", admin);
        assertEquals(1, json(archived).path("data").path("total").asInt(), archived.body());
        assertEquals("account_deleted_archive", json(archived).at("/data/items/0/event").asText());
        // 不存在的账号 → 空页
        Resp missing = get("/api/superadmin/audit/logs?accountId=999", admin);
        assertEquals(0, json(missing).path("data").path("total").asInt(), missing.body());
        assertEquals("[]", json(missing).path("data").path("items").toString());
        assertEquals(0, json(missing).path("data").path("eventOptions").size());
    }

    private static String enc(String value) {
        return java.net.URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
    }
}
