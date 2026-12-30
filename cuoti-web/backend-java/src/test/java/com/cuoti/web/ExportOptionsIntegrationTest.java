package com.cuoti.web;

import com.cuoti.web.service.PdfService;
import com.cuoti.web.service.TransferImportService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mongodb.client.MongoClient;
import com.mongodb.client.MongoClients;
import com.mongodb.client.MongoDatabase;
import org.bson.Document;
import org.bson.types.Binary;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.io.ByteArrayInputStream;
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
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 同步导出完整选项（与 Node lib/data-transfer.js buildExportPackage 对齐）集成测试：
 * 仅按题目导出与导入还原、自定义字段、匿名/隐藏隐私与字段组合、学生+题卡+组卷+报告混选、
 * 选择校验、按题目复制（/api/data/transfer）与后台 data-export 的非学生选择。
 * 使用临时 MongoDB 库与临时 CUOTI_HOME；需要 PDF 的用例在本机没有 Edge/Chrome 时跳过。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class ExportOptionsIntegrationTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final HttpClient HTTP = HttpClient.newHttpClient();
    private static final String MONGO_URI = firstNonBlank(
            System.getenv("CUOTI_TEST_MONGODB_URI"), System.getenv("MONGODB_URI"), "mongodb://127.0.0.1:27017");
    private static final String DB_NAME = "cuoti_java_export_options_test_" + System.currentTimeMillis() + "_"
            + Long.toString(System.nanoTime() & 0xffffff, 16);
    private static final String SECRET = "java-export-options-secret";
    private static final String OWNER = "local";
    private static final String PNG_DATA_URL = "data:image/png;base64,iVBORw0KGgo=";
    private static final byte[] IMPORTED_PDF = "%PDF-1.4\nfake imported pdf\n%%EOF".getBytes(StandardCharsets.UTF_8);
    private static final Path HOME;
    private static final Path ROOT;

    private static final String CARD1_BODY = String.join("\n",
            "## 原题", "", "计算 1+1", "", "**我的答案：** 3", "", "**正确答案：** 2", "",
            "## 解题过程", "", "**答案：** 2", "", "直接相加即可。", "",
            "## 错因", "", "粗心", "",
            "## 来源", "", "课堂练习", "",
            "## 补充备注", "", "张三要注意审题", "",
            "## 总结", "", "- 识别信号：加法题", "- 知识点：加法", "",
            "![图](data:image/png;base64,iVBORw0KGgo=)");

    static {
        try {
            HOME = Files.createTempDirectory("cuoti-java-export-options-");
            ROOT = Files.createDirectories(HOME.resolve("library"));
            Files.writeString(HOME.resolve("config.json"),
                    "{\"root\":\"" + ROOT.toString().replace("\\", "\\\\") + "\"}");
        } catch (IOException error) {
            throw new IllegalStateException(error);
        }
    }

    @LocalServerPort
    private int port;

    @Autowired
    private PdfService pdfService;

    @Autowired
    private TransferImportService transferImport;

    private MongoClient rawClient;
    private MongoDatabase db;
    private boolean mongoAvailable = true;
    private boolean seeded = false;
    private String s1Id;
    private String s2Id;
    private String c1Id;
    private String c2Id;
    private String c3Id;
    private String p1Id;
    private String p2Id;
    private String r1Id;
    private String r2Id;
    private String profileId;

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
        Assumptions.assumeTrue(mongoAvailable, "MongoDB 不可达，跳过导出选项集成测试");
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

    private static Map<String, Object> mapOf(Object... pairs) {
        Map<String, Object> map = new LinkedHashMap<>();
        for (int index = 0; index < pairs.length; index += 2) map.put(String.valueOf(pairs[index]), pairs[index + 1]);
        return map;
    }

    private static Map<String, byte[]> unzip(byte[] buffer) {
        try {
            Map<String, byte[]> entries = new LinkedHashMap<>();
            try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(buffer))) {
                ZipEntry entry;
                while ((entry = zip.getNextEntry()) != null) {
                    entries.put(entry.getName(), zip.readAllBytes());
                    zip.closeEntry();
                }
            }
            return entries;
        } catch (IOException error) {
            throw new IllegalStateException(error);
        }
    }

    private JsonNode jsonEntry(Map<String, byte[]> entries, String name) {
        assertNotNull(entries.get(name), "导出包缺少 " + name + "，实际条目：" + entries.keySet());
        try {
            return MAPPER.readTree(entries.get(name));
        } catch (IOException error) {
            throw new IllegalStateException(error);
        }
    }

    private JsonNode manifestOf(Map<String, byte[]> entries) {
        return jsonEntry(entries, "manifest.json");
    }

    private void update(String collection, String id, Document set) {
        long modified = db.getCollection(collection).updateOne(new Document("_id", id),
                new Document("$set", set)).getModifiedCount();
        assertEquals(1, modified, "更新 " + collection + " 失败：" + id);
    }

    private void ensureSeeded() {
        if (seeded) return;
        requireMongo();
        // 学生（创建后补分组/班级，与旧数据字段一致）
        Resp student1 = post("/api/students", mapOf("name", "张三", "grade", "七上"));
        assertEquals(200, student1.status(), student1.text());
        Resp student2 = post("/api/students", mapOf("name", "李四", "grade", "八上"));
        assertEquals(200, student2.status(), student2.text());
        Document s1 = db.getCollection("students").find(new Document("ownerId", OWNER).append("name", "张三")).first();
        Document s2 = db.getCollection("students").find(new Document("ownerId", OWNER).append("name", "李四")).first();
        assertNotNull(s1);
        assertNotNull(s2);
        s1Id = String.valueOf(s1.get("_id"));
        s2Id = String.valueOf(s2.get("_id"));
        update("students", s1Id, new Document("group", "A班").append("class_name", "A班")
                .append("created_at", "2026-09-01T00:00:00.000Z"));
        update("students", s2Id, new Document("group", "B班").append("class_name", "B班")
                .append("created_at", "2026-09-02T00:00:00.000Z"));

        // 题卡一（张三）：带正文分节、图片、meta 与各字段
        Resp created1 = post("/api/cards", mapOf("student", "张三", "question", "计算 1+1",
                "correctAnswer", "2", "myAnswer", "3", "analysis", "解析：直接相加", "topic", "有理数",
                "point", "加法", "cause", "粗心", "difficulty", "易", "tags", List.of("计算", "基础")));
        assertEquals(200, created1.status(), created1.text());
        Document c1 = db.getCollection("cards").find(new Document("ownerId", OWNER).append("student", "张三")).first();
        assertNotNull(c1);
        c1Id = String.valueOf(c1.get("_id"));
        update("cards", c1Id, new Document("type", "wrong").append("question", "计算 1+1").append("myAnswer", "3")
                .append("answer", "2").append("analysis", "解析：直接相加")
                .append("source", "课堂练习").append("status", "已分析")
                .append("date", "2026-12-01").append("grade", "七上").append("body", CARD1_BODY)
                .append("images", List.of(new Document("name", "题图").append("path", PNG_DATA_URL).append("mime", "image/png")))
                .append("meta", new Document("grade", "七上").append("topic", "有理数").append("point", "加法")
                        .append("cause", "粗心").append("difficulty", "易").append("date", "2026-12-01")
                        .append("tags", List.of("计算")).append("source", "课堂练习").append("status", "已分析")
                        .append("note", "张三的备注").append("extra", "保留字段")));

        // 题卡二（张三，同类型题，关联题卡一）与题卡三（李四）
        c2Id = "opt_card_sim_1";
        db.getCollection("cards").insertOne(new Document("_id", c2Id).append("ownerId", OWNER).append("student", "张三")
                .append("type", "similar").append("question", "相似题 2+2").append("answer", "4").append("myAnswer", "")
                .append("analysis", "相似解析").append("similarity", "相同考点").append("notes", "相似备注 张三")
                .append("topic", "有理数").append("point", "加法").append("cause", "待分析").append("difficulty", "易")
                .append("date", "2026-12-02").append("source", "相似来源").append("status", "未分析")
                .append("tags", List.of("相似")).append("grade", "七上").append("relatedWrongIds", List.of(c1Id))
                .append("body", "旧的相似题正文").append("createdAt", "2026-12-02T00:00:00.000Z")
                .append("updatedAt", "2026-12-02T00:00:00.000Z"));
        c3Id = "opt_card_li_1";
        db.getCollection("cards").insertOne(new Document("_id", c3Id).append("ownerId", OWNER).append("student", "李四")
                .append("type", "wrong").append("question", "李四的题").append("answer", "答案三").append("myAnswer", "我的三")
                .append("analysis", "解析三").append("topic", "几何").append("point", "三角形").append("cause", "看错")
                .append("difficulty", "中").append("date", "2026-12-03").append("tags", List.of("几何"))
                .append("source", "作业").append("status", "已分析").append("grade", "八上")
                .append("body", "## 原题\n\n李四的题\n\n**我的答案：** 我的三\n\n**正确答案：** 答案三")
                .append("createdAt", "2026-12-03T00:00:00.000Z").append("updatedAt", "2026-12-03T00:00:00.000Z"));

        // 组卷一（张三）与组卷二（李四）
        p1Id = createPaper("张三", "张三错题卷", "2026-12-10", "七上", "A班", List.of(
                paperItem(c1Id, "计算 1+1", "2", "张三", "wrong"),
                paperItem(c2Id, "相似题 2+2", "4", "张三", "similar")));
        p2Id = createPaper("李四", "李四错题卷", "2026-12-11", "八上", "B班", List.of(
                paperItem(c3Id, "李四的题", "答案三", "李四", "wrong")));

        // 报告一（张三）与报告二（李四）
        r1Id = createReport("张三", "张三学习报告", "张三表现出色", "张三进步明显");
        r2Id = createReport("李四", "李四学习报告", "李四需要加油", "李四继续努力");
        update("documents", r1Id, new Document("grade", "七上").append("group", "A班")
                .append("createdAt", "2026-12-19T00:00:00.000Z").append("updatedAt", "2026-12-20T00:00:00.000Z"));
        update("documents", r2Id, new Document("grade", "八上").append("group", "B班")
                .append("createdAt", "2026-12-18T00:00:00.000Z").append("updatedAt", "2026-12-18T00:00:00.000Z"));

        // 学生画像（张三）
        Resp profileResp = post("/api/students/profile-analyses", mapOf("student", "张三", "grade", "七上",
                "title", "张三画像", "result", mapOf("summary", "张三思路清晰", "confidence", "high",
                        "strengths", List.of("张三计算准确")), "snapshot", mapOf("count", 2)));
        assertEquals(200, profileResp.status(), profileResp.text());
        profileId = json(profileResp).path("data").path("_id").asText();
        update("documents", profileId, new Document("createdAt", "2026-12-21T00:00:00.000Z")
                .append("updatedAt", "2026-12-21T00:00:00.000Z"));

        // 其他文档与导入文件（张三）
        db.getCollection("documents").insertOne(new Document("_id", "opt_doc_1").append("ownerId", OWNER)
                .append("student", "张三").append("type", "专项练习").append("title", "张三专项练习")
                .append("content", "张三的练习内容，李四不在").append("grade", "七上").append("group", "A班")
                .append("createdAt", "2026-12-22T00:00:00.000Z").append("updatedAt", "2026-12-22T00:00:00.000Z"));
        db.getCollection("imported_files").insertOne(new Document("_id", "opt_imp_1").append("ownerId", OWNER)
                .append("student", "张三").append("kind", "试卷").append("name", "张三导入.pdf")
                .append("title", "张三导入卷").append("date", "2026-12-05")
                .append("createdAt", "2026-12-23T00:00:00.000Z").append("data", new Binary(IMPORTED_PDF))
                .append("importedFrom", new Document("exportId", "old-export")));
        seeded = true;
    }

    private Map<String, Object> paperItem(String cardId, String question, String answer, String student, String kind) {
        return mapOf("id", cardId, "file", cardId + "#frag", "kind", kind, "topic", "有理数", "point", "加法",
                "question", question, "answer", answer, "student", student, "label", "", "similarity", "");
    }

    private String createPaper(String student, String title, String date, String grade, String group, List<Object> items) {
        Resp created = post("/api/paper", mapOf("student", student, "scope", "student", "date", date,
                "title", title, "answerMode", "", "items", items));
        assertEquals(200, created.status(), created.text());
        String id = json(created).path("data").path("_id").asText();
        assertTrue(id.startsWith("paper_"), id);
        update("papers", id, new Document("title", title).append("grade", grade).append("group", group)
                .append("date", date));
        return id;
    }

    private String createReport(String student, String title, String summary, String finding) {
        Map<String, Object> result = mapOf("title", title, "summary", summary,
                "period", mapOf("start", "2026-12-01", "end", "2026-12-31"),
                "metrics", List.of(), "findings", List.of(finding), "suggestions", List.of(),
                "next_steps", List.of(), "unclear", List.of());
        Resp created = post("/api/reports/saved", mapOf("student", student, "result", result,
                "range", "30", "count", 2, "cardIds", List.of()));
        assertEquals(200, created.status(), created.text());
        String id = json(created).path("data").path("_id").asText();
        assertTrue(id.startsWith("report_"), id);
        return id;
    }

    @BeforeEach
    void seedBeforeTest() {
        ensureSeeded();
    }

    /** 仅按题目导出：生成结构化包与学生+题卡（含关联同类型题），可导入还原到另一个账号。 */
    @Test
    void cardOnlyExportAndImportRoundTrip() throws Exception {
        Resp exported = post("/api/data/export", mapOf("cardIds", List.of(c1Id)));
        assertEquals(200, exported.status(), exported.text());
        Map<String, byte[]> entries = unzip(exported.bytes());
        assertEquals(Set.of("manifest.json", "README.txt", "students.json", "cards.json", "images/card-1-1.png"),
                entries.keySet());
        JsonNode manifest = manifestOf(entries);
        assertEquals("cuoti-export", manifest.path("format").asText());
        assertFalse(manifest.path("pdfOnly").asBoolean(), "只选题卡也包含结构化数据");
        assertEquals(1, manifest.at("/counts/students").asInt());
        assertEquals(2, manifest.at("/counts/cards").asInt(), "应包含所选错题及其关联同类型题");
        assertEquals(0, manifest.at("/counts/papers").asInt());
        assertEquals(0, manifest.at("/counts/pdfs").asInt());
        assertEquals(16, manifest.path("selectedFields").size());
        assertEquals("student.name", manifest.at("/selectedFields/0/key").asText());
        assertFalse(manifest.path("anonymous").asBoolean());
        for (JsonNode value : manifest.path("privacy")) assertFalse(value.asBoolean());

        JsonNode students = jsonEntry(entries, "students.json");
        assertEquals(1, students.size());
        assertEquals("student-1", students.at("/0/exportId").asText());
        assertEquals("张三", students.at("/0/name").asText());
        assertEquals(s1Id, students.at("/0/sourceId").asText());
        assertEquals("七上", students.at("/0/grade").asText());
        assertEquals("A班", students.at("/0/group").asText());

        JsonNode cards = jsonEntry(entries, "cards.json");
        assertEquals(2, cards.size());
        assertEquals("card-1", cards.at("/0/exportId").asText());
        assertEquals(c1Id, cards.at("/0/sourceId").asText());
        assertEquals("student-1", cards.at("/0/studentExportId").asText());
        assertEquals("images/card-1-1.png", cards.at("/0/images/0/path").asText());
        assertEquals("card-2", cards.at("/1/exportId").asText());
        assertEquals(c2Id, cards.at("/1/sourceId").asText());
        assertEquals("similar", cards.at("/1/type").asText());
        assertTrue(cards.at("/1/body").asText().contains("## 相似点"));
        for (JsonNode card : cards) {
            assertEquals("张三", card.path("student").asText());
            assertFalse(card.has("ownerId"));
        }
        // 李四的题卡不应被导出
        String cardsText = new String(entries.get("cards.json"), StandardCharsets.UTF_8);
        assertFalse(cardsText.contains("李四"));
        assertFalse(cardsText.contains("李四的题"));

        // 导出历史与审计
        Document audit = db.getCollection("data_audit_log").find(new Document("event", "data_exported")
                .append("details.exportId", manifest.path("exportId").asText())).first();
        assertNotNull(audit, "缺少 data_exported 审计");
        Document details = audit.get("details", Document.class);
        assertFalse(details.getBoolean("anonymous"));
        assertEquals(List.of("张三"), details.getList("studentNames", String.class));

        // 导入还原到另一个账号（独立副本）
        Map<String, Object> imported = transferImport.importExportPackage("opt_import_target", exported.bytes(),
                mapOf("id", "opt_import_target", "displayName", "导入目标"), null, "");
        @SuppressWarnings("unchecked")
        Map<String, Object> counts = (Map<String, Object>) imported.get("counts");
        assertEquals(1, counts.get("students"));
        assertEquals(2, counts.get("cards"));
        assertEquals(1, db.getCollection("students").countDocuments(new Document("ownerId", "opt_import_target")
                .append("name", "张三")));
        assertEquals(2, db.getCollection("cards").countDocuments(new Document("ownerId", "opt_import_target")));
        // 原账号数据保持不动
        assertEquals(1, db.getCollection("students").countDocuments(new Document("_id", s1Id).append("ownerId", OWNER)));
        assertEquals(2, db.getCollection("cards").countDocuments(new Document("ownerId", OWNER)
                .append("student", "张三")));
    }

    /** 自定义字段 + 隐私隐藏组合；以及 includeStudent* 开关关闭时不带出关联资料。 */
    @Test
    void customFieldsCombinedWithPrivacyAndRelatedFlags() throws Exception {
        Resp exported = post("/api/data/export", mapOf("studentIds", List.of(s1Id),
                "fields", List.of("card.tags", "bogus.key", "card.content"),
                "privacy", mapOf("hideQuestion", true, "hideMyAnswer", true, "hideCorrectAnswer", true,
                        "hideAnalysis", true, "hideImages", true),
                "includeStudentPapers", false, "includeStudentReports", false, "includeStudentProfiles", false,
                "includeStudentDocuments", false, "includeStudentImportedFiles", false));
        assertEquals(200, exported.status(), exported.text());
        Map<String, byte[]> entries = unzip(exported.bytes());
        assertEquals(Set.of("manifest.json", "README.txt", "students.json", "cards.json"), entries.keySet());
        JsonNode manifest = manifestOf(entries);
        assertEquals(8, manifest.path("selectedFields").size(), manifest.path("selectedFields").toString());
        List<String> keys = new ArrayList<>();
        for (JsonNode field : manifest.path("selectedFields")) keys.add(field.path("key").asText());
        assertEquals(List.of("student.name", "student.grade", "student.group", "card.point", "card.cause",
                "card.difficulty", "card.date", "card.tags"), keys, "必填字段保留，未选的非必填字段被过滤");
        assertFalse(keys.contains("card.topic"));
        assertFalse(keys.contains("card.source"));
        assertFalse(keys.contains("card.status"));
        assertFalse(manifest.path("anonymous").asBoolean(), "未匿名时保留学生姓名");
        JsonNode privacy = manifest.path("privacy");
        assertFalse(privacy.path("anonymizeName").asBoolean());
        assertFalse(privacy.path("hideGrade").asBoolean());
        assertFalse(privacy.path("hideGroup").asBoolean());
        assertTrue(privacy.path("hideQuestion").asBoolean());
        assertTrue(privacy.path("hideMyAnswer").asBoolean());
        assertTrue(privacy.path("hideCorrectAnswer").asBoolean());
        assertTrue(privacy.path("hideAnalysis").asBoolean());
        assertTrue(privacy.path("hideImages").asBoolean());
        assertFalse(privacy.path("hidePoint").asBoolean());
        assertFalse(privacy.path("hideCause").asBoolean());
        assertFalse(privacy.path("hideDifficulty").asBoolean());
        assertFalse(privacy.path("hideDate").asBoolean());
        String readme = new String(entries.get("README.txt"), StandardCharsets.UTF_8);
        assertTrue(readme.contains("导出字段：学生姓名、年级、分组 / 班级、知识点、错因、难度、日期、标签"), readme);
        assertTrue(readme.contains("已隐藏：题目、学生答案、正确答案、解析/过程、图片。"), readme);
        assertFalse(readme.contains("匿名"));

        JsonNode cards = jsonEntry(entries, "cards.json");
        assertEquals(2, cards.size());
        JsonNode card = cards.get(0);
        assertEquals("张三", card.path("student").asText());
        assertFalse(card.has("question"));
        assertFalse(card.has("myAnswer"));
        assertFalse(card.has("answer"));
        assertFalse(card.has("analysis"));
        assertFalse(card.has("topic"));
        assertFalse(card.has("source"));
        assertFalse(card.has("status"));
        assertFalse(card.has("images"));
        assertFalse(card.has("body"));
        assertEquals("加法", card.path("point").asText());
        assertEquals("粗心", card.path("cause").asText());
        assertEquals("易", card.path("difficulty").asText());
        assertEquals("2026-12-01", card.path("date").asText());
        assertEquals("[\"计算\",\"基础\"]", card.path("tags").toString());
        assertEquals("七上", card.path("meta").path("grade").asText());
        assertFalse(card.path("meta").has("topic"));
        assertFalse(card.path("meta").has("source"));
        assertFalse(card.path("meta").has("status"));
        assertEquals("加法", card.path("meta").path("point").asText());
        assertEquals("张三的备注", card.path("meta").path("note").asText(), "未匿名不改写姓名");
        assertEquals("保留字段", card.path("meta").path("extra").asText());
        JsonNode similar = cards.get(1);
        assertEquals("similar", similar.path("type").asText());
        assertFalse(similar.has("body"), "隐藏题目/解析/来源后同类型题正文为空");
        assertFalse(similar.has("question"));
        assertFalse(similar.has("similarity"));
        assertFalse(similar.has("notes"));
        assertFalse(similar.has("answer"));

        // 所有 includeStudent* 开关关闭：只保留学生本身，关联资料不导出
        Resp bare = post("/api/data/export", mapOf("studentIds", List.of(s1Id),
                "includeStudentCards", false, "includeStudentProfiles", false, "includeStudentPapers", false,
                "includeStudentReports", false, "includeStudentDocuments", false, "includeStudentImportedFiles", false));
        assertEquals(200, bare.status(), bare.text());
        Map<String, byte[]> bareEntries = unzip(bare.bytes());
        assertEquals(Set.of("manifest.json", "README.txt", "students.json", "cards.json"), bareEntries.keySet());
        JsonNode bareManifest = manifestOf(bareEntries);
        assertFalse(bareManifest.path("pdfOnly").asBoolean());
        assertEquals(1, bareManifest.at("/counts/students").asInt());
        assertEquals(0, bareManifest.at("/counts/cards").asInt());
        assertEquals(0, bareManifest.at("/counts/profiles").asInt());
        assertEquals(0, bareManifest.at("/counts/papers").asInt());
        assertEquals(0, bareManifest.at("/counts/reports").asInt());
        assertEquals(0, bareManifest.at("/counts/documents").asInt());
        assertEquals(0, bareManifest.at("/counts/importedFiles").asInt());
        assertEquals(0, bareManifest.at("/counts/pdfs").asInt());
        assertEquals(0, jsonEntry(bareEntries, "cards.json").size());
    }

    /** 匿名 + 全面隐藏：学生/题卡/组卷/报告/画像/其他文档/导入文件与 PDF、manifest、README、审计全部对齐。 */
    @Test
    void privacyAnonymizesAndHidesAcrossStructuredData() throws Exception {
        Assumptions.assumeTrue(pdfService.available(), "本机没有 Edge/Chrome，跳过匿名 PDF 导出测试");
        Resp exported = post("/api/data/export", mapOf("studentIds", List.of(s1Id),
                "privacy", mapOf("anonymizeName", true, "hideGrade", true, "hideGroup", true, "hideQuestion", true,
                        "hideMyAnswer", true, "hideCorrectAnswer", true, "hideAnalysis", true, "hideImages", true,
                        "hidePoint", true, "hideCause", true, "hideDifficulty", true, "hideDate", true)));
        assertEquals(200, exported.status(), exported.text());
        Map<String, byte[]> entries = unzip(exported.bytes());
        assertEquals(Set.of("manifest.json", "README.txt", "students.json", "cards.json", "profile-analyses.json",
                "papers.json", "reports.json", "documents.json", "imported-files.json",
                "papers/paper-1.pdf", "reports/report-1.pdf", "imports/import-file-1.pdf"), entries.keySet());
        JsonNode manifest = manifestOf(entries);
        assertTrue(manifest.path("anonymous").asBoolean());
        assertEquals(5, manifest.path("selectedFields").size(), manifest.path("selectedFields").toString());
        JsonNode privacy = manifest.path("privacy");
        for (String flag : List.of("anonymizeName", "hideGrade", "hideGroup", "hideQuestion", "hideMyAnswer",
                "hideCorrectAnswer", "hideAnalysis", "hideImages", "hidePoint", "hideCause", "hideDifficulty", "hideDate")) {
            assertTrue(privacy.path(flag).asBoolean(), "manifest.privacy." + flag + " 应为 true");
        }
        String readme = new String(entries.get("README.txt"), StandardCharsets.UTF_8);
        assertTrue(readme.contains("学生姓名：已按匿名编号导出（匿名学生1、匿名学生2…），PDF 中的学生姓名也已同步替换。"), readme);
        assertTrue(readme.contains("已隐藏：年级、分组/班级、题目、学生答案、正确答案、解析/过程、图片、知识点、错因、难度、日期。"), readme);
        assertTrue(readme.contains("导出字段：学生姓名、专题、标签、来源、状态"), readme);
        assertFalse(readme.contains("张三"));

        JsonNode students = jsonEntry(entries, "students.json");
        assertEquals(1, students.size());
        assertEquals("匿名学生1", students.at("/0/name").asText());
        assertFalse(students.at("/0").has("sourceId"), "匿名导出的学生不保留 sourceId");
        assertFalse(students.at("/0").has("grade"));
        assertFalse(students.at("/0").has("group"));
        assertFalse(students.at("/0").has("class_name"));
        assertEquals("student-1", students.at("/0/exportId").asText());
        assertEquals("2026-09-01T00:00:00.000Z", students.at("/0/created_at").asText());

        JsonNode cards = jsonEntry(entries, "cards.json");
        assertEquals(2, cards.size());
        JsonNode card = cards.get(0);
        assertEquals("匿名学生1", card.path("student").asText());
        assertEquals("student-1", card.path("studentExportId").asText());
        assertFalse(card.has("question"));
        assertFalse(card.has("myAnswer"));
        assertFalse(card.has("answer"));
        assertFalse(card.has("analysis"));
        assertFalse(card.has("point"));
        assertFalse(card.has("cause"));
        assertFalse(card.has("difficulty"));
        assertFalse(card.has("date"));
        assertFalse(card.has("grade"));
        assertFalse(card.has("images"));
        assertFalse(card.has("body"));
        assertEquals("有理数", card.path("topic").asText());
        assertEquals("课堂练习", card.path("source").asText());
        assertEquals("已分析", card.path("status").asText());
        assertEquals("[\"计算\",\"基础\"]", card.path("tags").toString());
        JsonNode meta = card.path("meta");
        assertFalse(meta.has("grade"));
        assertEquals("有理数", meta.path("topic").asText());
        assertFalse(meta.has("point"));
        assertFalse(meta.has("cause"));
        assertFalse(meta.has("difficulty"));
        assertFalse(meta.has("date"));
        assertEquals("匿名学生1的备注", meta.path("note").asText());
        assertEquals("保留字段", meta.path("extra").asText());
        JsonNode similar = cards.get(1);
        assertEquals("匿名学生1", similar.path("student").asText());
        assertEquals("## 来源\n\n相似来源", similar.path("body").asText());
        assertFalse(similar.has("question"));
        assertFalse(similar.has("analysis"));
        assertFalse(similar.has("similarity"));
        assertFalse(similar.has("notes"));
        assertFalse(similar.has("answer"));

        JsonNode papers = jsonEntry(entries, "papers.json");
        assertEquals(1, papers.size());
        assertEquals("paper-1", papers.at("/0/exportId").asText());
        assertEquals(p1Id, papers.at("/0/sourceId").asText());
        assertEquals("匿名学生1", papers.at("/0/student").asText());
        assertEquals("[\"student-1\"]", papers.at("/0/studentExportIds").toString());
        assertEquals("匿名学生1错题卷", papers.at("/0/title").asText());
        assertFalse(papers.at("/0").has("grade"));
        assertFalse(papers.at("/0").has("group"));
        assertEquals(2, papers.at("/0/items").size());
        for (JsonNode item : papers.at("/0/items")) {
            assertEquals("匿名学生1", item.path("student").asText());
            assertFalse(item.has("question"));
            assertFalse(item.has("answer"));
            assertFalse(item.has("date"));
            assertFalse(item.has("point"));
            assertFalse(item.has("similarity"));
            assertEquals("有理数", item.path("topic").asText());
        }

        JsonNode reports = jsonEntry(entries, "reports.json");
        assertEquals(1, reports.size());
        assertEquals("report-1", reports.at("/0/exportId").asText());
        assertEquals(r1Id, reports.at("/0/sourceId").asText());
        assertEquals("匿名学生1", reports.at("/0/student").asText());
        assertEquals("[\"student-1\"]", reports.at("/0/studentExportIds").toString());
        assertEquals("匿名学生1学习报告", reports.at("/0/data/title").asText());
        assertEquals("匿名学生1表现出色", reports.at("/0/data/summary").asText());
        assertEquals("[\"匿名学生1进步明显\"]", reports.at("/0/data/findings").toString());
        assertFalse(reports.at("/0").has("grade"));
        assertFalse(reports.at("/0").has("group"));

        JsonNode profiles = jsonEntry(entries, "profile-analyses.json");
        assertEquals(1, profiles.size());
        assertEquals("匿名学生1", profiles.at("/0/student").asText());
        assertEquals("匿名学生1画像", profiles.at("/0/title").asText());
        assertEquals("匿名学生1思路清晰", profiles.at("/0/summary").asText());
        assertEquals("匿名学生1思路清晰", profiles.at("/0/result/summary").asText());
        assertEquals("[\"匿名学生1计算准确\"]", profiles.at("/0/result/strengths").toString());
        assertFalse(profiles.at("/0").has("grade"));
        assertEquals(2, profiles.at("/0/snapshot/count").asInt());
        assertEquals("profile-1", profiles.at("/0/profileExportId").asText());
        assertEquals("匿名学生1", manifest.at("/profiles/0/student").asText());

        JsonNode docs = jsonEntry(entries, "documents.json");
        assertEquals(1, docs.size());
        assertEquals("document-1", docs.at("/0/exportId").asText());
        assertEquals("匿名学生1", docs.at("/0/student").asText());
        assertEquals("匿名学生1专项练习", docs.at("/0/title").asText());
        assertEquals("匿名学生1的练习内容，李四不在", docs.at("/0/content").asText());
        assertFalse(docs.at("/0").has("grade"));
        assertFalse(docs.at("/0").has("group"));

        JsonNode files = jsonEntry(entries, "imported-files.json");
        assertEquals(1, files.size());
        assertEquals("import-file-1", files.at("/0/exportId").asText());
        assertEquals("匿名学生1", files.at("/0/student").asText());
        assertEquals("匿名学生1导入.pdf", files.at("/0/name").asText());
        assertEquals("匿名学生1导入卷", files.at("/0/title").asText());
        assertEquals("imports/import-file-1.pdf", files.at("/0/file").asText());
        assertFalse(files.at("/0").has("data"));

        // manifest 中的列表与计数
        assertEquals("匿名学生1", manifest.at("/papers/0/student").asText());
        assertTrue(manifest.at("/papers/0/companion").asBoolean());
        assertEquals("paper-1", manifest.at("/papers/0/recordExportId").asText());
        assertEquals("[\"student-1\"]", manifest.at("/papers/0/studentExportIds").toString());
        assertEquals("匿名学生1", manifest.at("/reports/0/student").asText());
        assertTrue(manifest.at("/reports/0/companion").asBoolean());
        assertEquals("report-1", manifest.at("/reports/0/recordExportId").asText());
        assertEquals("匿名学生1", manifest.at("/documents/0/student").asText());
        assertEquals("匿名学生1", manifest.at("/importedFiles/0/student").asText());
        assertEquals(1, manifest.at("/counts/students").asInt());
        assertEquals(2, manifest.at("/counts/cards").asInt());
        assertEquals(1, manifest.at("/counts/profiles").asInt());
        assertEquals(1, manifest.at("/counts/papers").asInt());
        assertEquals(1, manifest.at("/counts/reports").asInt());
        assertEquals(2, manifest.at("/counts/pdfs").asInt());
        assertEquals(1, manifest.at("/counts/documents").asInt());
        assertEquals(1, manifest.at("/counts/importedFiles").asInt());

        // JSON 内容与学生姓名替换（画像 path 与 Node 一致不改写，单独检查其余文件）
        for (String name : List.of("students.json", "cards.json", "papers.json", "reports.json",
                "documents.json", "imported-files.json")) {
            String content = new String(entries.get(name), StandardCharsets.UTF_8);
            assertFalse(content.contains("张三"), name + " 仍包含真实姓名：" + content);
        }
        assertFalse(manifest.at("/papers/0/studentExportIds").toString().contains("s1"));

        // 审计：匿名导出不记录学生姓名
        String exportId = manifest.path("exportId").asText();
        Document audit = db.getCollection("data_audit_log").find(new Document("event", "data_exported")
                .append("details.exportId", exportId)).first();
        assertNotNull(audit, "缺少 data_exported 审计");
        Document details = audit.get("details", Document.class);
        assertTrue(details.getBoolean("anonymous"));
        assertEquals(0, details.getList("studentNames", Object.class).size());
        assertEquals(2, details.get("counts", Document.class).getInteger("cards"));
    }

    /** 学生 + 题卡 + 组卷 + 报告混选：结构化记录与伴随 PDF、图片、导入文件、README 全量导出。 */
    @Test
    void mixedSelectionBuildsStructuredRecordsCompanionPdfsAndReadme() throws Exception {
        Assumptions.assumeTrue(pdfService.available(), "本机没有 Edge/Chrome，跳过混选导出测试");
        Resp exported = post("/api/data/export", mapOf("studentIds", List.of(s1Id), "cardIds", List.of(c1Id),
                "paperIds", List.of(p1Id), "reportIds", List.of(r1Id)));
        assertEquals(200, exported.status(), exported.text());
        Map<String, byte[]> entries = unzip(exported.bytes());
        assertEquals(Set.of("manifest.json", "README.txt", "students.json", "cards.json", "profile-analyses.json",
                "papers.json", "reports.json", "documents.json", "imported-files.json",
                "papers/paper-1.pdf", "reports/report-1.pdf", "images/card-1-1.png",
                "imports/import-file-1.pdf"), entries.keySet());
        JsonNode manifest = manifestOf(entries);
        assertFalse(manifest.path("pdfOnly").asBoolean());
        JsonNode counts = manifest.path("counts");
        assertEquals(1, counts.path("students").asInt());
        assertEquals(2, counts.path("cards").asInt());
        assertEquals(1, counts.path("profiles").asInt());
        assertEquals(1, counts.path("images").asInt());
        assertEquals(1, counts.path("papers").asInt());
        assertEquals(1, counts.path("reports").asInt());
        assertEquals(2, counts.path("pdfs").asInt());
        assertEquals(1, counts.path("paperRecords").asInt());
        assertEquals(1, counts.path("reportRecords").asInt());
        assertEquals(1, counts.path("paperPdfs").asInt());
        assertEquals(1, counts.path("reportPdfs").asInt());
        assertEquals(1, counts.path("documents").asInt());
        assertEquals(1, counts.path("importedFiles").asInt());
        assertEquals("张三错题卷", manifest.at("/papers/0/title").asText());
        assertEquals("张三", manifest.at("/papers/0/student").asText());
        assertEquals("student-1", manifest.at("/papers/0/studentExportId").asText());
        assertEquals("[\"student-1\"]", manifest.at("/papers/0/studentExportIds").toString());
        assertEquals(2, manifest.at("/papers/0/itemCount").asInt());
        assertTrue(manifest.at("/papers/0/companion").asBoolean());
        assertEquals("paper-1", manifest.at("/papers/0/recordExportId").asText());
        assertTrue(manifest.at("/papers/0/viewOnly").asBoolean());
        assertEquals("张三学习报告", manifest.at("/reports/0/title").asText());
        assertEquals("张三", manifest.at("/reports/0/student").asText());
        assertEquals("student-1", manifest.at("/reports/0/studentExportId").asText());
        assertTrue(manifest.at("/reports/0/companion").asBoolean());
        assertEquals("report-1", manifest.at("/reports/0/recordExportId").asText());
        assertEquals("2026-12-01", manifest.at("/reports/0/period/start").asText());
        JsonNode paperRecords = manifest.path("paperRecords");
        assertEquals(1, paperRecords.size());
        assertEquals("paper-1", paperRecords.at("/0/exportId").asText());
        assertEquals(p1Id, paperRecords.at("/0/sourceId").asText());
        assertEquals(2, paperRecords.at("/0/itemCount").asInt());
        JsonNode reportRecords = manifest.path("reportRecords");
        assertEquals(1, reportRecords.size());
        assertEquals("report-1", reportRecords.at("/0/exportId").asText());
        assertEquals(r1Id, reportRecords.at("/0/sourceId").asText());
        assertEquals("张三学习报告", reportRecords.at("/0/title").asText());
        assertEquals("张三画像", manifest.at("/profiles/0/title").asText());
        assertEquals("张三", manifest.at("/profiles/0/student").asText());
        assertEquals("high", manifest.at("/profiles/0/confidence").asText());
        assertEquals("张三专项练习", manifest.at("/documents/0/title").asText());
        assertEquals("document-1", manifest.at("/documents/0/exportId").asText());
        assertEquals("张三导入.pdf", manifest.at("/importedFiles/0/name").asText());
        assertEquals("import-file-1", manifest.at("/importedFiles/0/exportId").asText());
        assertEquals("imports/import-file-1.pdf", manifest.at("/importedFiles/0/file").asText());
        // 李四的数据不应带出（组卷二、报告二、题卡三、画像等）
        String manifestText = manifest.toString();
        assertFalse(manifestText.contains("李四"));
        assertFalse(manifestText.contains("李四错题卷"));
        assertFalse(manifestText.contains("李四学习报告"));

        JsonNode papers = jsonEntry(entries, "papers.json");
        assertEquals(1, papers.size());
        assertEquals("paper-1", papers.at("/0/exportId").asText());
        assertEquals("张三", papers.at("/0/student").asText());
        assertEquals("[\"student-1\"]", papers.at("/0/studentExportIds").toString());
        assertEquals("2026-12-10", papers.at("/0/date").asText());
        assertEquals(2, papers.at("/0/items").size());
        for (JsonNode item : papers.at("/0/items")) {
            assertEquals("张三", item.path("student").asText());
            assertFalse(item.has("ownerId"));
        }
        JsonNode reports = jsonEntry(entries, "reports.json");
        assertEquals(1, reports.size());
        assertEquals("report-1", reports.at("/0/exportId").asText());
        assertEquals("张三", reports.at("/0/student").asText());
        assertEquals("张三学习报告", reports.at("/0/data/title").asText());
        assertEquals("[\"student-1\"]", reports.at("/0/studentExportIds").toString());
        JsonNode profiles = jsonEntry(entries, "profile-analyses.json");
        assertEquals(1, profiles.size());
        assertEquals("张三", profiles.at("/0/student").asText());
        assertFalse(profiles.at("/0").has("_id"), "画像导出记录按 Node 约定去掉 _id，使用 profileExportId");
        assertEquals("profile-1", profiles.at("/0/profileExportId").asText());
        JsonNode docs = jsonEntry(entries, "documents.json");
        assertEquals(1, docs.size());
        assertEquals("document-1", docs.at("/0/exportId").asText());
        assertEquals("专项练习", docs.at("/0/type").asText());
        assertEquals("张三", docs.at("/0/student").asText());
        JsonNode files = jsonEntry(entries, "imported-files.json");
        assertEquals(1, files.size());
        assertEquals("张三导入卷", files.at("/0/title").asText());
        assertEquals("imports/import-file-1.pdf", files.at("/0/file").asText());
        assertFalse(files.at("/0").has("data"));
        assertFalse(files.at("/0").has("importedFrom"));

        byte[] image = entries.get("images/card-1-1.png");
        assertNotNull(image);
        assertTrue(image.length > 0);
        assertTrue(new String(entries.get("papers/paper-1.pdf"), 0, 5, StandardCharsets.US_ASCII).startsWith("%PDF-"));
        assertTrue(new String(entries.get("reports/report-1.pdf"), 0, 4, StandardCharsets.US_ASCII).startsWith("%PDF"));
        assertArrayEqualsBytes(IMPORTED_PDF, entries.get("imports/import-file-1.pdf"));

        String readme = new String(entries.get("README.txt"), StandardCharsets.UTF_8);
        assertTrue(readme.contains("papers.json"));
        assertTrue(readme.contains("reports.json"));
        assertTrue(readme.contains("profile-analyses.json"));
        assertTrue(readme.contains("imported-files.json"));
        assertTrue(readme.contains("学生画像分析：profile-analyses.json"), readme);
        assertTrue(readme.contains("原导入 PDF：imported-files.json 和 imports/ 目录"), readme);
        assertTrue(readme.contains("导出字段：学生姓名、年级、分组 / 班级、题目、学生答案、正确答案、解析 / 过程、专题、知识点、错因、难度、日期、标签、来源、状态、图片"), readme);
    }

    private static void assertArrayEqualsBytes(byte[] expected, byte[] actual) {
        assertNotNull(actual, "缺少导入文件 PDF 条目");
        assertEquals(expected.length, actual.length);
        for (int index = 0; index < expected.length; index++) {
            assertEquals(expected[index], actual[index], "第 " + index + " 字节不一致");
        }
    }

    /** 空选择与不存在的选择 ID 文案与 Node 对齐，且不能导出其他账号的数据。 */
    @Test
    void selectionErrorsAndCrossAccountIsolation() {
        Resp empty = post("/api/data/export", mapOf());
        assertEquals(400, empty.status(), empty.text());
        assertEquals("请至少选择一名学生、一道错题、一份组卷或一份报告", errorOf(empty));

        for (String key : List.of("studentIds", "cardIds", "paperIds", "reportIds")) {
            Resp missing = post("/api/data/export", mapOf(key, List.of("missing_id")));
            assertEquals(400, missing.status(), key + " => " + missing.text());
            assertEquals("所选数据不存在或不属于当前账号，请刷新页面后重试", errorOf(missing), key);
        }

        db.getCollection("cards").insertOne(new Document("_id", "opt_other_card").append("ownerId", "other_owner")
                .append("student", "其他学生").append("question", "别人的题"));
        Resp crossAccount = post("/api/data/export", mapOf("cardIds", List.of("opt_other_card")));
        assertEquals(400, crossAccount.status(), crossAccount.text());
        assertEquals("所选数据不存在或不属于当前账号，请刷新页面后重试", errorOf(crossAccount));
        assertEquals(3, db.getCollection("cards").countDocuments(new Document("ownerId", OWNER)), "失败的导出不应改动题卡");
    }

    /** /api/data/transfer 按题目（cardIds）复制：目标账号收到独立题卡副本，原账号保留。 */
    @Test
    void transferByCardIdsCopiesCardsToTarget() {
        db.getCollection("users").insertOne(new Document("id", "opt_target").append("accountId", "opt_target_acc")
                .append("displayName", "目标老师").append("status", "active"));
        try {
            Map<String, Object> actor = mapOf("id", OWNER, "role", "super_admin", "accountId", null, "displayName", "本地管理员");
            Map<String, Object> result = transferImport.transferToAccount(OWNER, mapOf("cardIds", List.of(c1Id)),
                    "opt_target", actor);
            assertEquals("opt_target_acc", result.get("targetAccountId"));
            assertEquals("目标老师", result.get("targetDisplayName"));
            @SuppressWarnings("unchecked")
            Map<String, Object> counts = (Map<String, Object>) result.get("counts");
            assertEquals(2, counts.get("cards"), "按题目复制应包含关联同类型题");
            assertEquals(1, counts.get("students"), "缺学生记录时生成合成/关联学生");
            assertEquals(0, counts.get("papers"));
        } finally {
            // 账号模式由 users 是否为空决定；清理目标账号，避免影响同库其他无登录用例
            db.getCollection("users").deleteOne(new Document("id", "opt_target"));
        }
        assertEquals(1, db.getCollection("students").countDocuments(new Document("ownerId", "opt_target").append("name", "张三")));
        Document copied = db.getCollection("cards").find(new Document("ownerId", "opt_target").append("question", "计算 1+1")).first();
        assertNotNull(copied, "目标账号没有收到所选错题");
        assertEquals("张三", copied.getString("student"));
        assertTrue(copied.getString("_id").startsWith("import_card_"), copied.getString("_id"));
        assertEquals(1, db.getCollection("cards").countDocuments(new Document("ownerId", "opt_target")
                .append("question", "相似题 2+2")), "关联同类型题应一并复制");
        assertEquals(0, db.getCollection("cards").countDocuments(new Document("ownerId", "opt_target")
                .append("question", "李四的题")), "未选择的题卡不应被复制");
        // 原账号保留
        assertEquals(3, db.getCollection("cards").countDocuments(new Document("ownerId", OWNER)));
        Document audit = db.getCollection("data_audit_log").find(new Document("event", "data_transferred")
                .append("details.targetAccountId", "opt_target_acc")).first();
        assertNotNull(audit, "缺少 data_transferred 审计");
    }

    /** 后台 data-export 任务支持非学生选择（cardIds）与 fields/privacy 选项。 */
    @Test
    void backgroundExportJobSupportsCardOnlyWithFieldsAndPrivacy() throws Exception {
        Resp created = post("/api/jobs", mapOf("type", "data-export", "payload", mapOf("cardIds", List.of(c1Id),
                "fields", List.of("card.tags"), "privacy", mapOf("anonymizeName", true))));
        assertEquals(202, created.status(), created.text());
        String jobId = json(created).path("data").path("id").asText();
        assertTrue(jobId.startsWith("job_"), jobId);
        JsonNode job = waitForJob(jobId, 90_000);
        assertEquals("succeeded", job.path("status").asText(), job.toString());
        assertEquals("data-export", job.path("type").asText());

        Resp download = get("/api/jobs/" + jobId + "/download");
        assertEquals(200, download.status(), download.text());
        assertTrue(download.contentType().contains("application/zip"), download.contentType());
        assertTrue(download.disposition().contains("cuoti-export-local-"), download.disposition());
        Map<String, byte[]> entries = unzip(download.bytes());
        assertEquals(Set.of("manifest.json", "README.txt", "students.json", "cards.json", "images/card-1-1.png"),
                entries.keySet());
        JsonNode manifest = manifestOf(entries);
        assertFalse(manifest.path("pdfOnly").asBoolean());
        assertTrue(manifest.path("anonymous").asBoolean());
        assertEquals(13, manifest.path("selectedFields").size(), manifest.path("selectedFields").toString());
        JsonNode students = jsonEntry(entries, "students.json");
        assertEquals("匿名学生1", students.at("/0/name").asText());
        JsonNode cards = jsonEntry(entries, "cards.json");
        assertEquals(2, cards.size());
        for (JsonNode card : cards) {
            assertEquals("匿名学生1", card.path("student").asText());
            assertTrue(card.has("body"), "必填内容字段仍在，正文分节应保留");
            assertTrue(card.path("body").asText().contains("匿名学生1"), card.path("body").asText());
            assertFalse(card.path("body").asText().contains("张三"), card.path("body").asText());
            assertFalse(card.has("topic"));
            assertFalse(card.has("source"));
            assertFalse(card.has("status"));
            assertTrue(card.has("point"));
            assertTrue(card.has("tags"));
        }
        Document history = db.getCollection("data_exports").find(new Document("exportId", manifest.path("exportId").asText())).first();
        assertNotNull(history, "后台导出也应写入导出历史");
        assertTrue(history.getString("fileName").startsWith("cuoti-export-local-"));
        JsonNode resultMeta = job.path("result");
        assertEquals(manifest.path("exportId").asText(), resultMeta.path("meta").path("exportId").asText());
        assertEquals(1, resultMeta.path("meta").path("counts").path("students").asInt());
    }

    private JsonNode waitForJob(String id, long timeoutMs) throws InterruptedException {
        long deadline = System.currentTimeMillis() + timeoutMs;
        JsonNode last = null;
        while (System.currentTimeMillis() < deadline) {
            Resp response = get("/api/jobs/" + id);
            assertEquals(200, response.status(), response.text());
            last = json(response).path("data");
            String status = last.path("status").asText();
            if ("succeeded".equals(status) || "failed".equals(status) || "cancelled".equals(status)) return last;
            Thread.sleep(120);
        }
        throw new AssertionError("等待任务完成超时，最后状态：" + (last == null ? "未知" : last.path("status").asText()));
    }
}
