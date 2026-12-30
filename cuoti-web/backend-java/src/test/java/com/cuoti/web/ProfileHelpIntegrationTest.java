package com.cuoti.web;

import com.cuoti.web.service.ProfileAnalysisService;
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
import java.time.ZoneId;
import java.util.ArrayList;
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
 * J3 收尾：学生画像历史（新增/列表/更新/删除、默认标题与启动回填）与 GET /api/help。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class ProfileHelpIntegrationTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final HttpClient HTTP = HttpClient.newHttpClient();
    private static final String MONGO_URI = firstNonBlank(
            System.getenv("CUOTI_TEST_MONGODB_URI"), System.getenv("MONGODB_URI"), "mongodb://127.0.0.1:27017");
    private static final String DB_NAME = "cuoti_java_profile_test_" + System.currentTimeMillis() + "_"
            + Long.toString(System.nanoTime() & 0xffffff, 16);
    private static final String SECRET = "java-profile-help-secret";
    private static final Path HOME;
    private static final Path ROOT;

    static {
        try {
            HOME = Files.createTempDirectory("cuoti-java-profile-");
            ROOT = Files.createDirectories(HOME.resolve("library"));
            Files.writeString(HOME.resolve("config.json"), "{\"root\":\"" + ROOT.toString().replace("\\", "\\\\") + "\"}");
            Path standards = Files.createDirectories(ROOT.resolve("_系统").resolve("标准"));
            Files.writeString(standards.resolve("难度标定.md"), "难度标定内容");
            Files.writeString(standards.resolve("错因分类.md"), "错因分类内容");
            Files.writeString(standards.resolve("使用手册.md"), "老师手册内容");
        } catch (IOException error) {
            throw new IllegalStateException(error);
        }
    }

    @LocalServerPort
    private int port;

    @Autowired
    private ProfileAnalysisService profiles;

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
        Assumptions.assumeTrue(mongoAvailable, "MongoDB 不可达，跳过画像/帮助集成测试");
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
            HttpResponse<String> response = HTTP.send(builder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            return new Resp(response.statusCode(), response.body());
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

    private static String enc(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
    }

    private void createStudent(String name, String grade) {
        Resp response = post("/api/students", mapOf("name", name, "grade", grade));
        assertEquals(200, response.status(), response.body());
    }

    @Test
    void helpReturnsBuiltinAndRootExtraDocs() {
        requireMongo();
        Resp response = get("/api/help");
        assertEquals(200, response.status(), response.body());
        JsonNode data = json(response).path("data");
        assertTrue(data.path("configured").asBoolean());
        assertEquals(ROOT.toString(), data.path("root").asText());
        JsonNode docs = data.path("docs");
        assertEquals(4, docs.size());
        assertEquals("quick", docs.at("/0/id").asText());
        assertEquals("完整使用说明", docs.at("/0/title").asText());
        assertTrue(docs.at("/0/content").asText().length() > 1000);
        assertEquals("difficulty", docs.at("/1/id").asText());
        assertEquals("难度标定", docs.at("/1/title").asText());
        assertEquals("难度标定内容", docs.at("/1/content").asText());
        assertEquals("causes", docs.at("/2/id").asText());
        assertEquals("错因分类", docs.at("/2/title").asText());
        assertEquals("错因分类内容", docs.at("/2/content").asText());
        assertEquals("manual", docs.at("/3/id").asText());
        assertEquals("老师手册", docs.at("/3/title").asText());
        assertEquals("老师手册内容", docs.at("/3/content").asText());
    }

    @Test
    void profileAnalysesCrudAndTitleRules() {
        requireMongo();
        createStudent("画像学生", "七上");
        String today = LocalDate.now(ZoneId.of("Asia/Shanghai")).toString();
        Resp created = post("/api/students/profile-analyses", mapOf("student", "画像学生",
                "result", mapOf("summary", "计算较稳", "confidence", "high"),
                "snapshot", mapOf("count", 3, "unanalyzed", 1, "reviewTotal", 5), "model", "stub-model", "title", ""));
        assertEquals(200, created.status(), created.body());
        JsonNode first = json(created).path("data");
        String firstId = first.path("_id").asText();
        assertTrue(firstId.startsWith("profile_"), firstId);
        assertEquals("学生画像分析", first.path("type").asText());
        assertEquals("student_profile_analysis", first.path("kind").asText());
        assertEquals("画像学生", first.path("student").asText());
        assertEquals("", first.path("grade").asText());
        assertEquals(today + " · 置信度高 · 画像学生", first.path("title").asText());
        assertFalse(first.path("titleCustomized").asBoolean());
        assertEquals("计算较稳", first.path("summary").asText());
        assertEquals("high", first.path("confidence").asText());
        assertEquals("stub-model", first.path("model").asText());
        assertEquals(3, first.at("/snapshot/count").asInt());
        assertEquals(1, first.at("/snapshot/unanalyzed").asInt());
        assertEquals(5, first.at("/snapshot/reviewTotal").asInt());
        assertEquals("计算较稳", first.at("/result/summary").asText());
        assertEquals("画像学生/画像分析/" + firstId, first.path("path").asText());
        assertTrue(first.path("createdAt").asText().endsWith("Z"));
        assertTrue(first.path("updatedAt").asText().endsWith("Z"));
        String createdAt = first.path("createdAt").asText();

        Resp second = post("/api/students/profile-analyses", mapOf("student", "画像学生", "grade", "七上",
                "title", "自定义画像", "result", mapOf("summary", "自定义摘要", "confidence", "low"),
                "snapshot", Map.of()));
        assertEquals(200, second.status(), second.body());
        JsonNode secondData = json(second).path("data");
        String secondId = secondData.path("_id").asText();
        assertTrue(secondData.path("titleCustomized").asBoolean());
        assertEquals("自定义画像", secondData.path("title").asText());
        assertEquals("七上", secondData.path("grade").asText());
        assertEquals("low", secondData.path("confidence").asText());
        assertEquals(0, secondData.at("/snapshot/count").asInt());

        Resp listed = get("/api/students/profile-analyses?student=" + enc("画像学生"));
        assertEquals(200, listed.status(), listed.body());
        JsonNode list = json(listed).path("data");
        assertEquals(2, list.size());
        List<String> ids = new ArrayList<>();
        for (JsonNode item : list) ids.add(item.path("_id").asText());
        assertTrue(ids.contains(firstId) && ids.contains(secondId));
        for (JsonNode item : list) {
            assertEquals("学生画像分析", item.path("type").asText());
        }

        // 未自定义名称时：改内容会按新置信度重算默认标题，保留 createdAt/日期
        Resp updatedFirst = patch("/api/students/profile-analyses", mapOf("id", firstId,
                "result", mapOf("summary", "更新摘要", "confidence", "medium")));
        assertEquals(200, updatedFirst.status(), updatedFirst.body());
        JsonNode firstAfter = json(updatedFirst).path("data");
        assertEquals(today + " · 置信度中 · 画像学生", firstAfter.path("title").asText());
        assertFalse(firstAfter.path("titleCustomized").asBoolean());
        assertEquals("更新摘要", firstAfter.path("summary").asText());
        assertEquals("medium", firstAfter.path("confidence").asText());
        assertEquals("更新摘要", firstAfter.at("/result/summary").asText());
        assertEquals("medium", firstAfter.at("/result/confidence").asText());
        assertFalse(firstAfter.path("updatedAt").asText().isEmpty());

        // 自定义名称：只改标题；只改内容时保留自定义名称
        Resp renamed = patch("/api/students/profile-analyses", mapOf("id", secondId, "title", "新名称"));
        assertEquals(200, renamed.status(), renamed.body());
        assertEquals("新名称", json(renamed).at("/data/title").asText());
        assertTrue(json(renamed).at("/data/titleCustomized").asBoolean());
        assertEquals("自定义摘要", json(renamed).at("/data/summary").asText());
        Resp contentOnly = patch("/api/students/profile-analyses", mapOf("id", secondId,
                "result", mapOf("summary", "只改内容", "confidence", "high")));
        assertEquals(200, contentOnly.status(), contentOnly.body());
        assertEquals("新名称", json(contentOnly).at("/data/title").asText());
        assertTrue(json(contentOnly).at("/data/titleCustomized").asBoolean());
        assertEquals("只改内容", json(contentOnly).at("/data/summary").asText());
        assertEquals("high", json(contentOnly).at("/data/confidence").asText());
        assertEquals("只改内容", json(contentOnly).at("/data/result/summary").asText());

        // 直接改默认记录的标题 → 变为自定义
        Resp customFirst = patch("/api/students/profile-analyses", mapOf("id", firstId, "title", "直接改名"));
        assertEquals(200, customFirst.status());
        assertEquals("直接改名", json(customFirst).at("/data/title").asText());
        assertTrue(json(customFirst).at("/data/titleCustomized").asBoolean());
        assertEquals("更新摘要", json(customFirst).at("/data/summary").asText());

        // 校验
        Resp noId = patch("/api/students/profile-analyses", Map.of());
        assertEquals(400, noId.status());
        assertEquals("缺少画像分析编号", errorOf(noId));
        Resp nothing = patch("/api/students/profile-analyses", mapOf("id", firstId));
        assertEquals(400, nothing.status());
        assertEquals("缺少要修改的内容", errorOf(nothing));
        Resp badResult = patch("/api/students/profile-analyses", mapOf("id", firstId, "title", "x", "result", List.of()));
        assertEquals(400, badResult.status());
        assertEquals("缺少画像分析内容", errorOf(badResult));
        Resp emptyTitle = patch("/api/students/profile-analyses", mapOf("id", firstId, "title", "  "));
        assertEquals(400, emptyTitle.status());
        assertEquals("分析名称不能为空", errorOf(emptyTitle));
        Resp updateMissing = patch("/api/students/profile-analyses", mapOf("id", "profile_missing", "title", "x"));
        assertEquals(404, updateMissing.status());
        assertEquals("找不到这份画像分析", errorOf(updateMissing));

        Resp noStudent = post("/api/students/profile-analyses", mapOf("result", Map.of()));
        assertEquals(400, noStudent.status());
        assertEquals("缺少画像所属学生", errorOf(noStudent));
        Resp ghostStudent = post("/api/students/profile-analyses", mapOf("student", "不存在的学生", "result", Map.of()));
        assertEquals(400, ghostStudent.status());
        assertEquals("学生「不存在的学生」不存在", errorOf(ghostStudent));
        Resp noResult = post("/api/students/profile-analyses", mapOf("student", "画像学生"));
        assertEquals(400, noResult.status());
        assertEquals("缺少画像分析内容", errorOf(noResult));
        Resp arrayResult = post("/api/students/profile-analyses", mapOf("student", "画像学生", "result", List.of()));
        assertEquals(400, arrayResult.status());
        assertEquals("缺少画像分析内容", errorOf(arrayResult));

        Resp listNoStudent = get("/api/students/profile-analyses");
        assertEquals(400, listNoStudent.status());
        assertEquals("缺少学生姓名", errorOf(listNoStudent));
        Resp emptyList = get("/api/students/profile-analyses?student=" + enc("无画像学生"));
        assertEquals(200, emptyList.status());
        assertEquals(0, json(emptyList).path("data").size());

        // 删除
        Resp deleted = delete("/api/students/profile-analyses?id=" + enc(secondId));
        assertEquals(200, deleted.status(), deleted.body());
        assertEquals(secondId, json(deleted).at("/data/id").asText());
        Resp deleteAgain = delete("/api/students/profile-analyses?id=" + enc(secondId));
        assertEquals(404, deleteAgain.status());
        assertEquals("找不到这份画像分析", errorOf(deleteAgain));
        Resp deleteNoId = delete("/api/students/profile-analyses");
        assertEquals(400, deleteNoId.status());
        assertEquals("缺少画像分析编号", errorOf(deleteNoId));

        Document stored = db.getCollection("documents").find(new Document("_id", firstId)).first();
        assertNotNull(stored);
        assertEquals("local", stored.getString("ownerId"));
        assertEquals("直接改名", stored.getString("title"));
        assertEquals(true, stored.get("titleCustomized"));
        assertEquals(createdAt, stored.getString("createdAt"));
    }

    @Test
    void backfillRewritesOnlyRecognizableDefaultTitles() {
        requireMongo();
        var documents = db.getCollection("documents");
        documents.insertOne(new Document("_id", "bf1").append("ownerId", "local").append("type", "学生画像分析")
                .append("student", "回填学生").append("summary", "原始摘要").append("confidence", "high")
                .append("title", "原始摘要").append("createdAt", "2026-01-15T00:00:00.000Z"));
        documents.insertOne(new Document("_id", "bf2").append("ownerId", "local").append("type", "学生画像分析")
                .append("student", "回填学生").append("summary", "x").append("confidence", "low")
                .append("title", "我的自定义").append("titleCustomized", true).append("createdAt", "2026-01-16T00:00:00.000Z"));
        documents.insertOne(new Document("_id", "bf3").append("ownerId", "local").append("type", "学生画像分析")
                .append("student", "回填学生").append("summary", "摘要").append("confidence", "high")
                .append("title", "一个不能识别的旧标题").append("createdAt", "2026-01-17T00:00:00.000Z"));
        documents.insertOne(new Document("_id", "bf4").append("ownerId", "local").append("type", "学生画像分析")
                .append("student", "回填学生").append("summary", "摘要").append("confidence", "low")
                .append("title", "2026-01-18 · 低 · 回填学生").append("createdAt", "2026-01-18T00:00:00.000Z"));
        documents.insertOne(new Document("_id", "bf5").append("ownerId", "local").append("type", "学生画像分析")
                .append("student", "回填学生").append("summary", "").append("confidence", "")
                .append("title", "").append("createdAt", "2026-01-19T00:00:00.000Z"));

        int updated = profiles.backfillProfileAnalysisTitles();
        assertEquals(3, updated);
        Document bf1 = documents.find(new Document("_id", "bf1")).first();
        assertEquals("2026-01-15 · 置信度高 · 回填学生", bf1.getString("title"));
        assertEquals(false, bf1.get("titleCustomized"));
        assertEquals("我的自定义", documents.find(new Document("_id", "bf2")).first().getString("title"));
        assertEquals(true, documents.find(new Document("_id", "bf2")).first().get("titleCustomized"));
        assertEquals("一个不能识别的旧标题", documents.find(new Document("_id", "bf3")).first().getString("title"));
        assertEquals("2026-01-18 · 置信度低 · 回填学生", documents.find(new Document("_id", "bf4")).first().getString("title"));
        assertEquals("2026-01-19 · 置信度中 · 回填学生", documents.find(new Document("_id", "bf5")).first().getString("title"));
        assertEquals(false, documents.find(new Document("_id", "bf5")).first().get("titleCustomized"));
        // 幂等：再运行不再更新
        assertEquals(0, profiles.backfillProfileAnalysisTitles());
    }
}
