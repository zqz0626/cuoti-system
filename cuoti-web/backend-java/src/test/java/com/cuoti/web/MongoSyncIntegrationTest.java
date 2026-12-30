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
import org.junit.jupiter.api.BeforeEach;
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
import java.security.MessageDigest;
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
 * POST /api/mongo/sync（文件题库 → MongoDB 同步）集成测试，使用临时库与临时 CUOTI_HOME：
 * 权限（匿名 401 / 普通用户 403 / 超级管理员可用）、force 覆盖保护、题卡与学生导入（含分组目录、
 * 图片路径、同类题候选）、非题卡文档移出（周报_/重组卷_）、内嵌同类型题拆分与去重合并、
 * 旧状态规范化、其他账号数据不受影响、题库未配置时的报错。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class MongoSyncIntegrationTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final HttpClient HTTP = HttpClient.newHttpClient();
    private static final String MONGO_URI = firstNonBlank(
            System.getenv("CUOTI_TEST_MONGODB_URI"), System.getenv("MONGODB_URI"), "mongodb://127.0.0.1:27017");
    private static final String DB_NAME = "cuoti_java_mongo_sync_test_" + System.currentTimeMillis() + "_"
            + Long.toString(System.nanoTime() & 0xffffff, 16);
    private static final String SECRET = "java-mongo-sync-secret";
    private static final String SALT = "0123456789abcdef0123456789abcdef";
    private static final String ADMIN_PASSWORD = "AdminPass123";
    private static final String USER_PASSWORD = "UserPass123";
    private static final String CARD1_REL = "三年级/同步学生/2026-12-01/错题_001.md";
    private static final String CARD2_REL = "三年级/同步学生/2026-12-03/错题_002.md";
    private static final String SIMILAR_REL = "三年级/同步学生/2026-12-01/同类题_001.md";
    private static final Path HOME;
    private static final Path ROOT;
    private static final Path CONFIG;

    static {
        try {
            HOME = Files.createTempDirectory("cuoti-java-mongo-sync-");
            ROOT = Files.createDirectories(HOME.resolve("library"));
            CONFIG = HOME.resolve("config.json");
            Path day1 = Files.createDirectories(ROOT.resolve("三年级/同步学生/2026-12-01"));
            Path day3 = Files.createDirectories(ROOT.resolve("三年级/同步学生/2026-12-03"));
            Path day4 = Files.createDirectories(ROOT.resolve("三年级/同步学生/2026-12-04"));
            Files.write(day1.resolve("题图.png"), new byte[]{1, 2, 3, 4});
            Files.writeString(day1.resolve("错题_001.md"), String.join("\n",
                    "---",
                    "student: 同步学生",
                    "grade: 七上",
                    "date: 2026-12-01",
                    "topic: 有理数",
                    "topic_id: T1",
                    "point: 加法",
                    "cause: 粗心",
                    "difficulty: 易",
                    "status: 待分析",
                    "review_count: \"2\"",
                    "source: 课堂练习",
                    "---",
                    "## 原题", "", "1+1=?", "", "**我的答案：** 3", "", "**正确答案：** 2", "",
                    "## 解题过程", "", "直接相加。", ""), StandardCharsets.UTF_8);
            Files.writeString(day1.resolve("同类题_001.md"), String.join("\n",
                    "---",
                    "type: similar",
                    "source_card: 错题_001.md",
                    "date: 2026-12-02",
                    "student: 同步学生",
                    "review_count: \"1\"",
                    "status: 已分析",
                    "tags: 计算",
                    "---",
                    "### 同类题A",
                    "- 题目摘录：2+2=?",
                    "- 答案/提示：4",
                    "- 难度：易",
                    "- 来源：课本",
                    "- 相似点：都是加法",
                    "",
                    "### 同类题B",
                    "- 3+3=?",
                    ""), StandardCharsets.UTF_8);
            Files.writeString(day3.resolve("错题_002.md"), String.join("\n",
                    "---",
                    "grade: 七上",
                    "topic: 几何",
                    "topic_id: T2",
                    "point: 三角形",
                    "cause: 审题",
                    "difficulty: 中",
                    "status: 拓展",
                    "review_count: \"1\"",
                    "source: 作业",
                    "---",
                    "## 原题", "", "三角形内角和是多少？", ""), StandardCharsets.UTF_8);
            // 非题卡文档：位于学生日期目录里，但扫描时应跳过
            Files.writeString(day4.resolve("周报_001.md"), String.join("\n",
                    "---", "date: 2026-12-04", "---", "# 周报标题", "", "本周表现良好", ""), StandardCharsets.UTF_8);
            Map<String, Object> config = new LinkedHashMap<>();
            config.put("root", ROOT.toString());
            config.put("students", List.of(
                    Map.of("name", "同步学生", "grade", "七上", "group", "三年级"),
                    Map.of("name", "空学生", "grade", "八上")));
            Files.writeString(CONFIG, MAPPER.writeValueAsString(config), StandardCharsets.UTF_8);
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
        }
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
        Assumptions.assumeTrue(mongoAvailable, "MongoDB 不可达，跳过 Mongo 同步集成测试");
    }

    /** 每个用例前清空并放回历史遗留数据（旧周报卡、旧同类题卡、其他账号题卡）。 */
    @BeforeEach
    void resetData() {
        requireMongo();
        db.getCollection("cards").deleteMany(new Document());
        db.getCollection("students").deleteMany(new Document());
        db.getCollection("documents").deleteMany(new Document());
        db.getCollection("users").deleteMany(new Document());
        double now = System.currentTimeMillis();
        db.getCollection("cards").insertMany(List.of(
                new Document("_id", "周报_旧.md").append("ownerId", "local").append("relPath", "周报_旧.md")
                        .append("type", "wrong").append("student", "同步学生").append("date", "2026-11-01")
                        .append("body", "# 旧周报标题\n\n内容第一行"),
                new Document("_id", "重组卷_旧.md").append("ownerId", "local").append("relPath", "重组卷_旧.md")
                        .append("type", "wrong").append("student", "同步学生").append("date", "2026-11-02")
                        .append("body", "# 旧重组卷标题\n\n内容"),
                new Document("_id", "similar_existing").append("ownerId", "local").append("type", "similar")
                        .append("question", "已有同类题").append("answer", "1").append("dedupeKey", "existing-key")
                        .append("date", "2026-11-03"),
                new Document("_id", "other_owner_card").append("ownerId", "other_owner").append("type", "wrong")
                        .append("relPath", "其他/卡.md").append("student", "别人").append("question", "别人的题")));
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
            HttpResponse<String> response = HTTP.send(builder.build(),
                    HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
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

    private String errorOf(Resp response) {
        return json(response).path("error").asText();
    }

    private String loginCookie(String account, String password) {
        Resp response = post("/api/login", Map.of("username", account, "password", password), null);
        assertEquals(200, response.status(), response.body());
        String raw = response.setCookie();
        assertTrue(raw.contains("cuoti_session="), raw);
        return raw.split(";", 2)[0];
    }

    private void seedUser(String id, int accountId, String username, String role, String password) {
        db.getCollection("users").insertOne(new Document()
                .append("id", id).append("accountId", accountId).append("username", username).append("usernameKey", username)
                .append("displayName", username).append("role", role).append("status", "active")
                .append("email", username + "@example.com").append("emailKey", username + "@example.com")
                .append("createdAt", new Date()).append("updatedAt", new Date()).append("profile", new Document())
                .append("sessionVersion", 0).append("salt", SALT).append("passwordHash", SessionTokens.scryptHash(password, SALT)));
    }

    private static String sha1Hex(String value) {
        try {
            byte[] bytes = MessageDigest.getInstance("SHA-1").digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder out = new StringBuilder();
            for (byte b : bytes) out.append(String.format("%02x", b));
            return out.toString();
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }

    /** 账号模式下：匿名 401、普通用户 403、超级管理员可同步；已有题卡必须 force=1；只影响当前账号工作区。 */
    @Test
    void syncRequiresSuperAdminAndForceWhenCardsExist() {
        requireMongo();
        seedUser("u_admin", 1, "admin", "super_admin", ADMIN_PASSWORD);
        seedUser("u_user", 2, "user", "user", USER_PASSWORD);

        Resp anonymous = post("/api/mongo/sync", Map.of(), null);
        assertEquals(401, anonymous.status(), anonymous.body());
        assertEquals("需要登录", errorOf(anonymous));
        String userCookie = loginCookie("2", USER_PASSWORD);
        Resp forbidden = post("/api/mongo/sync", Map.of(), userCookie);
        assertEquals(403, forbidden.status(), forbidden.body());
        assertEquals("需要超级管理员权限", errorOf(forbidden));

        String adminCookie = loginCookie("1", ADMIN_PASSWORD);
        // 库里已有题卡（resetData 放入的历史卡）：未带 force=1 必须拒绝
        Resp blocked = post("/api/mongo/sync", Map.of(), adminCookie);
        assertEquals(409, blocked.status(), blocked.body());
        assertEquals("MongoDB 已有题卡，禁止从文件覆盖；确需重建请加 ?force=1", errorOf(blocked));
        assertEquals(4, db.getCollection("cards").countDocuments(), "被拒绝的同步不应改动数据");

        Resp synced = post("/api/mongo/sync?force=1", Map.of(), adminCookie);
        assertEquals(200, synced.status(), synced.body());
        JsonNode data = json(synced).path("data");
        assertEquals(2, data.path("students").asInt());
        assertEquals(db.getCollection("cards").estimatedDocumentCount(), data.path("cards").asLong());

        // 同步写入当前管理员账号（ownerId=u_admin）的工作区
        assertEquals(2, db.getCollection("cards").countDocuments(new Document("ownerId", "u_admin").append("type", "wrong")));
        assertEquals(2, db.getCollection("cards").countDocuments(new Document("ownerId", "u_admin").append("type", "similar")));
        Document card = db.getCollection("cards").find(new Document("_id", CARD1_REL).append("ownerId", "u_admin")).first();
        assertNotNull(card);
        assertEquals("wrong", card.getString("type"));
        Document student = db.getCollection("students").find(new Document("_id", "u_admin:同步学生")).first();
        assertNotNull(student);
        assertEquals("u_admin", student.getString("ownerId"));
        // 其他账号（local）的历史卡未被管理员同步动过
        assertNotNull(db.getCollection("cards").find(new Document("_id", "周报_旧.md")).first());
    }

    /** 本地模式全流程：文件题卡/学生导入、图片路径、旧文档移出、内嵌同类题拆分与状态规范化。 */
    @Test
    void syncImportsFilesQuarantinesAndMigratesEmbeddedSimilars() throws Exception {
        requireMongo();
        Resp blocked = post("/api/mongo/sync", Map.of(), null);
        assertEquals(409, blocked.status(), blocked.body());

        Resp synced = post("/api/mongo/sync?force=1", Map.of(), null);
        assertEquals(200, synced.status(), synced.body());
        JsonNode data = json(synced).path("data");
        assertEquals(2, data.path("students").asInt());
        long estimated = db.getCollection("cards").estimatedDocumentCount();
        assertEquals(estimated, data.path("cards").asLong());

        // ---- 错题卡：仅文件中的两张（按目录扫描；周报_001.md 被跳过） ----
        List<String> wrongIds = new ArrayList<>();
        db.getCollection("cards").find(new Document("ownerId", "local").append("type", "wrong"))
                .forEach(card -> wrongIds.add(card.getString("_id")));
        assertEquals(2, wrongIds.size(), wrongIds.toString());
        assertTrue(wrongIds.contains(CARD1_REL));
        assertTrue(wrongIds.contains(CARD2_REL));
        assertFalse(wrongIds.contains("周报_001.md"));

        Document card1 = db.getCollection("cards").find(new Document("_id", CARD1_REL)).first();
        assertNotNull(card1);
        assertEquals("local", card1.getString("ownerId"));
        assertEquals("wrong", card1.getString("type"));
        assertEquals(CARD1_REL, card1.getString("relPath"));
        assertEquals("同步学生", card1.getString("student"));
        assertEquals("七上", card1.getString("grade"));
        assertEquals("T1", card1.getString("topicId"));
        assertEquals("有理数", card1.getString("topic"));
        assertEquals("加法", card1.getString("point"));
        assertEquals("粗心", card1.getString("cause"));
        assertEquals("待分析", card1.getString("status"));
        assertEquals("易", card1.getString("difficulty"));
        assertEquals(2L, ((Number) card1.get("reviewCount")).longValue());
        assertEquals("2026-12-01", card1.getString("date"));
        assertEquals("三年级/同步学生/2026-12-01", card1.getString("dir"));
        assertNotNull(card1.get("syncedAt"), "应写入 syncedAt");
        List<?> images = card1.getList("images", Object.class);
        assertEquals(1, images.size());
        Document image = (Document) images.get(0);
        assertEquals("题图.png", image.getString("name"));
        assertEquals("三年级/同步学生/2026-12-01/题图.png", image.getString("path"));
        Document meta = card1.get("meta", Document.class);
        assertEquals("T1", meta.getString("topic_id"));
        assertEquals("2", meta.getString("review_count"));
        assertEquals("课堂练习", meta.getString("source"));
        String body = card1.getString("body");
        assertTrue(body.startsWith("## 原题"), body);
        assertTrue(body.contains("**我的答案：** 3"), body);
        assertFalse(body.contains("student: 同步学生"), "正文应去掉 frontmatter");
        List<?> embedded = card1.getList("similar", Object.class);
        assertEquals(1, embedded.size());
        Document embedded0 = (Document) embedded.get(0);
        assertEquals("同类题_001.md", embedded0.getString("name"));
        assertEquals(SIMILAR_REL, embedded0.getString("relPath"));
        assertEquals("三年级/同步学生/2026-12-01", embedded0.getString("dir"));
        assertEquals("similar", embedded0.get("meta", Document.class).getString("type"));
        assertTrue(embedded0.getString("body").contains("### 同类题A"));

        // 第二张卡：date 取目录名、status=拓展 被规范化为已分析、meta.status 同步更新
        Document card2 = db.getCollection("cards").find(new Document("_id", CARD2_REL)).first();
        assertNotNull(card2);
        assertEquals("2026-12-03", card2.getString("date"));
        assertEquals("几何", card2.getString("topic"));
        assertEquals(1L, ((Number) card2.get("reviewCount")).longValue());
        assertEquals("已分析", card2.getString("status"), "旧状态「拓展」应规范化为「已分析」");
        assertEquals("已分析", card2.get("meta", Document.class).getString("status"));
        assertTrue(card2.getList("images", Object.class).isEmpty());
        assertTrue(card2.getList("similar", Object.class).isEmpty());

        // ---- 非题卡文档移出：周报_旧.md / 重组卷_旧.md → documents，题卡里删除 ----
        assertNull(db.getCollection("cards").find(new Document("_id", "周报_旧.md")).first());
        assertNull(db.getCollection("cards").find(new Document("_id", "重组卷_旧.md")).first());
        Document weekly = db.getCollection("documents").find(new Document("_id", "source:周报_旧.md")).first();
        assertNotNull(weekly, "旧周报卡应移到 documents");
        assertEquals("local", weekly.getString("ownerId"));
        assertEquals("学情周报", weekly.getString("type"));
        assertEquals("旧周报标题", weekly.getString("title"));
        assertEquals("周报_旧.md", weekly.getString("path"));
        assertEquals("2026-11-01", weekly.getString("date"));
        assertEquals("同步学生", weekly.getString("student"));
        assertTrue(weekly.getString("content").contains("内容第一行"));
        assertEquals("从错题卡片中移出的非题卡文档", weekly.getString("source"));
        assertNotNull(weekly.get("createdAt"));
        assertNotNull(weekly.get("updatedAt"));
        Document paperSnapshot = db.getCollection("documents").find(new Document("_id", "source:重组卷_旧.md")).first();
        assertNotNull(paperSnapshot, "旧重组卷卡应移到 documents");
        assertEquals("组卷快照", paperSnapshot.getString("type"));
        assertEquals("旧重组卷标题", paperSnapshot.getString("title"));
        // 移出操作幂等：再同步一次后文档仍为一份，不覆盖已有内容
        db.getCollection("documents").updateOne(new Document("_id", "source:周报_旧.md"),
                new Document("$set", new Document("content", "已保留内容")));
        Resp again = post("/api/mongo/sync?force=1", Map.of(), null);
        assertEquals(200, again.status(), again.body());
        assertEquals(1, db.getCollection("documents").countDocuments(new Document("_id", "source:周报_旧.md")));
        assertEquals("已保留内容", db.getCollection("documents").find(new Document("_id", "source:周报_旧.md")).first().getString("content"));

        // ---- 旧同类型题卡保留；内嵌同类题拆分为独立 similar 卡（两份） ----
        assertNotNull(db.getCollection("cards").find(new Document("_id", "similar_existing")).first(),
                "同步不删除既有 same-type 卡");
        String legacyKey1 = CARD1_REL + "|" + SIMILAR_REL + "|0";
        String legacyKey2 = CARD1_REL + "|" + SIMILAR_REL + "|1";
        String id1 = "similar_legacy_" + sha1Hex(legacyKey1).substring(0, 20);
        String id2 = "similar_legacy_" + sha1Hex(legacyKey2).substring(0, 20);
        Document similar1 = db.getCollection("cards").find(new Document("_id", id1)).first();
        Document similar2 = db.getCollection("cards").find(new Document("_id", id2)).first();
        assertNotNull(similar1, "缺少拆分出的同类题 1：" + id1);
        assertNotNull(similar2, "缺少拆分出的同类题 2：" + id2);
        for (Document sim : List.of(similar1, similar2)) {
            assertEquals("local", sim.getString("ownerId"));
            assertEquals("similar", sim.getString("type"));
            assertEquals("同步学生", sim.getString("student"));
            assertEquals("七上", sim.getString("grade"));
            assertEquals("2026-12-02", sim.getString("date"));
            assertEquals(List.of(CARD1_REL), sim.getList("relatedWrongIds", String.class));
            assertNotNull(sim.getString("dedupeKey"));
            assertEquals("similar", sim.get("meta", Document.class).getString("type"));
        }
        assertEquals("2+2=?", similar1.getString("question"));
        assertEquals("4", similar1.getString("answer"));
        assertEquals("都是加法", similar1.getString("similarity"));
        assertEquals("课本", similar1.getString("source"));
        assertEquals("已分析", similar1.getString("status"));
        assertEquals(legacyKey1, similar1.getString("legacyKey"));
        assertEquals("1", similar1.get("meta", Document.class).getString("review_count"));
        assertEquals("3+3=?", similar2.getString("question"));
        assertEquals("", similar2.getString("answer"));
        assertEquals("历史同类型题", similar2.getString("source"));
        assertEquals(legacyKey2, similar2.getString("legacyKey"));
        // 再次同步：legacyKey 固定的同类题不重复创建，且仍只有这两张
        assertEquals(2, db.getCollection("cards").countDocuments(new Document("ownerId", "local").append("type", "similar")
                .append("legacyKey", new Document("$exists", true))));

        // ---- 学生重建：统计/题卡摘要/同类题候选，空学生也保留 ----
        assertEquals(2, db.getCollection("students").countDocuments(new Document("ownerId", "local")));
        Document student = db.getCollection("students").find(new Document("_id", "local:同步学生")).first();
        assertNotNull(student);
        assertEquals("同步学生", student.getString("name"));
        assertEquals("七上", student.getString("grade"));
        assertEquals("三年级", student.getString("group"));
        assertEquals("local", student.getString("ownerId"));
        assertEquals(2, ((Number) student.get("count")).intValue());
        assertEquals(1, ((Number) student.get("unanalyzed")).intValue());
        assertEquals(3, ((Number) student.get("reviewTotal")).intValue());
        assertEquals("2026-12-03", student.getString("lastDate"));
        List<?> topics = student.getList("topics", Object.class);
        assertEquals(2, topics.size());
        java.util.Set<String> topicNames = new java.util.HashSet<>();
        for (Object rawTopic : topics) {
            Document topic = (Document) rawTopic;
            topicNames.add(topic.getString("name"));
            assertEquals(1, ((Number) topic.get("count")).intValue());
        }
        assertEquals(java.util.Set.of("几何", "有理数"), topicNames);
        List<?> studentCards = student.getList("cards", Object.class);
        assertEquals(2, studentCards.size());
        assertEquals(CARD2_REL, ((Document) studentCards.get(0)).getString("relPath"), "学生题卡按日期倒序");
        assertEquals(CARD1_REL, ((Document) studentCards.get(1)).getString("relPath"));
        List<?> studentSimilar = student.getList("similar", Object.class);
        assertEquals(2, studentSimilar.size());
        assertEquals(2, ((Number) student.get("similarCount")).intValue());
        Document candidate1 = (Document) studentSimilar.get(0);
        assertEquals(SIMILAR_REL + "#1", candidate1.getString("id"));
        assertEquals("similar", candidate1.getString("kind"));
        assertEquals("错题_001.md", candidate1.getString("parentCard"));
        assertEquals("2026-12-02", candidate1.getString("date"));
        assertEquals("同步学生", candidate1.getString("student"));
        assertEquals("七上", candidate1.getString("grade"));
        assertEquals("已分析", candidate1.getString("status"));
        assertEquals("同类题A", candidate1.getString("title"));
        assertEquals("2+2=?", candidate1.getString("question"));
        assertEquals("4", candidate1.getString("answer"));
        assertEquals("易", candidate1.getString("difficulty"));
        assertEquals("课本", candidate1.getString("source"));
        assertEquals("都是加法", candidate1.getString("similarity"));
        assertEquals(1, ((Number) candidate1.get("reviewCount")).intValue());
        Document candidate2 = (Document) studentSimilar.get(1);
        assertEquals(SIMILAR_REL + "#2", candidate2.getString("id"));
        assertEquals("同类题B", candidate2.getString("title"));
        assertEquals("3+3=?", candidate2.getString("question"));
        assertEquals("", candidate2.getString("answer"));

        Document empty = db.getCollection("students").find(new Document("_id", "local:空学生")).first();
        assertNotNull(empty, "没有目录的学生也应写入 students");
        assertEquals(0, ((Number) empty.get("count")).intValue());
        assertTrue(empty.getList("cards", Object.class).isEmpty());
        assertTrue(empty.getList("similar", Object.class).isEmpty());
        assertEquals(0, ((Number) empty.get("similarCount")).intValue());

        // 其他账号题卡不受影响
        assertNotNull(db.getCollection("cards").find(new Document("_id", "other_owner_card")).first());

        // /api/mongo/status 的 lastSync 在同步后更新
        Resp status = get("/api/mongo/status", null);
        assertEquals(200, status.status(), status.body());
        JsonNode statusData = json(status).path("data");
        assertFalse(statusData.path("lastSync").asText().isEmpty(), status.body());
        assertEquals(db.getCollection("cards").estimatedDocumentCount(), statusData.path("cards").asLong());
    }

    /** 错题库未配置（root 不存在）时返回与 Node 相同的错误；不会改动已有数据。 */
    @Test
    void syncFailsWhenLibraryNotConfigured() throws Exception {
        requireMongo();
        String original = Files.readString(CONFIG, StandardCharsets.UTF_8);
        try {
            Map<String, Object> broken = new LinkedHashMap<>();
            broken.put("root", HOME.resolve("missing-library").toString());
            Files.writeString(CONFIG, MAPPER.writeValueAsString(broken), StandardCharsets.UTF_8);
            db.getCollection("cards").deleteMany(new Document());
            Resp failed = post("/api/mongo/sync", Map.of(), null);
            assertEquals(500, failed.status(), failed.body());
            assertEquals("错题库尚未配置，无法同步到 MongoDB", errorOf(failed));
            assertTrue(db.getCollection("cards").find().first() == null, "失败的同步不应写入题卡");
        } finally {
            Files.writeString(CONFIG, original, StandardCharsets.UTF_8);
        }
    }
}
