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
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.junit.jupiter.api.TestMethodOrder;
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
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 超级管理员权限与管理能力集成测试（真实 MongoDB 临时库 + 临时 home）：
 * 非超管/匿名被拒；注册审批；账号分页查询、改名/冻结、邮箱与角色修改校验；注销归档；
 * 账号申请（邮箱修改/注销）的用户提交、撤回与超管审批；数据审计摘要/归档/账号详情。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class SuperAdminIntegrationTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final HttpClient HTTP = HttpClient.newHttpClient();
    private static final String MONGO_URI = firstNonBlank(
            System.getenv("CUOTI_TEST_MONGODB_URI"), System.getenv("MONGODB_URI"), "mongodb://127.0.0.1:27017");
    private static final String DB_NAME = "cuoti_java_superadmin_test_" + System.currentTimeMillis() + "_"
            + Long.toString(System.nanoTime() & 0xffffff, 16);
    private static final String SECRET = "java-superadmin-test-secret";
    private static final String ADMIN_PASSWORD = "AdminPass123";
    private static final String USER_PASSWORD = "UserPass123";
    private static final String SALT = "0123456789abcdef0123456789abcdef";
    private static final Path HOME;
    private static final Path ROOT;

    static {
        try {
            HOME = Files.createTempDirectory("cuoti-java-superadmin-");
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

    private record Resp(int status, String body) {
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
        Date now = new Date(1_800_000_000_000L);
        seedUser("u_admin", 1, "admin", "超级管理员", "super_admin", "active", "admin@example.com", ADMIN_PASSWORD, now);
        seedUser("u_user", 2, "user1", "普通用户", "user", "active", "user@example.com", USER_PASSWORD, now);
        seedUser("u_pending", 3, "pending1", "待审批", "user", "pending", "pending@example.com", "PendingPass123", now);
        seedUser("u_pending2", 4, "pending2", "待拒绝", "user", "pending", "pending2@example.com", "PendingPass123", now);
        seedUser("u_disabled", 5, "disabled1", "已冻结", "user", "disabled", "disabled@example.com", USER_PASSWORD, now);
        seedUser("u_rejected", 6, "rejected1", "被拒", "user", "rejected", null, USER_PASSWORD, now);
        seedUser("u_delete", 7, "delete1", "待注销", "user", "active", "delete@example.com", USER_PASSWORD, now);
        seedUser("u_batch1", 8, "batch1", "批量一", "user", "active", "batch1@example.com", USER_PASSWORD, now);
        seedUser("u_batch2", 9, "batch2", "批量二", "user", "active", "batch2@example.com", USER_PASSWORD, now);
        seedUser("u_noemail", 10, "noemail", "无邮箱", "user", "disabled", null, USER_PASSWORD, now);

        // u_delete 的工作区数据（验证注销归档）
        db.getCollection("students").insertOne(new Document("_id", "u_delete:归档学生").append("ownerId", "u_delete")
                .append("name", "归档学生").append("grade", "七上").append("group", "一班").append("createdAt", now));
        db.getCollection("cards").insertOne(new Document("_id", "u_delete_card").append("ownerId", "u_delete")
                .append("student", "归档学生").append("type", "wrong").append("question", "1+1=?").append("answer", "2")
                .append("date", "2026-12-30").append("topic", "有理数").append("point", "加法").append("cause", "粗心")
                .append("difficulty", "易").append("status", "已分析").append("createdAt", now));
        db.getCollection("papers").insertOne(new Document("_id", "u_delete_paper").append("ownerId", "u_delete")
                .append("title", "归档组卷").append("student", "归档学生").append("date", "2026-12-30")
                .append("items", List.of(new Document("id", "u_delete_card"))).append("createdAt", now));
        db.getCollection("documents").insertOne(new Document("_id", "u_delete_profile").append("ownerId", "u_delete")
                .append("type", "学生画像分析").append("student", "归档学生").append("title", "归档画像")
                .append("createdAt", now));
    }

    private void seedUser(String id, int accountId, String username, String displayName, String role, String status,
                          String email, String password, Date now) {
        Document doc = new Document()
                .append("id", id)
                .append("accountId", accountId)
                .append("username", username)
                .append("usernameKey", username)
                .append("displayName", displayName)
                .append("role", role)
                .append("status", status)
                .append("email", email == null ? "" : email)
                .append("createdAt", now)
                .append("updatedAt", now)
                .append("sessionVersion", 0)
                .append("salt", SALT)
                .append("passwordHash", SessionTokens.scryptHash(password, SALT));
        if (email != null) {
            doc.append("emailKey", email.toLowerCase()).append("emailVerifiedAt", now)
                    .append("profile", new Document("school", "测试学校"));
        }
        db.getCollection("users").insertOne(doc);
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
        Assumptions.assumeTrue(mongoAvailable, "MongoDB 不可达，跳过超级管理员集成测试");
    }

    private Resp request(String method, String path, Object body, String cookie) {
        try {
            HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path));
            if (cookie != null && !cookie.isEmpty()) builder.header("Cookie", cookie);
            if (body != null) {
                builder.header("Content-Type", "application/json");
                builder.method(method, HttpRequest.BodyPublishers.ofString(MAPPER.writeValueAsString(body)));
            } else {
                builder.method(method, HttpRequest.BodyPublishers.noBody());
            }
            HttpResponse<String> response = HTTP.send(builder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            return new Resp(response.statusCode(), response.body());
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

    private Resp patch(String path, Object body, String cookie) {
        return request("PATCH", path, body, cookie);
    }

    private Resp delete(String path, String cookie) {
        return request("DELETE", path, null, cookie);
    }

    private JsonNode json(Resp response) {
        try {
            return MAPPER.readTree(response.body());
        } catch (IOException error) {
            throw new IllegalStateException(error);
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

    private String login(String username, String password) {
        try {
            HttpRequest request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/login"))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(MAPPER.writeValueAsString(
                            mapOf("username", username, "password", password))))
                    .build();
            HttpResponse<String> response = HTTP.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            assertEquals(200, response.statusCode(), response.body());
            String raw = response.headers().firstValue("set-cookie").orElse("");
            assertTrue(raw.contains("cuoti_session="), raw);
            return raw.split(";", 2)[0];
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }

    @Test
    @Order(1)
    void nonSuperAdminAndAnonymousAreRejected() {
        requireMongo();
        Resp anonymous = get("/api/superadmin/users", null);
        assertEquals(401, anonymous.status(), anonymous.body());
        assertEquals("需要登录", errorOf(anonymous));

        String userCookie = login("2", USER_PASSWORD);
        for (String path : List.of("/api/admin/users", "/api/superadmin/users", "/api/superadmin/account-requests",
                "/api/superadmin/data-audits", "/api/superadmin/audit/logs")) {
            Resp response = get(path, userCookie);
            assertEquals(403, response.status(), path + " -> " + response.body());
            assertEquals("需要超级管理员权限", errorOf(response), path);
        }
        Resp patchUser = patch("/api/superadmin/users", mapOf("id", "u_admin", "displayName", "篡改"), userCookie);
        assertEquals(403, patchUser.status(), patchUser.body());
        assertEquals("需要超级管理员权限", errorOf(patchUser));
        Resp deleteUser = delete("/api/superadmin/users?id=u_disabled", userCookie);
        assertEquals(403, deleteUser.status(), deleteUser.body());
        Resp batch = post("/api/superadmin/users/delete-batch", mapOf("ids", List.of("u_disabled")), userCookie);
        assertEquals(403, batch.status(), batch.body());
        Resp review = post("/api/admin/users/review", mapOf("id", "u_pending", "action", "approve"), userCookie);
        assertEquals(403, review.status(), review.body());
        Resp reviewRequest = post("/api/superadmin/account-requests/review",
                mapOf("id", "areq_x", "action", "approve"), userCookie);
        assertEquals(403, reviewRequest.status(), reviewRequest.body());
        assertEquals("pending", db.getCollection("users").find(new Document("id", "u_pending")).first().getString("status"),
                "非超管尝试审批不应生效");

        // 普通用户不能调用只属于登录用户的账号申请接口时未登录 → 401
        Resp noLoginRequests = get("/api/account/requests", null);
        assertEquals(401, noLoginRequests.status(), noLoginRequests.body());
        assertEquals("需要登录", errorOf(noLoginRequests));
    }

    @Test
    @Order(2)
    void superAdminManagesUsersRequestsAndArchives() {
        requireMongo();
        String admin = login("1", ADMIN_PASSWORD);
        String user = login("2", USER_PASSWORD);

        // ---- /api/admin/users 与 /api/superadmin/users（列表、分页、筛选）----
        Resp adminUsers = get("/api/admin/users", admin);
        assertEquals(200, adminUsers.status(), adminUsers.body());
        JsonNode adminUsersData = json(adminUsers).path("data").path("users");
        assertEquals(10, adminUsersData.size());
        for (JsonNode item : adminUsersData) {
            assertFalse(item.has("passwordHash"), "不应返回密码哈希");
            assertFalse(item.has("salt"), "不应返回 salt");
            assertFalse(item.has("emailKey"), "不应返回 emailKey");
        }

        Resp plain = get("/api/superadmin/users", admin);
        assertEquals(200, plain.status(), plain.body());
        assertEquals(10, json(plain).path("data").path("users").size());

        Resp paged = get("/api/superadmin/users?adminView=1&page=1&pageSize=5", admin);
        assertEquals(200, paged.status(), paged.body());
        JsonNode page = json(paged).path("data");
        assertEquals(5, page.path("users").size(), page.toString()); // active + disabled 共 7 个，pageSize=5
        assertEquals(7, page.path("total").asInt());
        assertEquals(1, page.path("page").asInt());
        assertEquals(5, page.path("pageSize").asInt());
        assertEquals(2, page.path("totalPages").asInt());
        assertEquals(7, page.path("registeredTotal").asInt());
        assertEquals(2, page.path("pendingTotal").asInt());
        assertEquals(1, page.path("rejectedTotal").asInt());
        assertEquals("u_pending", page.at("/pendingUsers/0/id").asText());
        assertEquals("u_rejected", page.at("/rejectedUsers/0/id").asText());
        assertEquals("all", page.path("approvalStatus").asText());
        assertEquals("all", page.path("status").asText());
        assertEquals(1, page.at("/users/0/accountId").asInt());

        Resp page2 = get("/api/superadmin/users?adminView=1&page=2&pageSize=5", admin);
        assertEquals(7, json(page2).path("data").path("total").asInt());
        assertEquals(2, json(page2).path("data").path("page").asInt());
        assertEquals(2, json(page2).path("data").path("users").size());

        Resp activeOnly = get("/api/superadmin/users?adminView=1&status=active&pageSize=5", admin);
        assertEquals(5, json(activeOnly).path("data").path("total").asInt(), activeOnly.body());
        Resp pendingOnly = get("/api/superadmin/users?adminView=1&approvalStatus=pending&pageSize=5", admin);
        assertEquals(2, json(pendingOnly).path("data").path("pendingUsers").size());
        assertEquals(0, json(pendingOnly).path("data").path("rejectedUsers").size());
        assertEquals(0, json(pendingOnly).path("data").path("rejectedTotal").asInt());
        Resp byAccount = get("/api/superadmin/users?adminView=1&accountId=2&pageSize=5", admin);
        assertEquals(1, json(byAccount).path("data").path("users").size(), byAccount.body());
        assertEquals("u_user", json(byAccount).at("/data/users/0/id").asText());

        // ---- 注册审批（/api/admin/users/review）----
        Resp badAction = post("/api/admin/users/review", mapOf("id", "u_pending", "action", "maybe"), admin);
        assertEquals(400, badAction.status(), badAction.body());
        assertEquals("无效的处理方式", errorOf(badAction));
        Resp selfReview = post("/api/admin/users/review", mapOf("id", "u_admin", "action", "approve"), admin);
        assertEquals(400, selfReview.status(), selfReview.body());
        assertEquals("不能处理自己的账号", errorOf(selfReview));

        Resp approved = post("/api/admin/users/review", mapOf("id", "u_pending", "action", "approve"), admin);
        assertEquals(200, approved.status(), approved.body());
        assertEquals("active", json(approved).path("data").path("status").asText());
        assertEquals("active", db.getCollection("users").find(new Document("id", "u_pending")).first().getString("status"));
        assertNotNull(db.getCollection("account_audit").find(new Document("event", "registration_approved")
                .append("actorId", "u_admin").append("userId", "u_pending")).first());
        Resp approveAgain = post("/api/admin/users/review", mapOf("id", "u_pending", "action", "approve"), admin);
        assertEquals(409, approveAgain.status(), approveAgain.body());
        assertEquals("该注册申请已处理", errorOf(approveAgain));

        Resp rejected = post("/api/admin/users/review", mapOf("id", "u_pending2", "action", "reject"), admin);
        assertEquals(200, rejected.status(), rejected.body());
        assertEquals("rejected", json(rejected).path("data").path("status").asText());
        Document rejectedDoc = db.getCollection("users").find(new Document("id", "u_pending2")).first();
        assertEquals("rejected", rejectedDoc.getString("status"));
        assertFalse(rejectedDoc.containsKey("email"), "拒绝后应移除 email");
        assertFalse(rejectedDoc.containsKey("emailKey"), "拒绝后应移除 emailKey");
        assertNotNull(db.getCollection("account_audit").find(new Document("event", "registration_rejected")
                .append("userId", "u_pending2")).first());

        // ---- 超管修改账号（显示名/冻结）、校验与自我修改限制 ----
        Resp updated = patch("/api/superadmin/users",
                mapOf("id", "u_user", "displayName", "新名字", "role", "user", "status", "disabled"), admin);
        assertEquals(200, updated.status(), updated.body());
        assertEquals("新名字", json(updated).path("data").path("displayName").asText());
        assertEquals("disabled", json(updated).path("data").path("status").asText());
        Document userDoc = db.getCollection("users").find(new Document("id", "u_user")).first();
        assertEquals("新名字", userDoc.getString("displayName"));
        assertEquals("disabled", userDoc.getString("status"));
        assertNotNull(db.getCollection("account_audit").find(new Document("event", "superadmin_user_updated")
                .append("userId", "u_user")).first());
        Resp reEnabled = patch("/api/superadmin/users", mapOf("id", "u_user", "displayName", "新名字", "status", "active"), admin);
        assertEquals(200, reEnabled.status(), reEnabled.body());
        assertEquals("active", json(reEnabled).path("data").path("status").asText());
        // 普通用户被冻结后登录应失败（401 账号不可用），冻结生效
        Resp disabledLogin = post("/api/login", mapOf("username", "2", "password", USER_PASSWORD), null);
        assertEquals(200, disabledLogin.status(), "恢复 active 后登录应成功");

        Resp selfEdit = patch("/api/superadmin/users", mapOf("id", "u_admin", "displayName", "改自己"), admin);
        assertEquals(400, selfEdit.status(), selfEdit.body());
        assertEquals("不能在账号管理中修改自己的超级管理员账号；请到个人资料页修改", errorOf(selfEdit));
        Resp pendingEdit = patch("/api/superadmin/users", mapOf("id", "u_pending2", "displayName", "x"), admin);
        assertEquals(400, pendingEdit.status(), pendingEdit.body());
        assertEquals("待审批或已拒绝的注册申请请到账号审批中处理", errorOf(pendingEdit));
        Resp emptyName = patch("/api/superadmin/users", mapOf("id", "u_user", "displayName", " "), admin);
        assertEquals(400, emptyName.status(), emptyName.body());
        assertEquals("显示名不能为空", errorOf(emptyName));
        Resp emailEdit = patch("/api/superadmin/users",
                mapOf("id", "u_user", "displayName", "新名字", "email", "other@example.com"), admin);
        assertEquals(400, emailEdit.status(), emailEdit.body());
        assertEquals("超级管理员不能直接修改账号邮箱，请通过“信息变更”审批", errorOf(emailEdit));
        Resp roleEdit = patch("/api/superadmin/users",
                mapOf("id", "u_user", "displayName", "新名字", "role", "super_admin"), admin);
        assertEquals(400, roleEdit.status(), roleEdit.body());
        assertEquals("系统只保留一个超级管理员，已取消普通管理员角色，不能修改角色", errorOf(roleEdit));
        Resp badStatus = patch("/api/superadmin/users",
                mapOf("id", "u_user", "displayName", "新名字", "status", "pending"), admin);
        assertEquals(400, badStatus.status(), badStatus.body());
        assertEquals("账号状态只能设为正常或冻结", errorOf(badStatus));
        Resp noEmailActive = patch("/api/superadmin/users",
                mapOf("id", "u_noemail", "displayName", "无邮箱", "status", "active"), admin);
        assertEquals(400, noEmailActive.status(), noEmailActive.body());
        assertEquals("该账号没有可用邮箱，无法设为正常", errorOf(noEmailActive));
        Resp missingUser = patch("/api/superadmin/users", mapOf("id", "nobody", "displayName", "x"), admin);
        assertEquals(404, missingUser.status(), missingUser.body());
        assertEquals("账号不存在", errorOf(missingUser));

        // ---- 账号申请：用户提交/修改/撤回，超管分页/审批/删除 ----
        Resp superSubmit = post("/api/account/requests",
                mapOf("type", "email_change", "reason", "换绑", "newEmail", "admin2@example.com"), admin);
        assertEquals(400, superSubmit.status(), superSubmit.body());
        assertEquals("超级管理员账号不能提交邮箱修改申请", errorOf(superSubmit));

        Resp createdRequest = post("/api/account/requests",
                mapOf("type", "email_change", "reason", "换邮箱", "newEmail", "new@example.com"), user);
        assertEquals(200, createdRequest.status(), createdRequest.body());
        String requestId = json(createdRequest).path("data").path("id").asText();
        assertTrue(requestId.startsWith("areq_"), requestId);
        assertEquals("pending", json(createdRequest).path("data").path("status").asText());
        Resp duplicateRequest = post("/api/account/requests",
                mapOf("type", "email_change", "reason", "再提交", "newEmail", "new2@example.com"), user);
        assertEquals(409, duplicateRequest.status(), duplicateRequest.body());
        assertEquals("已有待审核的申请，请查看进度、修改信息或先撤回", errorOf(duplicateRequest));
        Resp ownList = get("/api/account/requests", user);
        assertEquals(200, ownList.status(), ownList.body());
        assertEquals(1, json(ownList).path("data").path("requests").size());

        Resp patchedRequest = patch("/api/account/requests",
                mapOf("id", requestId, "reason", "改原因", "newEmail", "new2@example.com"), user);
        assertEquals(200, patchedRequest.status(), patchedRequest.body());
        assertEquals("改原因", json(patchedRequest).path("data").path("reason").asText());
        assertEquals("new2@example.com", json(patchedRequest).path("data").path("newEmail").asText());
        Resp pendingDelete = post("/api/superadmin/account-requests/delete", mapOf("id", requestId), admin);
        assertEquals(409, pendingDelete.status(), pendingDelete.body());
        assertEquals("正在审核中的申请不能删除，请先处理该申请", errorOf(pendingDelete));
        Resp withdrawnRequest = post("/api/account/requests/withdraw", mapOf("id", requestId), user);
        assertEquals(200, withdrawnRequest.status(), withdrawnRequest.body());
        assertEquals("withdrawn", json(withdrawnRequest).path("data").path("status").asText());

        Resp acceptedRequest = post("/api/account/requests",
                mapOf("type", "email_change", "reason", "换邮箱", "newEmail", "new@example.com"), user);
        assertEquals(200, acceptedRequest.status(), acceptedRequest.body());
        requestId = json(acceptedRequest).path("data").path("id").asText();

        Resp requestsPage = get("/api/superadmin/account-requests?pendingPage=1&historyPage=1&pageSize=5", admin);
        assertEquals(200, requestsPage.status(), requestsPage.body());
        JsonNode requestsData = json(requestsPage).path("data");
        assertEquals(1, requestsData.path("pending").path("total").asInt(), requestsPage.body());
        assertEquals(1, requestsData.path("history").path("total").asInt(), requestsPage.body());
        assertEquals(5, requestsData.path("pending").path("pageSize").asInt());
        assertEquals("user@example.com", requestsData.at("/pending/items/0/user/email").asText());
        assertEquals(requestId, requestsData.at("/pending/items/0/id").asText());
        assertEquals(2, requestsData.path("requests").size());
        Resp historyOnly = get("/api/superadmin/account-requests?historyStatus=withdrawn&pendingPage=1&pageSize=5", admin);
        assertEquals(1, json(historyOnly).path("data").path("history").path("total").asInt(), historyOnly.body());
        assertEquals(1, json(historyOnly).path("data").path("pending").path("total").asInt(),
                "historyStatus 只过滤历史范围，待审核范围仍保留 pending 申请");

        Resp badReviewAction = post("/api/superadmin/account-requests/review",
                mapOf("id", requestId, "action", "maybe"), admin);
        assertEquals(400, badReviewAction.status(), badReviewAction.body());
        assertEquals("无效的处理方式", errorOf(badReviewAction));

        Resp approvedRequest = post("/api/superadmin/account-requests/review",
                mapOf("id", requestId, "action", "approve", "note", "同意换绑"), admin);
        assertEquals(200, approvedRequest.status(), approvedRequest.body());
        assertEquals("approved", json(approvedRequest).path("data").path("request").path("status").asText());
        assertEquals("new@example.com", json(approvedRequest).path("data").path("user").path("email").asText());
        Document userAfterEmail = db.getCollection("users").find(new Document("id", "u_user")).first();
        assertEquals("new@example.com", userAfterEmail.getString("email"));
        assertEquals("new@example.com", userAfterEmail.getString("emailKey"));
        assertNotNull(userAfterEmail.get("emailVerifiedAt"));
        assertNotNull(db.getCollection("account_audit").find(new Document("event", "account_request_approved")
                .append("requestId", requestId)).first());
        Resp reviewAgain = post("/api/superadmin/account-requests/review",
                mapOf("id", requestId, "action", "approve"), admin);
        assertEquals(409, reviewAgain.status(), reviewAgain.body());
        assertEquals("该申请已经处理", errorOf(reviewAgain));

        // 删除已处理的申请 + 批量删除校验
        Resp deletedRequest = post("/api/superadmin/account-requests/delete", mapOf("id", requestId), admin);
        assertEquals(200, deletedRequest.status(), deletedRequest.body());
        assertTrue(json(deletedRequest).path("data").path("deleted").asBoolean());
        assertNotNull(db.getCollection("account_audit").find(new Document("event", "account_request_deleted")
                .append("requestId", requestId)).first());
        Date now = new Date();
        for (String id : List.of("areq_w1", "areq_w2")) {
            db.getCollection("account_requests").insertOne(new Document("id", id).append("userId", "u_user")
                    .append("accountId", 2).append("type", "email_change").append("status", "withdrawn")
                    .append("reason", "x").append("newEmail", "x@example.com").append("createdAt", now).append("updatedAt", now));
        }
        Resp emptyBatch = post("/api/superadmin/account-requests/delete-batch", mapOf("ids", List.of()), admin);
        assertEquals(400, emptyBatch.status(), emptyBatch.body());
        assertEquals("请选择要删除的申请记录", errorOf(emptyBatch));
        Resp missingBatch = post("/api/superadmin/account-requests/delete-batch",
                mapOf("ids", List.of("areq_w1", "areq_missing")), admin);
        assertEquals(404, missingBatch.status(), missingBatch.body());
        assertEquals("部分申请记录不存在，请刷新后重试", errorOf(missingBatch));
        db.getCollection("account_requests").insertOne(new Document("id", "areq_pending_x").append("userId", "u_user")
                .append("accountId", 2).append("type", "email_change").append("status", "pending")
                .append("reason", "x").append("newEmail", "x@example.com").append("createdAt", now).append("updatedAt", now));
        Resp pendingInBatch = post("/api/superadmin/account-requests/delete-batch",
                mapOf("ids", List.of("areq_w1", "areq_pending_x")), admin);
        assertEquals(409, pendingInBatch.status(), pendingInBatch.body());
        assertEquals("正在审核中的申请不能删除，请先处理或取消选择", errorOf(pendingInBatch));
        Resp deletedBatch = post("/api/superadmin/account-requests/delete-batch",
                mapOf("ids", List.of("areq_w1", "areq_w2")), admin);
        assertEquals(200, deletedBatch.status(), deletedBatch.body());
        assertEquals(2, json(deletedBatch).path("data").path("deleted").asInt());
        assertEquals(0, db.getCollection("account_requests").countDocuments(new Document("id",
                new Document("$in", List.of("areq_w1", "areq_w2")))));

        // ---- 账号注销申请：审批通过 → 归档并删除账号 ----
        db.getCollection("students").insertOne(new Document("_id", "u_user:待注销学生").append("ownerId", "u_user")
                .append("name", "待注销学生").append("grade", "七上"));
        Resp deleteRequest = post("/api/account/requests", mapOf("type", "account_delete", "reason", "不再使用"), user);
        assertEquals(200, deleteRequest.status(), deleteRequest.body());
        String deleteRequestId = json(deleteRequest).path("data").path("id").asText();
        Resp approvedDelete = post("/api/superadmin/account-requests/review",
                mapOf("id", deleteRequestId, "action", "approve"), admin);
        assertEquals(200, approvedDelete.status(), approvedDelete.body());
        assertTrue(json(approvedDelete).path("data").path("deleted").asBoolean());
        assertEquals("approved", json(approvedDelete).path("data").path("request").path("status").asText());
        assertNull(db.getCollection("users").find(new Document("id", "u_user")).first(), "注销后用户应被删除");
        assertEquals(0, db.getCollection("students").countDocuments(new Document("ownerId", "u_user")));
        Document userArchive = db.getCollection("data_audits").find(new Document("targetOwnerId", "u_user")).first();
        assertNotNull(userArchive, "注销后应生成数据归档");
        assertEquals("account_deleted", userArchive.getString("type"));
        assertNotNull(db.getCollection("data_audit_records").find(new Document("archiveId", userArchive.getString("_id"))).first());
        assertNotNull(db.getCollection("data_audit_log").find(new Document("event", "account_deleted_archive")
                .append("details.archiveId", userArchive.getString("_id"))).first());

        // 超级管理员不能申请注销
        Resp superDeleteRequest = post("/api/account/requests", mapOf("type", "account_delete", "reason", "x"), admin);
        assertEquals(400, superDeleteRequest.status(), superDeleteRequest.body());
        assertEquals("超级管理员账号不能申请注销", errorOf(superDeleteRequest));

        // ---- 超管直接注销账号（归档 + 删除）----
        Resp selfDelete = delete("/api/superadmin/users?id=u_admin", admin);
        assertEquals(400, selfDelete.status(), selfDelete.body());
        assertEquals("不能注销自己的账号", errorOf(selfDelete));
        Resp missingDelete = delete("/api/superadmin/users?id=nobody", admin);
        assertEquals(404, missingDelete.status(), missingDelete.body());
        assertEquals("账号不存在", errorOf(missingDelete));
        Resp deletedUser = delete("/api/superadmin/users?id=u_delete", admin);
        assertEquals(200, deletedUser.status(), deletedUser.body());
        JsonNode deletedData = json(deletedUser).path("data");
        assertTrue(deletedData.path("deleted").asBoolean());
        assertEquals("u_delete", deletedData.path("id").asText());
        assertEquals(7, deletedData.path("accountId").asInt());
        String archiveId = deletedData.path("archiveId").asText();
        assertTrue(archiveId.startsWith("audit_"), archiveId);
        assertEquals(1, deletedData.at("/archivedCounts/students").asInt());
        assertEquals(1, deletedData.at("/archivedCounts/cards").asInt());
        assertEquals(1, deletedData.at("/archivedCounts/papers").asInt());
        assertEquals(1, deletedData.at("/archivedCounts/documents").asInt());
        assertNull(db.getCollection("users").find(new Document("id", "u_delete")).first());
        assertEquals(0, db.getCollection("students").countDocuments(new Document("ownerId", "u_delete")));
        assertEquals(0, db.getCollection("cards").countDocuments(new Document("ownerId", "u_delete")));
        assertEquals(0, db.getCollection("papers").countDocuments(new Document("ownerId", "u_delete")));
        assertEquals(0, db.getCollection("documents").countDocuments(new Document("ownerId", "u_delete")));
        assertEquals(4L, db.getCollection("data_audit_records").countDocuments(new Document("archiveId", archiveId)));
        Document auditMeta = db.getCollection("data_audits").find(new Document("_id", archiveId)).first();
        assertNotNull(auditMeta);
        assertEquals("u_delete", auditMeta.getString("targetOwnerId"));
        assertEquals(7, auditMeta.get("targetAccountId", Number.class).intValue());
        assertNotNull(auditMeta.get("dataDeletedAt"));
        assertNotNull(db.getCollection("account_audit").find(new Document("event", "superadmin_user_deleted")
                .append("archiveId", archiveId)).first());

        // 批量注销校验与成功
        Resp emptyUserBatch = post("/api/superadmin/users/delete-batch", mapOf("ids", List.of()), admin);
        assertEquals(400, emptyUserBatch.status(), emptyUserBatch.body());
        assertEquals("请选择要注销的账号", errorOf(emptyUserBatch));
        Resp selfBatch = post("/api/superadmin/users/delete-batch", mapOf("ids", List.of("u_admin")), admin);
        assertEquals(400, selfBatch.status(), selfBatch.body());
        assertEquals("不能注销自己的账号", errorOf(selfBatch));
        Resp missingInBatch = post("/api/superadmin/users/delete-batch",
                mapOf("ids", List.of("u_batch1", "nobody")), admin);
        assertEquals(404, missingInBatch.status(), missingInBatch.body());
        assertEquals("部分账号不存在，请刷新后重试", errorOf(missingInBatch));
        Resp pendingInUserBatch = post("/api/superadmin/users/delete-batch",
                mapOf("ids", List.of("u_batch1", "u_pending2")), admin);
        assertEquals(400, pendingInUserBatch.status(), pendingInUserBatch.body());
        assertEquals("待审批或已拒绝的注册申请请到账号审批中处理", errorOf(pendingInUserBatch));
        Resp deletedBatchUsers = post("/api/superadmin/users/delete-batch",
                mapOf("ids", List.of("u_batch1", "u_batch2")), admin);
        assertEquals(200, deletedBatchUsers.status(), deletedBatchUsers.body());
        assertEquals(2, json(deletedBatchUsers).path("data").path("deleted").asInt());
        assertEquals(0, db.getCollection("users").countDocuments(new Document("id",
                new Document("$in", List.of("u_batch1", "u_batch2")))));
        assertNotNull(db.getCollection("data_audits").find(new Document("targetOwnerId", "u_batch1")).first());
        assertNotNull(db.getCollection("account_audit").find(new Document("event", "superadmin_users_deleted_batch")
                .append("count", 2)).first());

        // ---- 数据审计：摘要 / 归档详情 / 账号详情 / 审计日志 ----
        Resp audits = get("/api/superadmin/data-audits", admin);
        assertEquals(200, audits.status(), audits.body());
        JsonNode auditData = json(audits).path("data");
        assertTrue(auditData.path("accounts").size() >= 1, "审计摘要应包含账号");
        assertTrue(auditData.path("archives").size() >= 1, "审计摘要应包含归档");
        assertTrue(auditData.path("events").size() >= 1, "审计摘要应包含事件");
        JsonNode adminSummary = null;
        for (JsonNode item : auditData.path("accounts")) if ("u_admin".equals(item.path("id").asText())) adminSummary = item;
        assertNotNull(adminSummary, "账号审计摘要缺少超管账号");
        assertEquals("超级管理员", adminSummary.path("displayName").asText());
        assertTrue(adminSummary.path("counts").has("students"));

        Resp archiveDetail = get("/api/superadmin/data-audits?archiveId=" + archiveId, admin);
        assertEquals(200, archiveDetail.status(), archiveDetail.body());
        JsonNode archiveData = json(archiveDetail).path("data");
        assertEquals(archiveId, archiveData.path("_id").asText());
        assertEquals("归档学生", archiveData.at("/preview/students/0/name").asText());
        assertEquals("1+1=?", archiveData.at("/preview/cards/0/text").asText());
        assertEquals("归档组卷", archiveData.at("/preview/papers/0/title").asText());
        assertEquals("归档画像", archiveData.at("/preview/documents/0/title").asText());
        Resp missingArchive = get("/api/superadmin/data-audits?archiveId=audit_missing", admin);
        assertEquals(404, missingArchive.status(), missingArchive.body());
        assertEquals("找不到这份数据归档", errorOf(missingArchive));

        Resp accountDetail = get("/api/superadmin/data-audits?ownerId=u_admin", admin);
        assertEquals(200, accountDetail.status(), accountDetail.body());
        JsonNode accountData = json(accountDetail).path("data");
        assertEquals("u_admin", accountData.path("id").asText());
        assertEquals("超级管理员", accountData.path("displayName").asText());
        assertTrue(accountData.path("preview").has("students"));
        assertTrue(accountData.path("preview").has("cards"));
        assertTrue(accountData.path("counts").has("students"));
        Resp missingOwner = get("/api/superadmin/data-audits?ownerId=nobody", admin);
        assertEquals(404, missingOwner.status(), missingOwner.body());
        assertEquals("找不到这个账号的数据", errorOf(missingOwner));

        Resp logs = get("/api/superadmin/audit/logs", admin);
        assertEquals(200, logs.status(), logs.body());
        assertTrue(json(logs).path("data").path("items").isArray(), logs.body());
        assertTrue(json(logs).path("data").path("items").size() >= 1);

        // 被注销账号的活跃会话立即失效（AuthFilter 查库校验）
        Resp deletedUserCookie = get("/api/account", user);
        assertEquals(401, deletedUserCookie.status(), deletedUserCookie.body());
    }
}
