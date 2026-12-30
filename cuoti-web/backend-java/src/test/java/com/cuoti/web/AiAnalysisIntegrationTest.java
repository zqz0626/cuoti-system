package com.cuoti.web;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mongodb.client.MongoClient;
import com.mongodb.client.MongoClients;
import com.mongodb.client.MongoDatabase;
import com.sun.net.httpserver.HttpServer;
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
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * J4 第一批：AI 分析与同类型题接口集成测试（真实临时 MongoDB；模型上游用本地 stub HttpServer 模拟）。
 * 覆盖：场景列表、/api/analysis 提示词组装/标准/覆盖/错误包装、/api/analyze 录入草稿（AI 与本地规则回退）、
 * /api/similar/find|save|analyze（规范化、去重合并、关联错题、Markdown 图片提取、与源题关联）。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class AiAnalysisIntegrationTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final HttpClient HTTP = HttpClient.newHttpClient();
    private static final String MONGO_URI = firstNonBlank(
            System.getenv("CUOTI_TEST_MONGODB_URI"), System.getenv("MONGODB_URI"), "mongodb://127.0.0.1:27017");
    private static final String DB_NAME = "cuoti_java_ai_analysis_test_" + System.currentTimeMillis() + "_"
            + Long.toString(System.nanoTime() & 0xffffff, 16);
    private static final String SECRET = "java-ai-analysis-secret";
    private static final String API_KEY = "sk-analysis-secret-123";
    private static final Path HOME;
    private static final Path ROOT;

    static {
        try {
            HOME = Files.createTempDirectory("cuoti-java-ai-");
            ROOT = Files.createDirectories(HOME.resolve("library"));
            Files.writeString(HOME.resolve("config.json"), "{\"root\":\"" + ROOT.toString().replace("\\", "\\\\") + "\"}");
        } catch (IOException error) {
            throw new IllegalStateException(error);
        }
    }

    @LocalServerPort
    private int port;

    private MongoClient rawClient;
    private MongoDatabase db;
    private boolean mongoAvailable = true;
    private HttpServer stub;
    private final AtomicReference<Reply> reply = new AtomicReference<>();
    private final AtomicReference<String> lastRequest = new AtomicReference<>();
    private final AtomicReference<String> lastAuthorization = new AtomicReference<>();

    private record Reply(int status, String body) {
    }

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
    void setUp() throws Exception {
        try {
            rawClient = MongoClients.create(MONGO_URI);
            rawClient.getDatabase(DB_NAME).runCommand(new Document("ping", 1));
            db = rawClient.getDatabase(DB_NAME);
            db.drop();
        } catch (Exception error) {
            mongoAvailable = false;
            return;
        }
        stub = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        stub.createContext("/v1/chat/completions", exchange -> {
            byte[] request = exchange.getRequestBody().readAllBytes();
            lastRequest.set(new String(request, StandardCharsets.UTF_8));
            lastAuthorization.set(exchange.getRequestHeaders().getFirst("Authorization"));
            Reply current = reply.get();
            byte[] out = (current == null ? "{}" : current.body()).getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json; charset=utf-8");
            exchange.sendResponseHeaders(current == null ? 500 : current.status(), out.length);
            try (OutputStream stream = exchange.getResponseBody()) {
                stream.write(out);
            }
        });
        stub.start();
        int stubPort = stub.getAddress().getPort();
        Resp configured = post("/api/settings/ai", mapOf("name", "AI 测试配置",
                "baseUrl", "http://127.0.0.1:" + stubPort + "/v1", "model", "stub-model", "apiKey", API_KEY));
        assertEquals(200, configured.status(), configured.body());
    }

    @AfterAll
    void tearDown() {
        if (stub != null) stub.stop(0);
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
        Assumptions.assumeTrue(mongoAvailable, "MongoDB 不可达，跳过 AI 分析集成测试");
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

    private void stubContent(String content) {
        try {
            Map<String, Object> body = mapOf("choices", List.of(mapOf("message", mapOf("content", content))));
            reply.set(new Reply(200, MAPPER.writeValueAsString(body)));
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }

    private void stubContentJson(Object contentObject) {
        try {
            stubContent(MAPPER.writeValueAsString(contentObject));
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }

    private void stubRaw(int status, String raw) {
        reply.set(new Reply(status, raw));
    }

    private void createStudent(String name, String grade) {
        Resp response = post("/api/students", mapOf("name", name, "grade", grade, "group", "AI 测试组"));
        assertEquals(200, response.status(), response.body());
    }

    private String createCard(String student, String question) {
        Resp response = post("/api/cards", mapOf("student", student, "question", question,
                "correctAnswer", "8", "myAnswer", "9", "analysis", "直接相加", "topic", "有理数",
                "point", "有理数加法", "cause", "粗心", "difficulty", "易", "tags", List.of("计算")));
        assertEquals(200, response.status(), response.body());
        return json(response).at("/data/path").asText();
    }

    @Test
    void scenariosListMatchesNodeShape() {
        requireMongo();
        Resp response = get("/api/analysis/scenarios");
        assertEquals(200, response.status(), response.body());
        JsonNode scenarios = json(response).at("/data/scenarios");
        assertEquals(6, scenarios.size());
        assertEquals("intake", scenarios.at("/0/id").asText());
        assertEquals("录入分析", scenarios.at("/0/label").asText());
        assertTrue(scenarios.at("/0/requiresImages").isArray());
        assertEquals(0, scenarios.at("/0/requiresImages").size());
        assertEquals("题目/试卷原图", scenarios.at("/0/imageRoles/question").asText());
        assertEquals("similar_question", scenarios.at("/4/id").asText());
        assertEquals("similar_analysis", scenarios.at("/5/id").asText());
        assertFalse(response.body().contains(API_KEY));
    }

    @Test
    void analysisCallsConfiguredModelWithPromptStandardAndParsesJson() throws Exception {
        requireMongo();
        stubContent("```json\n{\"answer\":\"2\",\"steps\":[{\"title\":\"计算\",\"detail\":\"1+1=2\"}],\"confidence\":\"high\"}\n```");
        Resp response = post("/api/analysis", mapOf("scenario", "single_question", "student", "小明", "grade", "七上",
                "question", "1+1=?", "answer", "1", "standardId", "std_question"));
        assertEquals(200, response.status(), response.body());
        JsonNode body = json(response);
        assertTrue(body.path("ok").asBoolean());
        assertEquals("single_question", body.path("scenario").asText());
        assertEquals("ai", body.path("mode").asText());
        assertEquals("stub-model", body.path("model").asText());
        assertEquals("2", body.at("/data/answer").asText());
        assertEquals("1+1=2", body.at("/data/steps/0/detail").asText());
        assertFalse(response.body().contains(API_KEY));
        assertEquals("Bearer " + API_KEY, lastAuthorization.get());

        JsonNode sent = MAPPER.readTree(lastRequest.get());
        assertEquals("stub-model", sent.path("model").asText());
        assertEquals(0.2, sent.path("temperature").asDouble(), 0.0001);
        assertEquals("system", sent.at("/messages/0/role").asText());
        String system = sent.at("/messages/0/content").asText();
        assertTrue(system.contains("严谨的初中数学教学分析助手"), system);
        assertEquals("user", sent.at("/messages/1/role").asText());
        JsonNode content = sent.at("/messages/1/content");
        assertEquals("text", content.at("/0/type").asText());
        String userText = content.at("/0/text").asText();
        assertTrue(userText.contains("你是初中数学错题分析教师助手"), userText.substring(0, Math.min(80, userText.length())));
        assertTrue(userText.contains("场景：错题分析"), userText);
        assertTrue(userText.contains("原题文字：1+1=?"), userText);
        assertTrue(userText.contains("学生答案：1"), userText);
        assertTrue(userText.contains("学生年级：七上"), userText);
        assertEquals(1, content.size());
    }

    @Test
    void analysisValidationAndErrorWrapping() throws Exception {
        requireMongo();
        Resp noScenario = post("/api/analysis", Map.of());
        assertEquals(400, noScenario.status());
        assertEquals("缺少分析场景 scenario", errorOf(noScenario));
        Resp unknown = post("/api/analysis", mapOf("scenario", "unknown"));
        assertEquals(400, unknown.status());
        assertTrue(errorOf(unknown).contains("未知分析场景"), errorOf(unknown));

        List<String> images9 = new ArrayList<>();
        for (int index = 0; index < 9; index++) images9.add("data:image/png;base64,AAAA");
        Resp tooMany = post("/api/analysis", mapOf("scenario", "single_question", "images", images9));
        assertEquals(400, tooMany.status());
        assertEquals("一次最多 8 张图片", errorOf(tooMany));

        Resp missingConfig = post("/api/analysis", mapOf("scenario", "single_question", "configId", "missing-config",
                "question", "1+1=?"));
        assertEquals(500, missingConfig.status());
        assertEquals("还没有配置分析模型，请先在设置里填写 API 地址、模型和 Key", errorOf(missingConfig));

        stubRaw(401, "{\"error\":{\"message\":\"Incorrect API key provided\",\"code\":\"invalid_api_key\"}}");
        Resp auth = post("/api/analysis", mapOf("scenario", "single_question", "question", "1+1=?"));
        assertEquals(500, auth.status());
        assertTrue(errorOf(auth).contains("API Key 无效"), errorOf(auth));
        assertTrue(errorOf(auth).contains("HTTP 401"), errorOf(auth));
        assertTrue(errorOf(auth).contains("invalid_api_key"), errorOf(auth));
        assertFalse(auth.body().contains(API_KEY));

        stubContent("这不是 JSON");
        Resp invalidJson = post("/api/analysis", mapOf("scenario", "single_question", "question", "1+1=?"));
        assertEquals(500, invalidJson.status());
        assertTrue(errorOf(invalidJson).contains("无法解析成所需的结构"), errorOf(invalidJson));

        stubContent("");
        Resp empty = post("/api/analysis", mapOf("scenario", "single_question", "question", "1+1=?"));
        assertEquals(500, empty.status());
        assertTrue(errorOf(empty).contains("模型没有返回任何内容"), errorOf(empty));

        stubRaw(200, "{\"error\":{\"message\":\"quota exceeded\",\"type\":\"insufficient_quota\"}}");
        Resp quota = post("/api/analysis", mapOf("scenario", "single_question", "question", "1+1=?"));
        assertEquals(500, quota.status());
        assertTrue(errorOf(quota).contains("额度已用完"), errorOf(quota));
        assertTrue(errorOf(quota).contains("HTTP 200"), errorOf(quota));

        stubContent("{\"answer\":\"ok\"}");
        Resp override = post("/api/analysis", mapOf("scenario", "single_question", "question", "1+1=?",
                "promptOverride", "自定义提示 {{question}} | {{standard}}", "standardId", "std_question"));
        assertEquals(200, override.status(), override.body());
        String text = MAPPER.readTree(lastRequest.get()).at("/messages/1/content/0/text").asText();
        assertTrue(text.contains("自定义提示 1+1=? | 你是初中数学错题分析教师助手"), text);

        Resp overrideNoSlot = post("/api/analysis", mapOf("scenario", "single_question", "question", "2+2=?",
                "promptOverride", "只有题 {{question}}", "standardId", "std_question"));
        assertEquals(200, overrideNoSlot.status(), overrideNoSlot.body());
        text = MAPPER.readTree(lastRequest.get()).at("/messages/1/content/0/text").asText();
        assertTrue(text.startsWith("你是初中数学错题分析教师助手"), text);
        assertTrue(text.contains("\n\n只有题 2+2=?"), text);
    }

    @Test
    void analyzeDraftUsesAiAndFallsBackToLocalRules() throws Exception {
        requireMongo();
        String image = "data:image/png;base64,AAAA";
        stubContentJson(mapOf("question", "完整原题 1+1=?", "topic_id", "A01", "topic", "有理数", "point", "有理数加法",
                "cause", "计算失误", "difficulty", "易", "answer", "2", "analysis", "直接相加",
                "steps", List.of(mapOf("title", "读题", "detail", "看清题目"), mapOf("title", "计算", "detail", "1+1=2")),
                "confidence", "high"));
        Resp response = post("/api/analyze", mapOf("question", "1+1=?", "grade", "七上", "answer", "1", "image", image));
        assertEquals(200, response.status(), response.body());
        JsonNode body = json(response);
        assertTrue(body.path("ok").asBoolean());
        JsonNode data = body.path("data");
        assertEquals("ai", data.path("mode").asText());
        assertEquals("完整原题 1+1=?", data.path("question").asText());
        assertEquals("A01", data.path("topic_id").asText());
        assertEquals("有理数", data.path("topic").asText());
        assertEquals("有理数加法", data.path("point").asText());
        assertEquals("计算失误", data.path("cause").asText());
        assertEquals("易", data.path("difficulty").asText());
        assertEquals("2", data.path("answer").asText());
        assertEquals("直接相加", data.path("analysis").asText());
        assertEquals(2, data.path("steps").size());
        assertEquals("读题", data.at("/steps/0/title").asText());
        assertEquals("看清题目", data.at("/steps/0/detail").asText());
        assertEquals("high", data.path("confidence").asText());

        JsonNode sent = MAPPER.readTree(lastRequest.get());
        assertTrue(sent.at("/messages/0/content").asText().contains("严谨的初中数学教学分析助手"));
        JsonNode content = sent.at("/messages/1/content");
        String text = content.at("/0/text").asText();
        assertTrue(text.contains("场景：录入分析"), text);
        assertTrue(text.contains("原题文字：1+1=?"), text);
        assertEquals("【图片：题目图片】", content.at("/1/text").asText());
        assertEquals("image_url", content.at("/2/type").asText());
        assertEquals(image, content.at("/2/image_url/url").asText());

        // AI 失败但题面有文字 → 返回本地规则草稿 + aiError
        stubRaw(401, "{\"error\":{\"message\":\"Incorrect API key provided\",\"code\":\"invalid_api_key\"}}");
        Resp local = post("/api/analyze", mapOf("question", "计算 1+1=?", "grade", "七上"));
        assertEquals(200, local.status(), local.body());
        JsonNode localData = json(local).path("data");
        assertEquals("local", localData.path("mode").asText());
        assertTrue(localData.path("aiError").asText().contains("API Key"), localData.path("aiError").asText());
        assertEquals("计算失误", localData.path("cause").asText());
        assertEquals("易", localData.path("difficulty").asText());
        assertEquals("A01", localData.path("topic_id").asText());
        assertEquals("有理数", localData.path("topic").asText());
        assertEquals("有理数", localData.path("title").asText());
        assertEquals(2, localData.path("steps").size());

        // 只有图片、AI 失败 → 明确报错
        Resp imageOnly = post("/api/analyze", mapOf("image", image));
        assertEquals(500, imageOnly.status());
        assertTrue(errorOf(imageOnly).startsWith("图片分析失败："), errorOf(imageOnly));
        assertTrue(errorOf(imageOnly).contains("API Key"), errorOf(imageOnly));

        Resp missing = post("/api/analyze", Map.of());
        assertEquals(400, missing.status());
        assertEquals("缺少原题或图片", errorOf(missing));
    }

    @Test
    void similarSaveNormalizesDeduplicatesAndMergesRelated() {
        requireMongo();
        createStudent("同类型生", "七上");
        String card1 = createCard("同类型生", "4+4=?");
        String card2 = createCard("同类型生", "5+5=?");
        Map<String, Object> item = mapOf("question", "看图 ![三角形](data:image/png;base64,AAAA) 2+2=?", "answer", "4",
                "analysis", "直接相加", "similarity", "同为加法", "difficulty", "易", "topic", "有理数",
                "point", "加法", "cause", "计算失误", "tags", List.of("加法", "超过七个字的标签"));
        Resp saved = post("/api/similar/save", mapOf("sourcePath", card1, "student", "同类型生", "items", List.of(item)));
        assertEquals(200, saved.status(), saved.body());
        JsonNode data = json(saved).path("data");
        assertEquals(1, data.path("created").asInt());
        assertEquals(0, data.path("merged").asInt());
        JsonNode first = data.at("/items/0");
        String similarId = first.path("id").asText();
        assertTrue(similarId.startsWith("similar_"), similarId);
        assertEquals("similar", first.path("type").asText());
        assertEquals("同类型生", first.path("student").asText());
        assertEquals("七上", first.path("grade").asText());
        assertEquals("看图 （图片：三角形） 2+2=?", first.path("question").asText());
        assertEquals("4", first.path("answer").asText());
        assertEquals("直接相加", first.path("analysis").asText());
        assertEquals(2, first.path("tags").size());
        assertEquals("加法", first.at("/tags/0").asText());
        assertEquals("超过七个字的标", first.at("/tags/1").asText());
        assertEquals(1, first.path("relatedWrongIds").size());
        assertEquals(card1, first.at("/relatedWrongIds/0").asText());
        assertEquals(card1, first.at("/relatedWrongs/0/id").asText());
        assertEquals("wrong", first.at("/relatedWrongs/0/type").asText());
        assertEquals("已分析", first.path("status").asText());
        Document stored = db.getCollection("cards").find(new Document("_id", similarId)).first();
        assertNotNull(stored);
        assertEquals("local", stored.getString("ownerId"));
        assertEquals("similar", stored.getString("type"));
        assertNotNull(stored.getString("dedupeKey"));
        assertTrue(stored.getString("body").contains("## 原题\n\n看图 （图片：三角形） 2+2=?"), stored.getString("body"));
        Document storedImage = stored.getList("images", Document.class).get(0);
        assertEquals("data:image/png;base64,AAAA", storedImage.getString("path"));
        assertEquals("三角形", storedImage.getString("name"));
        assertEquals("question", storedImage.getString("role"));
        Document meta = stored.get("meta", Document.class);
        assertEquals("similar", meta.getString("type"));
        assertEquals("同类型生", meta.getString("student"));
        assertEquals("七上", meta.getString("grade"));
        assertEquals("AI 生成同类型题", meta.getString("source"));
        assertEquals(List.of(card1), stored.getList("relatedWrongIds", String.class));

        // 再保存同一道题（换一个源错题）→ 只合并关联错题，不新建
        Resp merged = post("/api/similar/save", mapOf("sourcePath", card2, "student", "同类型生", "items", List.of(item)));
        assertEquals(200, merged.status(), merged.body());
        assertEquals(0, json(merged).at("/data/created").asInt());
        assertEquals(1, json(merged).at("/data/merged").asInt());
        List<String> related = new ArrayList<>();
        json(merged).at("/data/items/0/relatedWrongIds").forEach(node -> related.add(node.asText()));
        assertEquals(2, related.size());
        assertTrue(related.contains(card1) && related.contains(card2));
        assertEquals(1L, db.getCollection("cards").countDocuments(new Document("ownerId", "local").append("type", "similar")));
        Document mergedDoc = db.getCollection("cards").find(new Document("_id", similarId)).first();
        assertEquals(Set.of(card1, card2), new LinkedHashSet<>(mergedDoc.getList("relatedWrongIds", String.class)));

        // 校验
        Resp noItems = post("/api/similar/save", mapOf("items", List.of()));
        assertEquals(400, noItems.status());
        assertEquals("请先选择要写入题库的同类型题", errorOf(noItems));
        Resp noSource = post("/api/similar/save", mapOf("sourcePath", "card_missing", "items", List.of(item)));
        assertEquals(404, noSource.status());
        assertEquals("找不到原错题", errorOf(noSource));
        Resp similarSource = post("/api/similar/save", mapOf("sourcePath", similarId, "items", List.of(item)));
        assertEquals(400, similarSource.status());
        assertEquals("只能从错题寻找同类型题", errorOf(similarSource));
        Resp noStudent = post("/api/similar/save", mapOf("student", "不存在的学生", "items", List.of(item)));
        assertEquals(400, noStudent.status());
        assertEquals("学生「不存在的学生」不存在，先新增学生", errorOf(noStudent));
        Resp badItem = post("/api/similar/save", mapOf("items", List.of(Map.of("answer", "no question"))));
        assertEquals(400, badItem.status());
        assertEquals("有一条同类型题缺少题目文字或图片", errorOf(badItem));
    }

    @Test
    void similarFindAndAnalyzeWithStubModel() throws Exception {
        requireMongo();
        createStudent("同类分析生", "七上");
        String wrongCard = createCard("同类分析生", "6+6=?");
        Map<String, Object> seedItem = mapOf("question", "7+7=?", "answer", "14", "analysis", "相加",
                "similarity", "同为加法", "difficulty", "易", "topic", "有理数", "point", "加法", "cause", "计算失误");
        Resp saved = post("/api/similar/save", mapOf("sourcePath", wrongCard, "student", "同类分析生",
                "items", List.of(seedItem)));
        assertEquals(200, saved.status(), saved.body());
        String similarId = json(saved).at("/data/items/0/id").asText();

        // 找同类型题
        stubContentJson(mapOf("items", List.of(mapOf("question", "8+8=?", "answer", "16", "analysis", "相加",
                "similarity", "同为加法", "difficulty", "易"))));
        Resp found = post("/api/similar/find", mapOf("path", wrongCard, "count", 2));
        assertEquals(200, found.status(), found.body());
        JsonNode foundData = json(found).path("data");
        assertEquals(1, foundData.path("items").size());
        assertEquals("8+8=?", foundData.at("/items/0/question").asText());
        assertEquals("16", foundData.at("/items/0/answer").asText());
        assertEquals("易", foundData.at("/items/0/difficulty").asText());
        assertEquals("stub-model", foundData.path("model").asText());
        assertEquals(wrongCard, foundData.at("/source/id").asText());
        assertEquals("同类分析生", foundData.at("/source/student").asText());
        String findText = MAPPER.readTree(lastRequest.get()).at("/messages/1/content/0/text").asText();
        assertTrue(findText.contains("场景：寻找同类型题"), findText);
        assertTrue(findText.contains("原题：6+6=?"), findText);
        assertTrue(findText.contains("给出 2 道同类型题"), findText);
        assertTrue(findText.contains("原题图片清单："), findText);

        Resp missingPath = post("/api/similar/find", Map.of());
        assertEquals(400, missingPath.status());
        assertEquals("缺少原错题 path", errorOf(missingPath));
        Resp missingSource = post("/api/similar/find", mapOf("path", "card_missing"));
        assertEquals(404, missingSource.status());
        assertEquals("找不到这道原错题", errorOf(missingSource));
        Resp similarSource = post("/api/similar/find", mapOf("path", similarId));
        assertEquals(400, similarSource.status());
        assertEquals("请选择一道错题来寻找同类型题", errorOf(similarSource));

        // 分析已有同类型题
        stubContentJson(mapOf("question", "7+7=?", "answer", "14", "analysis", "相加",
                "steps", List.of(mapOf("title", "计算", "detail", "7+7=14")), "unclear", List.of()));
        Resp analyzed = post("/api/similar/analyze", mapOf("path", similarId));
        assertEquals(200, analyzed.status(), analyzed.body());
        JsonNode analyzeData = json(analyzed).path("data");
        assertEquals("14", analyzeData.at("/analysis/answer").asText());
        assertTrue(analyzeData.at("/analysis/analysis").asText().contains("1. **计算**：7+7=14"));
        assertEquals(0, analyzeData.at("/analysis/unclear").size());
        assertEquals(similarId, analyzeData.at("/source/id").asText());
        assertEquals(similarId, analyzeData.at("/source/relPath").asText());
        assertEquals("stub-model", analyzeData.path("model").asText());
        String analyzeText = MAPPER.readTree(lastRequest.get()).at("/messages/1/content/0/text").asText();
        assertTrue(analyzeText.contains("场景：同类型题分析"), analyzeText);
        assertTrue(analyzeText.contains("题目：7+7=?"), analyzeText);

        // 草稿分析（没有 path，只传题目）
        stubContentJson(mapOf("question", "9+9=?", "answer", "18", "analysis", "相加", "unclear", List.of("看不清")));
        Resp draft = post("/api/similar/analyze", mapOf("question", "9+9=?", "answer", ""));
        assertEquals(200, draft.status(), draft.body());
        assertEquals("18", json(draft).at("/data/analysis/answer").asText());
        assertEquals("", json(draft).at("/data/source/id").asText());
        assertEquals("", json(draft).at("/data/source/relPath").asText());
        assertTrue(MAPPER.readTree(lastRequest.get()).at("/messages/1/content/0/text").asText().contains("题目：9+9=?"));

        Resp draftMissing = post("/api/similar/analyze", Map.of());
        assertEquals(400, draftMissing.status());
        assertEquals("缺少同类型题题目文字或图片", errorOf(draftMissing));
        Resp analyzeMissing = post("/api/similar/analyze", mapOf("path", "similar_missing"));
        assertEquals(404, analyzeMissing.status());
        assertEquals("找不到这道同类型题", errorOf(analyzeMissing));
        Resp analyzeWrong = post("/api/similar/analyze", mapOf("path", wrongCard));
        assertEquals(400, analyzeWrong.status());
        assertEquals("这张卡不是同类型题", errorOf(analyzeWrong));

        stubContent("{\"foo\":\"bar\"}");
        Resp unusable = post("/api/similar/analyze", mapOf("question", "1+1=?"));
        assertEquals(422, unusable.status());
        assertEquals("模型没有返回可用的题目分析", errorOf(unusable));
    }
}
