package com.cuoti.web;

import com.cuoti.web.service.PdfService;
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

import java.io.ByteArrayInputStream;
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
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * J4 旧版数据导出页迁移集成测试（真实 MongoDB 临时库 + 临时 CUOTI_HOME）：
 * 按学生导出完整资料包、只选组卷/报告的 PDF-only 包、学生画像导出包、导出/导入历史、导入 PDF 下载与校验错误。
 * 组卷/报告 PDF 由本机 Edge 生成，缺失时跳过对应断言（与 WorkspaceIntegrationTest 一致）。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class TransferExportIntegrationTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final HttpClient HTTP = HttpClient.newHttpClient();
    private static final String MONGO_URI = firstNonBlank(
            System.getenv("CUOTI_TEST_MONGODB_URI"), System.getenv("MONGODB_URI"), "mongodb://127.0.0.1:27017");
    private static final String DB_NAME = "cuoti_java_transfer_test_" + System.currentTimeMillis() + "_"
            + Long.toString(System.nanoTime() & 0xffffff, 16);
    private static final String SECRET = "java-transfer-export-secret";
    private static final Path HOME;
    private static final Path ROOT;

    static {
        try {
            HOME = Files.createTempDirectory("cuoti-java-transfer-");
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
        Assumptions.assumeTrue(mongoAvailable, "MongoDB 不可达，跳过导出/导入集成测试");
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

    private static String enc(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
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

    private JsonNode manifestOf(Map<String, byte[]> entries) {
        byte[] bytes = entries.get("manifest.json");
        assertNotNull(bytes, "导出包缺少 manifest.json");
        try {
            return MAPPER.readTree(bytes);
        } catch (IOException error) {
            throw new IllegalStateException(error);
        }
    }

    @Test
    void studentExportProducesFullPackageAndHistory() throws Exception {
        requireMongo();
        assertEquals(200, get("/api/data/export/catalog").status());
        String studentId = createStudent("导出学生", "七上");
        createCard("导出学生", "1+1=?");

        Resp exported = post("/api/data/export", mapOf("studentIds", List.of(studentId)));
        assertEquals(200, exported.status(), exported.text());
        assertTrue(exported.contentType().contains("application/zip"), exported.contentType());
        String expectedName = "cuoti-export-local-" + LocalDate.now() + ".zip";
        assertTrue(exported.disposition().contains("attachment; filename=\"" + expectedName + "\""), exported.disposition());
        assertEquals("no-store", exported.cacheControl());

        Map<String, byte[]> entries = unzip(exported.bytes());
        for (String name : List.of("manifest.json", "README.txt", "students.json", "cards.json")) {
            assertNotNull(entries.get(name), "缺少 " + name + "，实际条目：" + entries.keySet());
        }
        JsonNode manifest = manifestOf(entries);
        assertEquals("cuoti-export", manifest.path("format").asText());
        assertEquals(2, manifest.path("version").asInt());
        assertFalse(manifest.path("pdfOnly").asBoolean());
        assertEquals(1, manifest.at("/counts/students").asInt());
        assertEquals(1, manifest.at("/counts/cards").asInt());
        assertEquals("local", manifest.at("/sourceAccount/accountId").isNull() ? "local" : "unexpected");
        String exportId = manifest.path("exportId").asText();
        assertTrue(exportId.startsWith("export_"), exportId);

        JsonNode students = MAPPER.readTree(entries.get("students.json"));
        assertEquals(1, students.size());
        assertEquals("导出学生", students.at("/0/name").asText());
        JsonNode cards = MAPPER.readTree(entries.get("cards.json"));
        assertEquals(1, cards.size());
        assertEquals("导出学生", cards.at("/0/student").asText());

        // 导出历史（接口 + data_exports 记录）
        Resp history = get("/api/data/export/history");
        assertEquals(200, history.status(), history.text());
        JsonNode exports = json(history).path("data").path("exports");
        JsonNode record = null;
        for (JsonNode item : exports) {
            if (exportId.equals(item.path("exportId").asText())) record = item;
        }
        assertNotNull(record, "导出历史缺少本次导出：" + exports);
        assertEquals("data", record.path("kind").asText());
        assertEquals(expectedName, record.path("fileName").asText());
        assertEquals(1, record.at("/counts/students").asInt());
        Document stored = db.getCollection("data_exports").find(new Document("exportId", exportId)).first();
        assertNotNull(stored);
        assertEquals("local", stored.getString("ownerId"));
        assertEquals("data", stored.getString("kind"));
    }

    @Test
    void pdfOnlyPackagesForPapersAndReports() throws Exception {
        requireMongo();
        Assumptions.assumeTrue(pdfService.available(), "本机没有 Edge/Chrome，跳过 PDF-only 导出测试");
        createStudent("PDF导出学生", "七上");
        String cardId = createCard("PDF导出学生", "4+4=?");
        Map<String, Object> paperItem = mapOf("id", cardId, "file", cardId + "#frag", "kind", "wrong",
                "topic", "有理数", "point", "加法", "question", "4+4=?", "answer", "8",
                "student", "PDF导出学生", "label", "", "similarity", "");
        Resp paperCreated = post("/api/paper", mapOf("student", "PDF导出学生", "scope", "student",
                "date", "2026-12-30", "title", "", "answerMode", "", "items", List.of(paperItem)));
        assertEquals(200, paperCreated.status(), paperCreated.text());
        String paperId = json(paperCreated).path("data").path("_id").asText();
        assertTrue(paperId.startsWith("paper_"), paperId);

        Resp paperZip = post("/api/data/export", mapOf("paperIds", List.of(paperId)));
        assertEquals(200, paperZip.status(), paperZip.text());
        assertTrue(paperZip.contentType().contains("application/zip"), paperZip.contentType());
        assertTrue(paperZip.disposition().contains("attachment; filename=\"cuoti-export-local-" + LocalDate.now() + ".zip\""),
                paperZip.disposition());
        Map<String, byte[]> paperEntries = unzip(paperZip.bytes());
        assertEquals(Set.of("manifest.json", "papers/paper-1.pdf"), paperEntries.keySet());
        JsonNode paperManifest = manifestOf(paperEntries);
        assertEquals("cuoti-export", paperManifest.path("format").asText());
        assertEquals(2, paperManifest.path("version").asInt());
        assertTrue(paperManifest.path("pdfOnly").asBoolean());
        assertEquals(1, paperManifest.at("/counts/pdfs").asInt());
        assertEquals(1, paperManifest.at("/counts/papers").asInt());
        assertEquals(0, paperManifest.at("/counts/reports").asInt());
        assertEquals("papers/paper-1.pdf", paperManifest.at("/papers/0/file").asText());
        assertEquals("PDF导出学生", paperManifest.at("/papers/0/student").asText());
        assertTrue(paperManifest.at("/papers/0/viewOnly").asBoolean());
        assertTrue(new String(paperEntries.get("papers/paper-1.pdf"), 0, 5, StandardCharsets.US_ASCII).startsWith("%PDF-"));

        Map<String, Object> result = mapOf("title", "阶段学习报告", "summary", "总结",
                "period", mapOf("start", "2026-01-01", "end", "2026-01-31"),
                "metrics", List.of(), "findings", List.of(), "suggestions", List.of(),
                "next_steps", List.of(), "unclear", List.of());
        Resp reportCreated = post("/api/reports/saved", mapOf("student", "PDF导出学生", "result", result,
                "range", "30", "count", 1, "cardIds", List.of(cardId)));
        assertEquals(200, reportCreated.status(), reportCreated.text());
        String reportId = json(reportCreated).path("data").path("_id").asText();
        assertTrue(reportId.startsWith("report_"), reportId);

        Resp reportZip = post("/api/data/export", mapOf("reportIds", List.of(reportId)));
        assertEquals(200, reportZip.status(), reportZip.text());
        Map<String, byte[]> reportEntries = unzip(reportZip.bytes());
        assertEquals(Set.of("manifest.json", "reports/report-1.pdf"), reportEntries.keySet());
        JsonNode reportManifest = manifestOf(reportEntries);
        assertTrue(reportManifest.path("pdfOnly").asBoolean());
        assertEquals(2, reportManifest.path("version").asInt());
        assertEquals(1, reportManifest.at("/counts/pdfs").asInt());
        assertEquals(1, reportManifest.at("/counts/reports").asInt());
        assertEquals(0, reportManifest.at("/counts/papers").asInt());
        assertEquals("reports/report-1.pdf", reportManifest.at("/reports/0/file").asText());
        assertEquals("阶段学习报告", reportManifest.at("/reports/0/title").asText());
        assertTrue(reportManifest.at("/reports/0/viewOnly").asBoolean());
        assertTrue(new String(reportEntries.get("reports/report-1.pdf"), 0, 4, StandardCharsets.US_ASCII).startsWith("%PDF"));

        // 只读导出也写入导出历史
        Resp history = get("/api/data/export/history");
        JsonNode exports = json(history).path("data").path("exports");
        boolean paperRecorded = false;
        boolean reportRecorded = false;
        for (JsonNode item : exports) {
            if (paperManifest.path("exportId").asText().equals(item.path("exportId").asText())) {
                paperRecorded = true;
                assertEquals("data", item.path("kind").asText());
                assertEquals(1, item.at("/counts/pdfs").asInt());
            }
            if (reportManifest.path("exportId").asText().equals(item.path("exportId").asText())) {
                reportRecorded = true;
                assertEquals("data", item.path("kind").asText());
            }
        }
        assertTrue(paperRecorded, "导出历史缺少组卷 PDF 包");
        assertTrue(reportRecorded, "导出历史缺少报告 PDF 包");
    }

    @Test
    void profileExportPackageAndHistory() throws Exception {
        requireMongo();
        String studentId = createStudent("画像导出学生", "八上");
        assertNotNull(studentId);
        Resp created = post("/api/students/profile-analyses", mapOf("student", "画像导出学生",
                "result", mapOf("summary", "思路清晰", "confidence", "high"), "snapshot", mapOf("count", 2)));
        assertEquals(200, created.status(), created.text());
        String profileId = json(created).path("data").path("_id").asText();
        assertTrue(profileId.startsWith("profile_"), profileId);

        Resp exported = post("/api/data/export/profiles", mapOf("profileIds", List.of(profileId)));
        assertEquals(200, exported.status(), exported.text());
        assertTrue(exported.contentType().contains("application/zip"), exported.contentType());
        String expectedName = "cuoti-profiles-local-" + LocalDate.now() + ".zip";
        assertTrue(exported.disposition().contains("attachment; filename=\"" + expectedName + "\""), exported.disposition());
        assertEquals("no-store", exported.cacheControl());

        Map<String, byte[]> entries = unzip(exported.bytes());
        assertEquals(Set.of("manifest.json", "README.txt", "profile-analyses.json"), entries.keySet());
        JsonNode manifest = manifestOf(entries);
        assertEquals("cuoti-profile-export", manifest.path("format").asText());
        assertEquals(1, manifest.path("version").asInt());
        assertEquals(1, manifest.at("/counts/profiles").asInt());
        assertEquals("画像导出学生", manifest.at("/profiles/0/student").asText());
        String exportId = manifest.path("exportId").asText();
        assertTrue(exportId.startsWith("profile_export_"), exportId);

        JsonNode profiles = MAPPER.readTree(entries.get("profile-analyses.json"));
        assertEquals(1, profiles.size());
        assertEquals(profileId, profiles.at("/0/_id").asText());
        assertEquals("画像导出学生", profiles.at("/0/student").asText());
        assertEquals("思路清晰", profiles.at("/0/summary").asText());
        assertFalse(profiles.at("/0").has("ownerId"), "导出包不包含 ownerId");
        String readme = new String(entries.get("README.txt"), StandardCharsets.UTF_8);
        assertTrue(readme.contains("学生画像分析导出"), readme);
        assertTrue(readme.contains("profile-analyses.json"), readme);

        Resp history = get("/api/data/export/history");
        assertEquals(200, history.status(), history.text());
        JsonNode exports = json(history).path("data").path("exports");
        JsonNode record = null;
        for (JsonNode item : exports) {
            if (exportId.equals(item.path("exportId").asText())) record = item;
        }
        assertNotNull(record, "导出历史缺少画像导出记录：" + exports);
        assertEquals("profiles", record.path("kind").asText());
        assertEquals(expectedName, record.path("fileName").asText());
        assertEquals(1, record.at("/counts/profiles").asInt());
        Document stored = db.getCollection("data_exports").find(new Document("exportId", exportId)).first();
        assertNotNull(stored);
        assertEquals("profiles", stored.getString("kind"));
    }

    @Test
    void importedFileDownloadImportHistoryAndValidation() throws Exception {
        requireMongo();
        byte[] pdf = "%PDF-1.4\nfake imported pdf body\n%%EOF".getBytes(StandardCharsets.UTF_8);
        db.getCollection("imported_files").insertOne(new Document("_id", "imp_test_1")
                .append("ownerId", "local").append("name", "导入.pdf").append("data", new Binary(pdf)));

        Resp file = get("/api/imported-files/imp_test_1");
        assertEquals(200, file.status(), file.text());
        assertTrue(file.contentType().contains("application/pdf"), file.contentType());
        assertArrayEquals(pdf, file.bytes());
        assertEquals("no-store", file.cacheControl());
        assertTrue(file.disposition().contains("inline; filename=\"imported.pdf\""), file.disposition());
        assertTrue(file.disposition().contains("filename*=UTF-8''" + enc("导入.pdf")), file.disposition());

        Resp missing = get("/api/imported-files/imp_missing");
        assertEquals(404, missing.status(), missing.text());
        assertEquals("文件不存在", errorOf(missing));

        Resp importHistory = get("/api/data/import/history");
        assertEquals(200, importHistory.status(), importHistory.text());
        JsonNode imports = json(importHistory).path("data").path("imports");
        assertTrue(imports.isArray(), importHistory.text());
        assertEquals(0, imports.size(), imports.toString());

        // 空选择 / 尚未迁移的选项给明确中文错误
        Resp empty = post("/api/data/export", mapOf());
        assertEquals(400, empty.status(), empty.text());
        assertEquals("请至少选择一名学生、一道错题、一份组卷或一份报告", errorOf(empty));

        Resp emptyProfile = post("/api/data/export/profiles", mapOf("profileIds", List.of()));
        assertEquals(400, emptyProfile.status(), emptyProfile.text());
        assertEquals("请至少选择一份学生画像分析", errorOf(emptyProfile));

        Resp cardOnly = post("/api/data/export", mapOf("cardIds", List.of("card_1")));
        assertEquals(400, cardOnly.status(), cardOnly.text());
        assertTrue(errorOf(cardOnly).contains("暂不支持按题目导出"), errorOf(cardOnly));

        Resp customFields = post("/api/data/export", mapOf("studentIds", List.of("s1"),
                "fields", List.of("question", "answer")));
        assertEquals(400, customFields.status(), customFields.text());
        assertTrue(errorOf(customFields).contains("暂不支持自定义导出字段"), errorOf(customFields));

        Resp privacy = post("/api/data/export", mapOf("studentIds", List.of("s1"),
                "privacy", mapOf("anonymizeName", true)));
        assertEquals(400, privacy.status(), privacy.text());
        assertTrue(errorOf(privacy).contains("暂不支持匿名或隐藏字段"), errorOf(privacy));

        Resp mixed = post("/api/data/export", mapOf("studentIds", List.of("s1"), "paperIds", List.of("p1")));
        assertEquals(400, mixed.status(), mixed.text());
        assertTrue(errorOf(mixed).contains("暂不支持同时按学生与其他范围混合选择"), errorOf(mixed));
    }
}
