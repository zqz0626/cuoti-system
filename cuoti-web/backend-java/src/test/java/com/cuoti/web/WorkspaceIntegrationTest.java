package com.cuoti.web;

import com.cuoti.web.service.PdfService;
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
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Base64;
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
 * J3 工作区核心业务集成测试：真实 MongoDB 临时库 + 临时 CUOTI_HOME（含 config.json 与题库根目录）。
 * 覆盖：分类数据、学生新增/改年级、题卡保存/读取/编辑/复习次数、同类型题读取与正文重建、
 * 组卷保存/列表/结果/删除、学习报告与文档/周报汇总、图片读取、同步 PDF 导出。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class WorkspaceIntegrationTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final HttpClient HTTP = HttpClient.newHttpClient();
    private static final String MONGO_URI = firstNonBlank(
            System.getenv("CUOTI_TEST_MONGODB_URI"), System.getenv("MONGODB_URI"), "mongodb://127.0.0.1:27017");
    private static final String DB_NAME = "cuoti_java_workspace_test_" + System.currentTimeMillis() + "_"
            + Long.toString(System.nanoTime() & 0xffffff, 16);
    private static final String SECRET = "java-workspace-test-secret";
    private static final byte[] SAMPLE_PNG = new byte[]{(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4};
    private static final Path HOME;
    private static final Path ROOT;

    static {
        try {
            HOME = Files.createTempDirectory("cuoti-java-ws-");
            ROOT = Files.createDirectories(HOME.resolve("library"));
            Files.writeString(HOME.resolve("config.json"),
                    "{\"root\":\"" + ROOT.toString().replace("\\", "\\\\") + "\"}");
            Files.write(ROOT.resolve("sample.png"), SAMPLE_PNG);
        } catch (IOException error) {
            throw new IllegalStateException(error);
        }
    }

    @LocalServerPort
    private int port;

    @Autowired
    private PdfService pdfService;

    private MongoClient rawClient;
    private MongoDatabase db;
    private boolean mongoAvailable = true;

    private record Resp(int status, byte[] bytes, String contentType, String disposition, String cacheControl) {
        String text() {
            return new String(bytes, StandardCharsets.UTF_8);
        }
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
        Assumptions.assumeTrue(mongoAvailable, "MongoDB 不可达，跳过 J3 工作区集成测试");
    }

    private Resp request(String method, String path, Object body) {
        try {
            HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path));
            if (body != null) {
                builder.header("Content-Type", "application/json");
                builder.method(method, HttpRequest.BodyPublishers.ofString(MAPPER.writeValueAsString(body)));
            } else {
                builder.method(method, HttpRequest.BodyPublishers.noBody());
            }
            HttpResponse<byte[]> response = HTTP.send(builder.build(), HttpResponse.BodyHandlers.ofByteArray());
            return new Resp(response.statusCode(), response.body(),
                    response.headers().firstValue("content-type").orElse(""),
                    response.headers().firstValue("content-disposition").orElse(""),
                    response.headers().firstValue("cache-control").orElse(""));
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }

    private Resp get(String path) {
        return request("GET", path, null);
    }

    private Resp post(String path, Object body) {
        return request("POST", path, body);
    }

    private Resp patch(String path, Object body) {
        return request("PATCH", path, body);
    }

    private Resp delete(String path) {
        return request("DELETE", path, null);
    }

    private JsonNode json(Resp response) {
        try {
            return MAPPER.readTree(response.bytes());
        } catch (IOException error) {
            throw new IllegalStateException(error);
        }
    }

    private String errorOf(Resp response) {
        return json(response).path("error").asText();
    }

    private static String enc(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
    }

    private static Map<String, Object> mapOf(Object... pairs) {
        Map<String, Object> map = new LinkedHashMap<>();
        for (int index = 0; index < pairs.length; index += 2) map.put(String.valueOf(pairs[index]), pairs[index + 1]);
        return map;
    }

    private void createStudent(String name, String grade) {
        Resp response = post("/api/students", mapOf("name", name, "grade", grade, "group", "测试组"));
        assertEquals(200, response.status(), response.text());
    }

    private String createCard(String student, String question) {
        Resp response = post("/api/cards", mapOf("student", student, "question", question,
                "correctAnswer", "2", "myAnswer", "3", "analysis", "直接相加", "topic", "有理数",
                "point", "有理数加法", "cause", "粗心", "difficulty", "易", "tags", List.of("计算")));
        assertEquals(200, response.status(), response.text());
        return json(response).at("/data/path").asText();
    }

    @Test
    void taxonomyEndpointMatchesNodeShape() {
        requireMongo();
        Resp response = get("/api/taxonomy");
        assertEquals(200, response.status(), response.text());
        JsonNode data = json(response).path("data");
        assertEquals(6, data.path("grades").size());
        assertEquals("七上", data.at("/grades/0").asText());
        assertEquals(30, data.path("topics").size());
        JsonNode topic = data.at("/topics/0");
        assertEquals("A01", topic.path("id").asText());
        assertEquals("有理数", topic.path("name").asText());
        assertEquals("七上", topic.path("grade").asText());
        assertTrue(topic.path("points").size() >= 5);
        assertTrue(topic.path("commonErrors").isArray());
        assertEquals(10, data.path("causes").size());
        assertEquals("计算失误", data.at("/causes/0").asText());
        assertEquals("易", data.at("/difficulty/0").asText());
        assertEquals("待分析", data.at("/statuses/1").asText());
        assertFalse(data.path("aiEnabled").asBoolean());
    }

    @Test
    void studentsAddAndUpdate() {
        requireMongo();
        Resp created = post("/api/students", mapOf("name", "分类测试生", "grade", "七上",
                "className", "1班", "group", "A组"));
        assertEquals(200, created.status(), created.text());
        JsonNode data = json(created).path("data");
        assertEquals("local:分类测试生", data.path("id").asText());
        assertEquals("分类测试生", data.path("name").asText());
        assertEquals("七上", data.path("grade").asText());
        assertEquals("1班", data.path("class_name").asText());
        assertEquals("A组", data.path("group").asText());
        assertFalse(data.has("_id"));
        assertFalse(data.has("ownerId"));
        Document stored = db.getCollection("students").find(new Document("_id", "local:分类测试生")).first();
        assertNotNull(stored);
        assertEquals("local", stored.getString("ownerId"));
        assertEquals("七上", stored.getString("grade"));
        assertEquals("1班", stored.getString("class_name"));
        assertEquals("A组", stored.getString("group"));
        assertNotNull(stored.getString("created_at"));
        assertEquals(1, db.getCollection("students").countDocuments(new Document("_id", "local:分类测试生")));

        // 同 owner 下重名拒绝
        Resp duplicate = post("/api/students", mapOf("name", "分类测试生", "grade", "八上"));
        assertEquals(409, duplicate.status());
        assertTrue(errorOf(duplicate).contains("已经存在"), errorOf(duplicate));
        // 缺少字段
        Resp missing = post("/api/students", mapOf("name", "缺年级"));
        assertEquals(400, missing.status());
        assertEquals("缺少学生姓名或年级", errorOf(missing));

        // 修改当前年级
        Resp patched = patch("/api/student", mapOf("name", "分类测试生", "grade", "七下"));
        assertEquals(200, patched.status(), patched.text());
        assertEquals("七下", json(patched).at("/data/grade").asText());
        assertEquals("分类测试生", json(patched).at("/data/name").asText());
        assertEquals("七下", db.getCollection("students").find(new Document("_id", "local:分类测试生")).first().getString("grade"));
        assertNotNull(db.getCollection("students").find(new Document("_id", "local:分类测试生")).first().get("updatedAt"));
        Resp noStudent = patch("/api/student", mapOf("name", "不存在的学生", "grade", "八上"));
        assertEquals(404, noStudent.status());
        assertEquals("找不到这个学生", errorOf(noStudent));
        Resp badGrade = patch("/api/student", mapOf("name", "分类测试生"));
        assertEquals(400, badGrade.status());
        assertEquals("缺少学生姓名或新年级", errorOf(badGrade));
    }

    @Test
    void cardsSaveReadUpdateAndReview() {
        requireMongo();
        createStudent("卡片学生", "七上");
        String image = "data:image/png;base64," + Base64.getEncoder().encodeToString(new byte[]{1, 2, 3, 4});
        Map<String, Object> body = mapOf(
                "student", "卡片学生", "question", " 1+1=? ", "myAnswer", "3", "correctAnswer", "2",
                "analysis", "直接相加", "notes", "注意检查", "topic", "", "point", "有理数加法",
                "cause", "", "difficulty", "超难", "status", "未知",
                "tags", List.of("计算", "粗心的错因标签很长", "计算"), "image", image,
                "answerImage", "", "grade", "七上", "topic_id", "A01", "source", "");
        Resp created = post("/api/cards", body);
        assertEquals(200, created.status(), created.text());
        JsonNode data = json(created).path("data");
        String cardId = data.path("path").asText();
        assertTrue(cardId.startsWith("mongo_"), cardId);
        assertEquals("", data.path("image").asText());
        assertEquals(LocalDate.now().toString(), data.path("date").asText());

        Document card = db.getCollection("cards").find(new Document("_id", cardId)).first();
        assertNotNull(card);
        assertEquals("local", card.getString("ownerId"));
        assertEquals("wrong", card.getString("type"));
        assertEquals(cardId, card.getString("relPath"));
        assertEquals("卡片学生", card.getString("student"));
        assertEquals("七上", card.getString("grade"));
        assertEquals("未分类", card.getString("topic"));
        assertEquals("待分析", card.getString("cause"));
        assertEquals("中", card.getString("difficulty"));
        assertEquals("待分析", card.getString("status"));
        assertEquals("A01", card.getString("topicId"));
        assertEquals("有理数加法", card.getString("point"));
        assertEquals(0, card.getInteger("reviewCount"));
        assertEquals(LocalDate.now().toString(), card.getString("date"));
        List<String> tags = card.getList("tags", String.class);
        assertEquals(List.of("计算", "粗心的错因标签"), tags);
        String markdown = card.getString("body");
        assertTrue(markdown.contains("## 原题\n\n1+1=?"), markdown);
        assertTrue(markdown.contains("**我的答案：** 3"));
        assertTrue(markdown.contains("**正确答案：** 2"));
        assertTrue(markdown.contains("## 错因\n\n待分析"));
        assertTrue(markdown.contains("**思路：** 直接相加"));
        assertTrue(markdown.contains("## 补充备注\n\n注意检查"));
        assertTrue(markdown.contains("- 识别信号：有理数加法"));
        assertTrue(markdown.endsWith("下次遇到：不要跳步，先写清依据\n"));
        Document metadata = card.get("meta", Document.class);
        assertEquals("卡片学生", metadata.getString("student"));
        assertEquals("七上", metadata.getString("grade"));
        assertEquals("未分类", metadata.getString("topic"));
        assertEquals("A01", metadata.getString("topic_id"));
        assertEquals("待分析", metadata.getString("cause"));
        assertEquals("中", metadata.getString("difficulty"));
        assertEquals("待分析", metadata.getString("status"));
        assertEquals("手动录入", metadata.getString("source"));
        assertEquals("0", metadata.getString("review_count"));
        assertEquals(List.of("计算", "粗心的错因标签"), metadata.getList("tags", String.class));
        assertEquals("", metadata.getString("cause_2"));
        assertNotNull(metadata.getString("recorded_at"));
        List<Document> images = card.getList("images", Document.class);
        assertEquals(1, images.size());
        assertEquals("题图", images.get(0).getString("name"));
        assertEquals(image, images.get(0).getString("path"));
        assertTrue(card.get("createdAt") instanceof Date);

        // 读取题卡详情
        Resp got = get("/api/card?path=" + enc(cardId));
        assertEquals(200, got.status(), got.text());
        JsonNode detail = json(got).path("data");
        assertFalse(detail.has("_id"));
        assertFalse(detail.has("syncedAt"));
        assertEquals(cardId, detail.path("relPath").asText());
        assertEquals("卡片学生", detail.path("student").asText());
        assertEquals("local", detail.path("ownerId").asText());
        assertEquals(markdown, detail.path("body").asText());
        assertEquals(0, detail.path("similar").size());
        assertTrue(detail.path("similar").isArray());
        assertTrue(detail.path("createdAt").asText().endsWith("Z"));
        Resp missingCard = get("/api/card?path=mongo_missing");
        assertEquals(404, missingCard.status());
        assertEquals("找不到这张错题卡", errorOf(missingCard));

        // 编辑：空值回退、难度非法回退、拓展归并为已分析、标签字符串输入
        String originalBody = card.getString("body");
        Resp edited = patch("/api/card", mapOf("path", cardId, "topic", "", "point", "新知识点",
                "cause", "", "difficulty", "超难", "status", "拓展", "tags", "标签A,标签B 标签A"));
        assertEquals(200, edited.status(), edited.text());
        assertEquals(cardId, json(edited).at("/data/path").asText());
        Document updated = db.getCollection("cards").find(new Document("_id", cardId)).first();
        assertEquals("未分类", updated.getString("topic"));
        assertEquals("待分析", updated.getString("cause"));
        assertEquals("中", updated.getString("difficulty"));
        assertEquals("已分析", updated.getString("status"));
        assertEquals("新知识点", updated.getString("point"));
        assertEquals(List.of("标签A", "标签B"), updated.getList("tags", String.class));
        assertEquals(originalBody, updated.getString("body"));
        Document updatedMeta = updated.get("meta", Document.class);
        assertEquals("未分类", updatedMeta.getString("topic"));
        assertEquals("待分析", updatedMeta.getString("cause"));
        assertEquals("中", updatedMeta.getString("difficulty"));
        assertEquals("已分析", updatedMeta.getString("status"));
        assertEquals("新知识点", updatedMeta.getString("point"));
        assertEquals(List.of("标签A", "标签B"), updatedMeta.getList("tags", String.class));
        assertNotNull(updated.get("updatedAt"));
        assertTrue(updated.get("updatedAt") instanceof Date);
        Resp editMissing = patch("/api/card", mapOf("topic", "x"));
        assertEquals(400, editMissing.status());
        assertEquals("缺少题卡 path", errorOf(editMissing));
        Resp editUnknown = patch("/api/card", mapOf("path", "mongo_missing", "topic", "x"));
        assertEquals(404, editUnknown.status());
        assertEquals("找不到这张题卡", errorOf(editUnknown));

        // 复习次数：+2 → -5（归零）→ -1（仍为 0）
        Resp plus = post("/api/card/review", mapOf("path", cardId, "delta", 2));
        assertEquals(200, plus.status(), plus.text());
        assertEquals(cardId, json(plus).at("/data/path").asText());
        assertEquals(2, json(plus).at("/data/reviewCount").asInt());
        assertEquals("2", db.getCollection("cards").find(new Document("_id", cardId)).first()
                .get("meta", Document.class).getString("review_count"));
        Resp minus = post("/api/card/review", mapOf("path", cardId, "delta", -5));
        assertEquals(200, minus.status());
        assertEquals(0, json(minus).at("/data/reviewCount").asInt());
        Resp minusAgain = post("/api/card/review", mapOf("path", cardId, "delta", "-1"));
        assertEquals(0, json(minusAgain).at("/data/reviewCount").asInt());
        assertEquals("0", db.getCollection("cards").find(new Document("_id", cardId)).first()
                .get("meta", Document.class).getString("review_count"));
        Resp zero = post("/api/card/review", mapOf("path", cardId, "delta", 0));
        assertEquals(400, zero.status());
        assertEquals("增量必须是非零整数", errorOf(zero));
        Resp nan = post("/api/card/review", mapOf("path", cardId, "delta", "abc"));
        assertEquals(400, nan.status());
        assertEquals("增量必须是非零整数", errorOf(nan));
        Resp noPath = post("/api/card/review", mapOf("delta", 1));
        assertEquals(400, noPath.status());
        assertEquals("缺少题卡路径", errorOf(noPath));
        Resp reviewUnknown = post("/api/card/review", mapOf("path", "mongo_missing", "delta", 1));
        assertEquals(404, reviewUnknown.status());
        assertEquals("找不到这张题卡", errorOf(reviewUnknown));

        // 保存校验
        Resp noStudent = post("/api/cards", mapOf("student", ""));
        assertEquals(400, noStudent.status());
        assertEquals("缺少学生，以及原题或题图", errorOf(noStudent));
        Resp ghostStudent = post("/api/cards", mapOf("student", "不存在的学生", "question", "1+1"));
        assertEquals(400, ghostStudent.status());
        assertEquals("学生「不存在的学生」不存在，先新增学生", errorOf(ghostStudent));

        // 只有题图、没有文字也可以保存
        Resp imageOnly = post("/api/cards", mapOf("student", "卡片学生", "image", image));
        assertEquals(200, imageOnly.status(), imageOnly.text());
        Document imageCard = db.getCollection("cards").find(new Document("_id", json(imageOnly).at("/data/path").asText())).first();
        assertTrue(imageCard.getString("body").contains("## 原题\n\n（见题图）"));
    }

    @Test
    void similarCardReadsAndRebuildsBody() {
        requireMongo();
        createStudent("同类题学生", "七上");
        String wrongId = createCard("同类题学生", "3+3=?");
        Document similar = new Document("_id", "similar_t1")
                .append("relPath", "similar_t1")
                .append("ownerId", "local")
                .append("type", "similar")
                .append("student", "同类题学生")
                .append("grade", "七上")
                .append("topic", "有理数")
                .append("point", "加法")
                .append("cause", "待分析")
                .append("difficulty", "中")
                .append("status", "待分析")
                .append("reviewCount", 0)
                .append("date", LocalDate.now().toString())
                .append("question", "2+2=?")
                .append("answer", "4")
                .append("analysis", "直接相加")
                .append("similarity", "同类型加法")
                .append("body", "## 原题\n\n2+2=?")
                .append("images", new ArrayList<>())
                .append("relatedWrongIds", List.of(wrongId))
                .append("meta", new Document("type", "similar"))
                .append("createdAt", new Date());
        db.getCollection("cards").insertOne(similar);

        Resp similarGot = get("/api/card?path=similar_t1");
        assertEquals(200, similarGot.status(), similarGot.text());
        JsonNode similarData = json(similarGot).path("data");
        assertEquals(List.of(wrongId), MAPPER.convertValue(similarData.path("relatedWrongIds"), List.class));
        assertEquals(wrongId, similarData.at("/relatedWrongs/0/id").asText());
        assertEquals("同类题学生", similarData.at("/relatedWrongs/0/student").asText());
        assertEquals("wrong", similarData.at("/relatedWrongs/0/type").asText());
        assertEquals(0, similarData.path("similar").size());

        Resp wrongGot = get("/api/card?path=" + enc(wrongId));
        assertEquals(200, wrongGot.status(), wrongGot.text());
        JsonNode wrongData = json(wrongGot).path("data");
        assertEquals(1, wrongData.path("similar").size());
        JsonNode sim = wrongData.at("/similar/0");
        assertEquals("similar_t1", sim.path("id").asText());
        assertEquals("similar", sim.path("type").asText());
        assertEquals("有理数：2+2=?", sim.path("name").asText());
        assertEquals("2+2=?", sim.path("question").asText());
        assertEquals("同类型加法", sim.path("similarity").asText());
        assertEquals("similar", sim.at("/meta/type").asText());
        assertTrue(sim.path("images").isArray());
        assertEquals(0, sim.path("images").size());

        // 编辑同类型题的核心字段，没有显式 body 时重建 Markdown 正文
        Resp edited = patch("/api/card", mapOf("path", "similar_t1", "question", "2+3=?",
                "answer", "5", "analysis", "相加"));
        assertEquals(200, edited.status(), edited.text());
        Document updated = db.getCollection("cards").find(new Document("_id", "similar_t1")).first();
        assertEquals("2+3=?", updated.getString("question"));
        assertEquals("5", updated.getString("answer"));
        assertEquals("## 原题\n\n2+3=?\n\n## 解题过程\n\n相加\n\n## 答案\n\n5\n\n## 相似点\n\n- 同类型加法",
                updated.getString("body"));
        assertNotNull(updated.get("meta", Document.class).getString("updated_at"));

        // 关联错题只保留确实存在且不是同类型题的 id
        Resp clearRelated = patch("/api/card", mapOf("path", "similar_t1", "relatedWrongIds", List.of("unknown", wrongId)));
        assertEquals(200, clearRelated.status());
        Document afterRelated = db.getCollection("cards").find(new Document("_id", "similar_t1")).first();
        assertEquals(List.of(wrongId), afterRelated.getList("relatedWrongIds", String.class));
        Resp noneRelated = patch("/api/card", mapOf("path", "similar_t1", "relatedWrongIds", "unknown"));
        assertEquals(200, noneRelated.status());
        assertEquals(List.of(), db.getCollection("cards").find(new Document("_id", "similar_t1")).first()
                .getList("relatedWrongIds", String.class));
        // 传 body 时以 body 为准
        Resp customBody = patch("/api/card", mapOf("path", "similar_t1", "question", "9+9=?", "body", "自定义正文"));
        assertEquals(200, customBody.status());
        assertEquals("自定义正文", db.getCollection("cards").find(new Document("_id", "similar_t1")).first().getString("body"));
    }

    @Test
    void papersSaveListResultDelete() {
        requireMongo();
        createStudent("组卷学生", "七上");
        String cardId = createCard("组卷学生", "4+4=?");
        Map<String, Object> paperItem = mapOf("id", cardId, "file", cardId + "#frag", "kind", "wrong",
                "topic", "有理数", "point", "加法", "question", "4+4=?", "answer", "8",
                "student", "组卷学生", "label", "", "similarity", "");
        Map<String, Object> paperBody = mapOf("student", "组卷学生", "scope", "student",
                "date", "2026-12-30", "title", "", "answerMode", "", "items", List.of(paperItem));
        Resp created = post("/api/paper", paperBody);
        assertEquals(200, created.status(), created.text());
        JsonNode paper = json(created).path("data");
        String paperId = paper.path("_id").asText();
        assertTrue(paperId.startsWith("paper_"), paperId);
        assertEquals(paperId, paper.path("path").asText());
        assertEquals("组卷学生 · 重组卷", paper.path("title").asText());
        assertEquals("student", paper.path("scope").asText());
        assertEquals(1, paper.path("version").asInt());
        assertEquals("end", paper.path("answerMode").asText());
        assertEquals("", paper.path("completedAt").asText());
        assertTrue(paper.path("createdAt").asText().endsWith("Z"));
        assertEquals("2026-12-30", paper.path("date").asText());
        assertEquals(cardId, paper.at("/items/0/id").asText());
        assertEquals(cardId, paper.at("/items/0/file").asText());
        assertEquals("wrong", paper.at("/items/0/kind").asText());
        assertEquals(0, paper.path("results").size());
        Document stored = db.getCollection("papers").find(new Document("_id", paperId)).first();
        assertEquals("local", stored.getString("ownerId"));
        assertEquals("组卷学生", stored.getString("student"));
        assertEquals(1, stored.getList("items", Document.class).size());

        Resp empty = post("/api/paper", mapOf("student", "组卷学生", "items", List.of()));
        assertEquals(400, empty.status());
        assertEquals("没有选中的题目", errorOf(empty));
        // 跨学生组卷标题
        Resp allScope = post("/api/paper", mapOf("scope", "all", "items", List.of(mapOf("id", cardId))));
        assertEquals(200, allScope.status(), allScope.text());
        assertEquals("跨学生 · 同类型重组卷", json(allScope).at("/data/title").asText());
        String allPaperId = json(allScope).at("/data/_id").asText();
        assertEquals("wrong", json(allScope).at("/data/items/0/kind").asText());

        Resp listed = get("/api/papers");
        assertEquals(200, listed.status(), listed.text());
        JsonNode papers = json(listed).path("data").path("papers");
        assertEquals(2, papers.size());
        boolean found = false;
        for (JsonNode item : papers) {
            assertNotNull(item.path("_id").asText());
            assertEquals(item.path("_id").asText(), item.path("path").asText());
            if (paperId.equals(item.path("_id").asText())) found = true;
        }
        assertTrue(found);

        // 记录结果：复习次数 +1，错误原因截断到 80 字符
        String longCause = "因".repeat(100);
        Resp recorded = post("/api/paper/result", mapOf("path", paperId,
                "results", List.of(mapOf("id", cardId, "correct", true, "cause", longCause))));
        assertEquals(200, recorded.status(), recorded.text());
        JsonNode resultData = json(recorded).path("data");
        assertEquals(paperId, resultData.path("path").asText());
        assertTrue(resultData.path("completedAt").asText().endsWith("Z"));
        assertEquals(cardId, resultData.at("/updatedFiles/0").asText());
        assertEquals(cardId, resultData.at("/results/0/id").asText());
        assertEquals("", resultData.at("/results/0/label").asText());
        assertTrue(resultData.at("/results/0/correct").asBoolean());
        assertEquals(80, resultData.at("/results/0/cause").asText().length());
        Document cardAfter = db.getCollection("cards").find(new Document("_id", cardId)).first();
        assertEquals(1, cardAfter.getInteger("reviewCount"));
        assertEquals("1", cardAfter.get("meta", Document.class).getString("review_count"));
        assertTrue(cardAfter.get("updatedAt") instanceof Date);
        Document paperAfter = db.getCollection("papers").find(new Document("_id", paperId)).first();
        assertTrue(paperAfter.get("completedAt") instanceof String);
        assertEquals(1, paperAfter.getList("results", Document.class).size());

        Resp noResults = post("/api/paper/result", mapOf("path", paperId, "results", List.of()));
        assertEquals(400, noResults.status());
        assertEquals("没有可记录的结果", errorOf(noResults));
        Resp unknownResult = post("/api/paper/result", mapOf("path", "paper_missing", "results", List.of()));
        assertEquals(404, unknownResult.status());
        assertEquals("找不到这份试卷记录", errorOf(unknownResult));
        Resp resultNoPath = post("/api/paper/result", mapOf("results", List.of()));
        assertEquals(400, resultNoPath.status());
        assertEquals("缺少试卷路径", errorOf(resultNoPath));

        Resp removed = delete("/api/paper?path=" + enc(paperId));
        assertEquals(200, removed.status(), removed.text());
        assertEquals(paperId, json(removed).at("/data/id").asText());
        assertNull(db.getCollection("papers").find(new Document("_id", paperId)).first());
        Resp removeAgain = delete("/api/paper?path=" + enc(paperId));
        assertEquals(404, removeAgain.status());
        assertEquals("找不到这份试卷", errorOf(removeAgain));
        Resp deleteNoPath = delete("/api/paper");
        assertEquals(400, deleteNoPath.status());
        assertEquals("缺少试卷路径", errorOf(deleteNoPath));
        // 清理另一份组卷，避免影响后续测试
        assertEquals(200, delete("/api/paper?path=" + enc(allPaperId)).status());
    }

    @Test
    void reportsDocumentsAndSummaries() {
        requireMongo();
        createStudent("报告学生", "七上");
        String cardId = createCard("报告学生", "5+5=?");
        // 为当前学生多插入一张错题（不同日期），验证汇总统计
        db.getCollection("cards").insertOne(new Document("_id", "report_extra_card")
                .append("relPath", "report_extra_card").append("ownerId", "local").append("type", "wrong")
                .append("student", "报告学生").append("date", "2020-01-01").append("topic", "几何")
                .append("point", "三角形").append("cause", "概念不清").append("difficulty", "难")
                .append("status", "已分析").append("reviewCount", 2).append("tags", List.of("几何"))
                .append("createdAt", new Date()));
        // 同类型题不计入学生报告
        db.getCollection("cards").insertOne(new Document("_id", "report_similar_card")
                .append("relPath", "report_similar_card").append("ownerId", "local").append("type", "similar")
                .append("student", "报告学生").append("date", LocalDate.now().toString()));

        Map<String, Object> result = mapOf("title", "阶段学习报告", "summary", "总结",
                "period", mapOf("start", "2026-01-01", "end", "2026-01-31"),
                "metrics", List.of(), "findings", List.of(), "suggestions", List.of(),
                "next_steps", List.of(), "unclear", List.of());
        Map<String, Object> reportBody = mapOf("student", "报告学生", "result", result,
                "range", "30", "count", 2, "cardIds", List.of(cardId, cardId, " "));
        Resp created = post("/api/reports/saved", reportBody);
        assertEquals(200, created.status(), created.text());
        JsonNode report = json(created).path("data");
        String reportId = report.path("_id").asText();
        assertTrue(reportId.startsWith("report_"), reportId);
        assertEquals("学习报告", report.path("type").asText());
        assertEquals("learning_report", report.path("kind").asText());
        assertEquals("报告学生", report.path("student").asText());
        assertEquals("阶段学习报告", report.path("title").asText());
        assertEquals("30", report.path("range").asText());
        assertEquals(2, report.path("count").asInt());
        assertEquals(1, report.path("cardIds").size());
        assertEquals(cardId, report.at("/cardIds/0").asText());
        assertEquals("2026-01-01", report.at("/period/start").asText());
        assertEquals("2026-01-31", report.at("/period/end").asText());
        assertEquals("阶段学习报告", report.at("/data/title").asText());
        assertEquals("总结", report.at("/data/summary").asText());
        assertEquals("报告学生/学习报告/" + reportId, report.path("path").asText());
        String createdAt = report.path("createdAt").asText();
        assertTrue(createdAt.endsWith("Z"));
        assertTrue(report.path("updatedAt").asText().endsWith("Z"));
        Document stored = db.getCollection("documents").find(new Document("_id", reportId)).first();
        assertEquals("local", stored.getString("ownerId"));

        // 带 id 更新：保留 createdAt，更新标题
        Resp updated = post("/api/reports/saved", mapOf("id", reportId, "student", "报告学生",
                "result", mapOf("title", "更新后的报告", "summary", "新总结")));
        assertEquals(200, updated.status(), updated.text());
        JsonNode updatedReport = json(updated).path("data");
        assertEquals(reportId, updatedReport.path("_id").asText());
        assertEquals("更新后的报告", updatedReport.path("title").asText());
        assertEquals(createdAt, updatedReport.path("createdAt").asText());
        assertEquals("30", updatedReport.path("range").asText());
        assertEquals(0, updatedReport.path("count").asInt());
        assertEquals(0, updatedReport.path("cardIds").size());
        assertEquals("", updatedReport.at("/period/start").asText());

        Resp listed = get("/api/reports/saved");
        assertEquals(200, listed.status(), listed.text());
        JsonNode reports = json(listed).path("data");
        assertEquals(1, reports.size());
        assertEquals(reportId, reports.at("/0/_id").asText());
        assertEquals("更新后的报告", reports.at("/0/title").asText());

        // 文档列表：默认不返回 content；content=1 才返回；可按学生/类型过滤
        db.getCollection("documents").insertOne(new Document("_id", "doc_content")
                .append("ownerId", "local").append("student", "报告学生").append("type", "学情周报")
                .append("title", "周报").append("content", "正文内容")
                .append("createdAt", new Date()).append("updatedAt", new Date()));
        Resp documents = get("/api/documents?student=" + enc("报告学生") + "&type=" + enc("学情周报"));
        assertEquals(200, documents.status(), documents.text());
        JsonNode docs = json(documents).path("data");
        assertEquals(1, docs.size());
        assertEquals("doc_content", docs.at("/0/_id").asText());
        assertFalse(docs.at("/0").has("content"), "默认不返回 content");
        assertEquals("周报", docs.at("/0/title").asText());
        Resp withContent = get("/api/documents?student=" + enc("报告学生") + "&content=1");
        assertEquals(200, withContent.status());
        JsonNode docsWithContent = json(withContent).path("data");
        boolean contentFound = false;
        for (JsonNode doc : docsWithContent) {
            if ("doc_content".equals(doc.path("_id").asText())) contentFound = "正文内容".equals(doc.path("content").asText());
        }
        assertTrue(contentFound);
        assertEquals(2, docsWithContent.size());

        // 周报 / 画像汇总
        Resp weekly = get("/api/reports/weekly?student=" + enc("报告学生"));
        assertEquals(200, weekly.status(), weekly.text());
        JsonNode summary = json(weekly).path("data");
        assertTrue(summary.path("ok").asBoolean());
        assertEquals("报告学生", summary.path("student").asText());
        assertEquals("七上", summary.path("grade").asText());
        LocalDate today = LocalDate.now();
        LocalDate weekStart = today.minusDays(today.getDayOfWeek().getValue() - 1);
        assertEquals(weekStart.toString(), summary.at("/range/start").asText());
        assertEquals(weekStart.plusDays(7).toString(), summary.at("/range/end").asText());
        assertEquals(2, summary.at("/totals/cards").asInt());
        assertEquals(1, summary.at("/totals/weeklyCards").asInt());
        assertEquals(1, summary.at("/totals/analyzed").asInt());
        assertEquals(1, summary.at("/totals/pending").asInt());
        assertEquals(1, summary.at("/totals/reviewed").asInt());
        assertEquals(2, summary.at("/totals/reviewTotal").asInt());
        assertEquals("有理数", summary.at("/topics/0/name").asText());
        assertEquals(1, summary.at("/topics/0/count").asInt());
        assertEquals(2, summary.path("topics").size());
        assertEquals(1, summary.at("/weekly/topics/0/count").asInt());
        assertEquals("有理数", summary.at("/weekly/topics/0/name").asText());
        assertEquals(2, summary.path("recent").size());
        assertEquals("report_extra_card", summary.at("/recent/1/relPath").asText());
        assertTrue(summary.path("months").size() >= 1);
        assertTrue(summary.path("weeks").size() >= 2);
        Resp profile = get("/api/reports/profile?student=" + enc("报告学生"));
        assertEquals(200, profile.status(), profile.text());
        assertTrue(json(profile).at("/data/ok").asBoolean());
        assertEquals(2, json(profile).at("/data/totals/cards").asInt());
        Resp noStudent = get("/api/reports/weekly");
        assertEquals(400, noStudent.status());
        assertEquals("缺少学生", errorOf(noStudent));

        // 校验与删除
        Resp reportNoStudent = post("/api/reports/saved", mapOf("result", mapOf("title", "x")));
        assertEquals(400, reportNoStudent.status());
        assertEquals("缺少报告所属学生", errorOf(reportNoStudent));
        Resp reportGhost = post("/api/reports/saved", mapOf("student", "不存在的学生", "result", mapOf("title", "x")));
        assertEquals(400, reportGhost.status());
        assertEquals("学生「不存在的学生」不存在", errorOf(reportGhost));
        Resp reportNoContent = post("/api/reports/saved", mapOf("student", "报告学生"));
        assertEquals(400, reportNoContent.status());
        assertEquals("缺少报告内容", errorOf(reportNoContent));
        Resp reportUnknown = post("/api/reports/saved", mapOf("id", "report_missing", "student", "报告学生",
                "result", mapOf("title", "x")));
        assertEquals(404, reportUnknown.status());
        assertEquals("找不到要更新的报告", errorOf(reportUnknown));
        Resp deleted = delete("/api/reports/saved?id=" + enc(reportId));
        assertEquals(200, deleted.status(), deleted.text());
        assertEquals(reportId, json(deleted).at("/data/id").asText());
        Resp deleteAgain = delete("/api/reports/saved?id=" + enc(reportId));
        assertEquals(404, deleteAgain.status());
        assertEquals("找不到这份报告", errorOf(deleteAgain));
        Resp deleteNoId = delete("/api/reports/saved");
        assertTrue(deleteNoId.status() == 400);
        assertEquals("缺少报告编号", errorOf(deleteNoId));
    }

    @Test
    void assetsAndSyncPdfExport() {
        requireMongo();
        Resp asset = get("/api/asset?path=sample.png");
        assertEquals(200, asset.status());
        assertTrue(asset.contentType().contains("image/png"), asset.contentType());
        assertEquals("no-store", asset.cacheControl());
        assertEquals(SAMPLE_PNG.length, asset.bytes().length);
        assertEquals((byte) 0x89, asset.bytes()[0]);
        Resp missingAsset = get("/api/asset?path=missing.png");
        assertEquals(404, missingAsset.status());
        assertEquals("not found", missingAsset.text());
        assertEquals(404, get("/api/asset?path=../config.json").status());
        assertEquals(404, get("/api/asset?path=" + enc("..\\config.json")).status());
        assertEquals(404, get("/api/asset?path=notes.txt").status());

        Assumptions.assumeTrue(pdfService.available(), "本机没有 Edge/Chrome，跳过同步 PDF 导出测试");
        Resp pdf = post("/api/export/pdf", mapOf("html",
                "<!doctype html><html><body><h1>同步导出测试</h1></body></html>", "filename", "测试卷.pdf"));
        assertEquals(200, pdf.status(), pdf.text());
        assertTrue(pdf.contentType().contains("application/pdf"), pdf.contentType());
        assertTrue(new String(pdf.bytes(), 0, 5, StandardCharsets.US_ASCII).startsWith("%PDF-"));
        assertTrue(pdf.disposition().contains("attachment; filename=\""), pdf.disposition());
        assertTrue(pdf.disposition().contains("filename*=UTF-8''%E6%B5%8B%E8%AF%95%E5%8D%B7.pdf"), pdf.disposition());
        assertEquals("no-store", pdf.cacheControl());
        Resp noHtml = post("/api/export/pdf", mapOf("filename", "x.pdf"));
        assertEquals(400, noHtml.status());
        assertEquals("缺少试卷内容", errorOf(noHtml));
    }
}
