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
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.io.ByteArrayOutputStream;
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
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * J4 收尾：数据导入还原（预览 / 确认导入 / 直接导入 / 直接复制给账号）集成测试。
 * 真实 MongoDB 临时库 + 临时 CUOTI_HOME；完整资料包导入需要本机 Edge 生成组卷与报告 PDF，缺失时跳过该用例。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class TransferImportIntegrationTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final HttpClient HTTP = HttpClient.newHttpClient();
    private static final String MONGO_URI = firstNonBlank(
            System.getenv("CUOTI_TEST_MONGODB_URI"), System.getenv("MONGODB_URI"), "mongodb://127.0.0.1:27017");
    private static final String DB_NAME = "cuoti_java_import_test_" + System.currentTimeMillis() + "_"
            + Long.toString(System.nanoTime() & 0xffffff, 16);
    private static final String SECRET = "java-transfer-import-secret";
    private static final Path HOME;
    private static final Path ROOT;

    static {
        try {
            HOME = Files.createTempDirectory("cuoti-java-import-");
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
    private TransferImportService imports;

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
        Assumptions.assumeTrue(mongoAvailable, "MongoDB 不可达，跳过导入集成测试");
    }

    private Resp request(String method, String path, Object body, byte[] rawBody, String rawContentType) {
        try {
            HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path));
            if (rawBody != null) {
                builder.header("Content-Type", rawContentType);
                builder.method(method, HttpRequest.BodyPublishers.ofByteArray(rawBody));
            } else if (body != null) {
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
        return request("GET", path, null, null, null);
    }

    private Resp post(String path, Object body) {
        return request("POST", path, body, null, null);
    }

    private Resp postRaw(String path, byte[] body, String contentType) {
        return request("POST", path, null, body, contentType);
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

    private static byte[] zipOf(Map<String, String> entries) {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (ZipOutputStream zip = new ZipOutputStream(out)) {
                for (Map.Entry<String, String> entry : entries.entrySet()) {
                    zip.putNextEntry(new ZipEntry(entry.getKey()));
                    zip.write(entry.getValue().getBytes(StandardCharsets.UTF_8));
                    zip.closeEntry();
                }
            }
            return out.toByteArray();
        } catch (IOException error) {
            throw new IllegalStateException(error);
        }
    }

    private String createStudent(String name, String grade) {
        Resp response = post("/api/students", mapOf("name", name, "grade", grade));
        assertEquals(200, response.status(), response.text());
        Document stored = db.getCollection("students").find(new Document("name", name)).first();
        assertNotNull(stored);
        return stored.getString("_id");
    }

    private String createCard(String student, String question) {
        Resp response = post("/api/cards", mapOf("student", student, "question", question,
                "correctAnswer", "2", "myAnswer", "3", "analysis", "直接相加", "topic", "有理数",
                "point", "有理数加法", "cause", "粗心", "difficulty", "易", "tags", List.of("计算")));
        assertEquals(200, response.status(), response.text());
        return json(response).at("/data/path").asText();
    }

    @Test
    void rejectsInvalidPackagesAndRequiresSuperAdminForTransfer() {
        requireMongo();
        Resp noBody = postRaw("/api/data/import/preview", new byte[0], "application/zip");
        assertEquals(400, noBody.status(), noBody.text());
        assertEquals("请选择要导入的数据包", errorOf(noBody));

        Resp garbage = postRaw("/api/data/import/preview", "not a zip".getBytes(StandardCharsets.UTF_8), "application/zip");
        assertEquals(400, garbage.status(), garbage.text());
        assertTrue(errorOf(garbage).contains("不是有效的导出包"), errorOf(garbage));

        Resp noManifest = postRaw("/api/data/import/preview",
                zipOf(Map.of("README.txt", "hello")), "application/zip");
        assertEquals(400, noManifest.status(), noManifest.text());
        assertEquals("导出包缺少 manifest.json", errorOf(noManifest));

        Resp badManifest = postRaw("/api/data/import/preview",
                zipOf(Map.of("manifest.json", "{not json")), "application/zip");
        assertEquals(400, badManifest.status(), badManifest.text());
        assertEquals("导出包 manifest.json 格式无效", errorOf(badManifest));

        Resp unsupported = postRaw("/api/data/import/preview",
                zipOf(Map.of("manifest.json", "{\"format\":\"other\",\"version\":9}")), "application/zip");
        assertEquals(400, unsupported.status(), unsupported.text());
        assertEquals("不支持的导出包格式", errorOf(unsupported));

        Resp noStudents = postRaw("/api/data/import",
                zipOf(Map.of("manifest.json", "{\"format\":\"cuoti-export\",\"version\":2}",
                        "students.json", "[{\"name\":\"没有导出编号\"}]")), "application/zip");
        assertEquals(400, noStudents.status(), noStudents.text());
        assertEquals("导出包缺少导出编号", errorOf(noStudents));

        Resp emptyDirect = postRaw("/api/data/import", new byte[0], "application/zip");
        assertEquals(400, emptyDirect.status(), emptyDirect.text());
        assertEquals("请选择要导入的数据包", errorOf(emptyDirect));

        Resp expired = post("/api/data/import/confirm", mapOf("token", "missing-token", "selection", mapOf()));
        assertEquals(400, expired.status(), expired.text());
        assertEquals("导入预览已过期，请重新选择文件", errorOf(expired));

        Resp forbidden = post("/api/data/transfer", mapOf("targetUserId", "someone", "cardIds", List.of("c1")));
        assertEquals(403, forbidden.status(), forbidden.text());
        assertEquals("只有超级管理员可以直接把数据复制给账号", errorOf(forbidden));
    }

    @Test
    void previewConfirmRoundTripRemapsIdsAndRenamesStudents() throws Exception {
        requireMongo();
        Assumptions.assumeTrue(pdfService.available(), "本机没有 Edge/Chrome，跳过完整资料包导入测试");
        createStudent("导入学生", "七上");
        String cardId = createCard("导入学生", "1+1=?");
        Map<String, Object> paperItem = mapOf("id", cardId, "file", cardId + "#frag", "kind", "wrong",
                "topic", "有理数", "point", "加法", "question", "1+1=?", "answer", "2",
                "student", "导入学生", "label", "", "similarity", "");
        Resp paperCreated = post("/api/paper", mapOf("student", "导入学生", "scope", "student",
                "date", "2026-12-30", "title", "", "answerMode", "", "items", List.of(paperItem)));
        assertEquals(200, paperCreated.status(), paperCreated.text());
        String paperId = json(paperCreated).path("data").path("_id").asText();
        Resp recorded = post("/api/paper/result", mapOf("path", paperId,
                "results", List.of(mapOf("id", cardId, "correct", false, "cause", "计算错误"))));
        assertEquals(200, recorded.status(), recorded.text());
        Map<String, Object> result = mapOf("title", "阶段学习报告", "summary", "总结",
                "period", mapOf("start", "2026-01-01", "end", "2026-01-31"),
                "metrics", List.of(), "findings", List.of(), "suggestions", List.of(),
                "next_steps", List.of(), "unclear", List.of());
        Resp reportCreated = post("/api/reports/saved", mapOf("student", "导入学生", "result", result,
                "range", "30", "count", 1, "cardIds", List.of(cardId)));
        assertEquals(200, reportCreated.status(), reportCreated.text());
        Resp profileCreated = post("/api/students/profile-analyses", mapOf("student", "导入学生",
                "result", mapOf("summary", "画像总结", "confidence", "medium"), "snapshot", mapOf("count", 1)));
        assertEquals(200, profileCreated.status(), profileCreated.text());
        byte[] importedPdf = "%PDF-1.4\nroundtrip imported file\n%%EOF".getBytes(StandardCharsets.UTF_8);
        db.getCollection("imported_files").insertOne(new Document("_id", "imp_roundtrip")
                .append("ownerId", "local").append("student", "导入学生").append("kind", "imported_file")
                .append("title", "导入文件").append("name", "导入.pdf").append("createdAt", new java.util.Date())
                .append("data", new Binary(importedPdf)));

        // 导出完整资料包
        String studentId = db.getCollection("students").find(new Document("name", "导入学生")).first().getString("_id");
        Resp realExport = post("/api/data/export", mapOf("studentIds", List.of(studentId)));
        assertEquals(200, realExport.status(), realExport.text());

        Resp preview = postRaw("/api/data/import/preview", realExport.bytes(), "application/zip");
        assertEquals(200, preview.status(), preview.text());
        JsonNode data = json(preview).path("data");
        String token = data.path("token").asText();
        String exportId = data.path("exportId").asText();
        assertFalse(token.isEmpty(), "预览没有返回 token");
        assertTrue(exportId.startsWith("export_"), exportId);
        assertEquals(1, data.path("students").size(), data.path("students").toString());
        JsonNode previewStudent = data.at("/students/0");
        assertEquals("导入学生", previewStudent.path("name").asText());
        assertEquals("七上", previewStudent.path("grade").asText());
        assertEquals(1, previewStudent.path("cardCount").asInt());
        assertEquals(1, previewStudent.path("wrongCardCount").asInt());
        assertEquals(1, previewStudent.path("paperCount").asInt());
        assertEquals(1, previewStudent.path("reportCount").asInt());
        assertEquals(1, previewStudent.path("profileCount").asInt());
        assertEquals(1, previewStudent.path("importedFileCount").asInt());
        assertEquals(1, data.path("cards").size());
        JsonNode previewCard = data.at("/cards/0");
        assertEquals("wrong", previewCard.path("type").asText());
        assertEquals("导入学生", previewCard.path("student").asText());
        assertTrue(previewCard.path("preview").asText().contains("1+1=?"), previewCard.toString());
        // 导入预览详情：题面、组卷题目与报告摘要供导入前核对
        assertTrue(previewCard.path("questionDetail").asText().contains("1+1=?"), previewCard.toString());
        assertEquals(1, data.at("/papers/0/items").size(), data.at("/papers/0").toString());
        assertEquals("1+1=?", data.at("/papers/0/items/0/question").asText());
        assertEquals("总结", data.at("/reports/0/summary").asText());
        assertEquals(1, data.path("papers").size());
        assertEquals(1, data.path("reports").size());
        assertEquals(1, data.path("importedFiles").size());
        assertEquals(1, data.at("/counts/students").asInt());
        assertTrue(data.path("pdfs").size() >= 2, "预览应列出组卷与报告 PDF：" + data.path("pdfs"));

        List<String> pdfIds = new ArrayList<>();
        for (JsonNode pdf : data.path("pdfs")) pdfIds.add(pdf.path("id").asText());
        Map<String, Object> selection = mapOf(
                "studentIds", List.of(previewStudent.path("id").asText()),
                "cardIds", List.of(previewCard.path("id").asText()),
                "paperIds", List.of(data.at("/papers/0/id").asText()),
                "reportIds", List.of(data.at("/reports/0/id").asText()),
                "documentIds", List.of(),
                "importedFileIds", List.of(data.at("/importedFiles/0/id").asText()),
                "pdfFiles", pdfIds);
        Resp confirmed = post("/api/data/import/confirm", mapOf("token", token, "selection", selection,
                "fileName", "导入包.zip"));
        assertEquals(200, confirmed.status(), confirmed.text());
        JsonNode resultData = json(confirmed).path("data");
        assertEquals(exportId, resultData.path("exportId").asText());
        assertEquals(1, resultData.at("/counts/students").asInt());
        assertEquals(1, resultData.at("/counts/cards").asInt());
        assertEquals(1, resultData.at("/counts/profiles").asInt());
        assertEquals(1, resultData.at("/counts/papers").asInt());
        assertEquals(1, resultData.at("/counts/reports").asInt());
        assertEquals(1, resultData.at("/counts/paperRecords").asInt());
        assertEquals(1, resultData.at("/counts/reportRecords").asInt());
        assertEquals(1, resultData.at("/counts/importedFiles").asInt());
        assertEquals(1, resultData.at("/counts/pdfs").asInt());
        assertEquals(0, resultData.at("/counts/documents").asInt());
        assertEquals(0, resultData.path("skippedCards").size());
        assertEquals(1, resultData.path("renamedStudents").size(), resultData.toString());
        assertEquals("导入学生", resultData.at("/renamedStudents/0/from").asText());
        assertEquals("导入学生（导入）", resultData.at("/renamedStudents/0/to").asText());

        // 学生：新增副本 + importedFrom，原学生保留
        Document importedStudent = db.getCollection("students").find(new Document("name", "导入学生（导入）")).first();
        assertNotNull(importedStudent, "导入学生未改名/未写入");
        String newStudentId = importedStudent.getString("_id");
        assertTrue(newStudentId.startsWith("import_student_"), newStudentId);
        assertEquals("local", importedStudent.getString("ownerId"));
        assertEquals("七上", importedStudent.getString("grade"));
        Document studentFrom = importedStudent.get("importedFrom", Document.class);
        assertEquals(exportId, studentFrom.getString("exportId"));
        assertEquals("导入学生", studentFrom.getString("originalName"));
        assertNotNull(db.getCollection("students").find(new Document("_id", studentId)).first(), "原学生不应被改动");

        // 题卡：新 _id、relPath 同步、关联学生改名、去掉导出标记
        Document importedCard = db.getCollection("cards").find(new Document("student", "导入学生（导入）")).first();
        assertNotNull(importedCard);
        String newCardId = importedCard.getString("_id");
        assertTrue(newCardId.startsWith("import_card_"), newCardId);
        assertEquals(newCardId, importedCard.getString("relPath"));
        assertEquals("local", importedCard.getString("ownerId"));
        assertFalse(importedCard.containsKey("sourceId"));
        assertFalse(importedCard.containsKey("studentExportId"));
        assertFalse(importedCard.containsKey("exportId"));
        assertEquals(cardId, importedCard.get("importedFrom", Document.class).getString("sourceCardId"));

        // 画像：新 _id、路径与姓名更新、去掉导出标记
        Document importedProfile = db.getCollection("documents").find(new Document("type", "学生画像分析")
                .append("student", "导入学生（导入）")).first();
        assertNotNull(importedProfile);
        String newProfileId = importedProfile.getString("_id");
        assertTrue(newProfileId.startsWith("import_profile_"), newProfileId);
        assertEquals("导入学生（导入）/画像分析/" + newProfileId, importedProfile.getString("path"));
        assertFalse(importedProfile.containsKey("profileExportId"));
        assertFalse(importedProfile.containsKey("exportId"));
        assertNotNull(importedProfile.get("importedFrom", Document.class).getString("sourceProfileId"));

        // 组卷：新 _id/path、条目的题卡 id 与 file 指向新题卡、结果 id 重映射
        Document importedPaper = db.getCollection("papers")
                .find(new Document("_id", new Document("$regex", "^import_paper_"))).first();
        assertNotNull(importedPaper);
        String newPaperId = importedPaper.getString("_id");
        assertEquals(newPaperId, importedPaper.getString("path"));
        assertEquals("local", importedPaper.getString("ownerId"));
        assertEquals("导入学生（导入）", importedPaper.getString("student"));
        Document importedItem = importedPaper.getList("items", Document.class).get(0);
        assertEquals(newCardId, importedItem.getString("id"));
        assertEquals(newCardId, importedItem.getString("file"));
        assertEquals("导入学生（导入）", importedItem.getString("student"));
        Document importedResult = importedPaper.getList("results", Document.class).get(0);
        assertEquals(newCardId, importedResult.getString("id"));

        // 报告：cardIds 指向新题卡、学生改名、路径更新
        Document importedReport = db.getCollection("documents")
                .find(new Document("_id", new Document("$regex", "^import_report_"))).first();
        assertNotNull(importedReport);
        String newReportId = importedReport.getString("_id");
        assertEquals("导入学生（导入）", importedReport.getString("student"));
        assertEquals("local", importedReport.getString("ownerId"));
        assertEquals("导入学生（导入）/学习报告/" + newReportId, importedReport.getString("path"));
        assertEquals(newCardId, importedReport.getList("cardIds", String.class).get(0));

        // 导入 PDF：原始 imported-files.json 记录的字节恢复，companion PDF 不再重复落库
        Document importedFile = db.getCollection("imported_files")
                .find(new Document("_id", new Document("$regex", "^import_file_"))).first();
        assertNotNull(importedFile);
        assertEquals("local", importedFile.getString("ownerId"));
        assertEquals("导入学生（导入）", importedFile.getString("student"));
        assertEquals("导入文件", importedFile.getString("title"));
        assertArrayEquals(importedPdf, importedFile.get("data", Binary.class).getData());
        assertEquals(1L, db.getCollection("imported_files").countDocuments(new Document("_id",
                new Document("$regex", "^import_file_"))));

        // 导入记录、审计与历史接口
        Document importRecord = db.getCollection("data_imports").find(new Document("exportId", exportId)
                .append("ownerId", "local")).first();
        assertNotNull(importRecord);
        assertEquals("导入包.zip", importRecord.getString("fileName"));
        Document counts = importRecord.get("counts", Document.class);
        assertEquals(1, counts.getInteger("students"));
        assertEquals(1, counts.getInteger("cards"));
        assertEquals(1, counts.getInteger("profiles"));
        assertEquals(1, counts.getInteger("papers"));
        assertEquals(1, counts.getInteger("reports"));
        assertEquals(1, counts.getInteger("importedFiles"));
        Document audit = db.getCollection("data_audit_log").find(new Document("event", "data_imported")
                .append("details.exportId", exportId)).first();
        assertNotNull(audit, "缺少 data_imported 审计记录");

        Resp history = get("/api/data/import/history");
        assertEquals(200, history.status(), history.text());
        JsonNode historyImport = null;
        for (JsonNode item : json(history).path("data").path("imports")) {
            if (exportId.equals(item.path("exportId").asText())) historyImport = item;
        }
        assertNotNull(historyImport, "导入历史缺少本次导入");
        assertEquals("导入包.zip", historyImport.path("fileName").asText());
        assertEquals(1, historyImport.at("/counts/students").asInt());
        assertEquals(1, historyImport.path("renamedStudents").size());

        // 同一个 token 不能重复确认；同一个导出包不能重复导入当前账号
        Resp confirmAgain = post("/api/data/import/confirm", mapOf("token", token,
                "selection", selection, "fileName", "导入包.zip"));
        assertEquals(400, confirmAgain.status(), confirmAgain.text());
        assertEquals("导入预览已过期，请重新选择文件", errorOf(confirmAgain));
        Resp duplicate = postRaw("/api/data/import", realExport.bytes(), "application/zip");
        assertEquals(400, duplicate.status(), duplicate.text());
        assertEquals("这个数据包已经导入过当前账号", errorOf(duplicate));
    }

    @Test
    void directTransferRequiresActiveTargetAndCopiesData() {
        requireMongo();
        String studentId = createStudent("转移学生", "八上");
        createCard("转移学生", "2+2=?");
        db.getCollection("users").insertOne(new Document("id", "user_target").append("accountId", "acc_target")
                .append("displayName", "目标账号").append("status", "active"));
        db.getCollection("users").insertOne(new Document("id", "user_self").append("accountId", "acc_self")
                .append("displayName", "自己").append("status", "active"));
        Map<String, Object> actor = mapOf("id", "local", "role", "super_admin", "accountId", null, "displayName", "本地管理员");

        Map<String, Object> result = imports.transferToAccount("local",
                mapOf("studentIds", List.of(studentId)), "user_target", actor);
        assertEquals("acc_target", result.get("targetAccountId"));
        assertEquals("目标账号", result.get("targetDisplayName"));
        @SuppressWarnings("unchecked")
        Map<String, Object> counts = (Map<String, Object>) result.get("counts");
        assertEquals(1, counts.get("students"));
        assertEquals(1, counts.get("cards"));

        Document targetStudent = db.getCollection("students").find(new Document("ownerId", "user_target")).first();
        assertNotNull(targetStudent, "目标账号没有收到学生");
        assertEquals("转移学生", targetStudent.getString("name"));
        assertTrue(targetStudent.getString("_id").startsWith("import_student_"));
        Document targetCard = db.getCollection("cards").find(new Document("ownerId", "user_target")).first();
        assertNotNull(targetCard, "目标账号没有收到题卡");
        assertEquals("转移学生", targetCard.getString("student"));
        assertTrue(targetCard.getString("_id").startsWith("import_card_"));
        // 原账号数据保留
        assertNotNull(db.getCollection("students").find(new Document("ownerId", "local")
                .append("name", "转移学生")).first());
        Document importRecord = db.getCollection("data_imports").find(new Document("ownerId", "user_target")).first();
        assertNotNull(importRecord, "目标账号缺少导入记录");
        Document audit = db.getCollection("data_audit_log").find(new Document("event", "data_transferred")).first();
        assertNotNull(audit, "缺少 data_transferred 审计记录");
        assertEquals("acc_target", audit.get("details", Document.class).getString("targetAccountId"));

        IllegalArgumentException missingTarget = assertThrows(IllegalArgumentException.class,
                () -> imports.transferToAccount("local", mapOf("studentIds", List.of(studentId)), "missing", actor));
        assertEquals("目标账号不存在或不是已启用状态", missingTarget.getMessage());

        db.getCollection("users").updateOne(new Document("id", "user_target"),
                new Document("$set", new Document("status", "disabled")));
        IllegalArgumentException disabledTarget = assertThrows(IllegalArgumentException.class,
                () -> imports.transferToAccount("local", mapOf("studentIds", List.of(studentId)), "user_target", actor));
        assertEquals("目标账号不存在或不是已启用状态", disabledTarget.getMessage());

        IllegalArgumentException self = assertThrows(IllegalArgumentException.class,
                () -> imports.transferToAccount("user_self", mapOf("studentIds", List.of(studentId)), "user_self", actor));
        assertEquals("不能把数据复制给自己", self.getMessage());
        assertNull(db.getCollection("students").find(new Document("ownerId", "user_self")).first());
    }
}
