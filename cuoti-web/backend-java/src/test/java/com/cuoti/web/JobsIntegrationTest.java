package com.cuoti.web;

import com.cuoti.web.service.JobOutput;
import com.cuoti.web.service.JobQueueService;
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
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.Base64;
import java.util.Comparator;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 后台任务（J2-Jobs）集成测试：真实 MongoDB 临时库 + 临时 CUOTI_HOME + 真实 Edge 无头打印。
 * 覆盖：/api/jobs 全套接口、PDF 任务、data-export 任务（下载并校验 ZIP 结构/清单/图片/PDF/历史/审计）、
 * 取消/重试/失败脱敏、跨 owner 隔离。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class JobsIntegrationTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final String MONGO_URI = firstNonBlank(
            System.getenv("CUOTI_TEST_MONGODB_URI"), System.getenv("MONGODB_URI"), "mongodb://127.0.0.1:27017");
    private static final String DB_NAME = "cuoti_java_jobs_test_" + System.currentTimeMillis() + "_"
            + Long.toString(System.nanoTime() & 0xffffff, 16);
    private static final String OWNER = "local";
    private static final String SECRET = "java-jobs-test-secret";
    private static final String STUDENT_ID = OWNER + ":测试学生甲";
    private static final byte[] IMAGE_BYTES = new byte[]{1, 2, 3, 4, 5, 6, 7, 8};
    private static final byte[] IMPORTED_PDF = "%PDF-1.4\n% imported test file\n".getBytes(StandardCharsets.UTF_8);
    private static final Path HOME = createHome();

    @Autowired
    private TestRestTemplate rest;

    @Autowired
    private JobQueueService queue;

    @Autowired
    private PdfService pdfService;

    private final CountDownLatch holdLatch = new CountDownLatch(1);
    private MongoClient rawClient;
    private boolean mongoAvailable = true;

    private static String firstNonBlank(String... values) {
        for (String value : values) {
            if (value != null && !value.isBlank()) return value;
        }
        return "";
    }

    private static Path createHome() {
        try {
            Path dir = Files.createTempDirectory("cuoti-java-jobs-");
            String root = dir.resolve("library").toString().replace("\\", "\\\\");
            Files.writeString(dir.resolve("config.json"), "{\"root\":\"" + root + "\"}");
            return dir;
        } catch (IOException error) {
            throw new IllegalStateException(error);
        }
    }

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("cuoti.mongo-uri", () -> MONGO_URI);
        registry.add("cuoti.mongo-db", () -> DB_NAME);
        registry.add("cuoti.home", HOME::toString);
        registry.add("cuoti.password", () -> "");
        registry.add("cuoti.session-secret", () -> SECRET);
        registry.add("cuoti.public-dir", () -> Path.of("../public").toAbsolutePath().normalize().toString());
        registry.add("cuoti.job-concurrency", () -> "2");
        registry.add("cuoti.job-poll-ms", () -> "100");
        registry.add("cuoti.pdf-concurrency", () -> "2");
    }

    @BeforeAll
    void setUp() {
        try {
            rawClient = MongoClients.create(MONGO_URI);
            rawClient.getDatabase(DB_NAME).runCommand(new Document("ping", 1));
        } catch (Exception error) {
            mongoAvailable = false;
            return;
        }
        MongoDatabase db = rawClient.getDatabase(DB_NAME);
        db.drop();

        // 测试专用处理器：一个阻塞用于构造排队/取消场景，一个始终失败用于重试与错误脱敏
        queue.registerHandler("test-hold", context -> {
            holdLatch.await(15, TimeUnit.SECONDS);
            return new JobOutput("held".getBytes(StandardCharsets.UTF_8), "held.txt", "text/plain", null);
        });
        queue.registerHandler("test-fail", context -> {
            throw new IllegalStateException("boom sk-secret-123 Bearer abc.def");
        });

        Date seedTime = new Date(1_800_000_000_000L);
        db.getCollection("students").insertMany(List.of(
                new Document("_id", STUDENT_ID).append("ownerId", OWNER).append("name", "测试学生甲")
                        .append("grade", "七上").append("group", "一班").append("class_name", "一班")
                        .append("created_at", "2026-01-01T00:00:00.000Z"),
                new Document("_id", OWNER + ":测试学生乙").append("ownerId", OWNER).append("name", "测试学生乙")
                        .append("grade", "八下").append("group", "").append("created_at", "2026-01-02T00:00:00.000Z")
        ));
        db.getCollection("cards").insertMany(List.of(
                new Document("_id", "card_1").append("ownerId", OWNER).append("relPath", "card_1")
                        .append("type", "wrong").append("student", "测试学生甲").append("grade", "七上")
                        .append("date", "2026-01-02").append("topic", "有理数").append("point", "加法")
                        .append("cause", "粗心").append("status", "已分析").append("difficulty", "易")
                        .append("question", "1+1=?").append("answer", "2").append("myAnswer", "3")
                        .append("analysis", "直接相加").append("body", "## 原题\n\n1+1=?")
                        .append("images", List.of(new Document("path",
                                "data:image/png;base64," + Base64.getEncoder().encodeToString(IMAGE_BYTES))
                                .append("role", "question")))
                        .append("meta", new Document("student", "测试学生甲").append("grade", "七上")),
                new Document("_id", "similar_1").append("ownerId", OWNER).append("relPath", "similar_1")
                        .append("type", "similar").append("student", "").append("date", "2026-01-02")
                        .append("question", "2+2=?").append("answer", "4").append("body", "## 原题\n\n2+2=?")
                        .append("relatedWrongIds", List.of("card_1")),
                new Document("_id", "card_other").append("ownerId", OWNER).append("relPath", "card_other")
                        .append("type", "wrong").append("student", "测试学生乙").append("date", "2026-01-02")
                        .append("question", "别人的题").append("answer", "1").append("body", "## 原题\n\n别人的题")
        ));
        db.getCollection("papers").insertOne(
                new Document("_id", "paper_1").append("ownerId", OWNER).append("title", "错题重组卷")
                        .append("student", "测试学生甲").append("date", "2026-01-03")
                        .append("items", List.of(new Document("id", "card_1").append("student", "测试学生甲")
                                .append("topic", "有理数").append("point", "加法")
                                .append("question", "1+1=?").append("answer", "2")))
                        .append("createdAt", seedTime).append("updatedAt", seedTime));
        db.getCollection("documents").insertMany(List.of(
                new Document("_id", "report_1").append("ownerId", OWNER).append("type", "学习报告")
                        .append("kind", "learning_report").append("student", "测试学生甲").append("title", "学习报告")
                        .append("cardIds", List.of("card_1"))
                        .append("data", new Document("title", "阶段学习报告")
                                .append("period", new Document("start", "2026-01-01").append("end", "2026-01-31"))
                                .append("metrics", List.of(new Document("label", "错题数").append("value", "1")))
                                .append("findings", List.of(new Document("title", "计算粗心")
                                        .append("detail", "抄错符号").append("evidence", List.of("1+1=3"))))
                                .append("suggestions", List.of("多练习"))
                                .append("next_steps", List.of("每日 5 题"))
                                .append("unclear", List.of()))
                        .append("createdAt", seedTime).append("updatedAt", seedTime),
                new Document("_id", "profile_1").append("ownerId", OWNER).append("type", "学生画像分析")
                        .append("kind", "student_profile_analysis").append("student", "测试学生甲")
                        .append("title", "画像").append("summary", "计算需加强").append("confidence", "高")
                        .append("createdAt", seedTime).append("updatedAt", seedTime),
                new Document("_id", "doc_1").append("ownerId", OWNER).append("type", "学情周报")
                        .append("kind", "weekly_report").append("student", "测试学生甲").append("title", "周报")
                        .append("createdAt", seedTime).append("updatedAt", seedTime)
        ));
        db.getCollection("imported_files").insertOne(
                new Document("_id", "import_1").append("ownerId", OWNER).append("student", "测试学生甲")
                        .append("title", "导入 PDF").append("name", "导入.pdf").append("kind", "paper_pdf")
                        .append("date", "2026-01-04").append("createdAt", seedTime)
                        .append("data", new Binary(IMPORTED_PDF))
                        .append("importedFrom", new Document("exportId", "old_export")));
    }

    @AfterAll
    void tearDown() {
        holdLatch.countDown();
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
        Assumptions.assumeTrue(mongoAvailable, "MongoDB 不可达，跳过 Java 后台任务集成测试");
    }

    private JsonNode json(ResponseEntity<String> response) {
        try {
            return MAPPER.readTree(response.getBody() == null ? "{}" : response.getBody());
        } catch (IOException error) {
            throw new IllegalStateException(error);
        }
    }

    private ResponseEntity<String> post(String path, Object body) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        return rest.exchange(path, HttpMethod.POST, new HttpEntity<>(body, headers), String.class);
    }

    private ResponseEntity<String> postEmpty(String path) {
        return rest.exchange(path, HttpMethod.POST, new HttpEntity<>(new HttpHeaders()), String.class);
    }

    private JsonNode waitForJob(String id, long timeoutMs) throws InterruptedException {
        long deadline = System.currentTimeMillis() + timeoutMs;
        JsonNode last = null;
        while (System.currentTimeMillis() < deadline) {
            ResponseEntity<String> response = rest.getForEntity("/api/jobs/" + id, String.class);
            assertEquals(HttpStatus.OK, response.getStatusCode(), String.valueOf(response.getBody()));
            last = json(response).path("data");
            String status = last.path("status").asText();
            if ("succeeded".equals(status) || "failed".equals(status) || "cancelled".equals(status)) {
                return last;
            }
            Thread.sleep(120);
        }
        throw new AssertionError("等待任务完成超时，最后状态：" + (last == null ? "未知" : last.path("status").asText()));
    }

    private JsonNode waitForStatus(String id, String expected, long timeoutMs) throws InterruptedException {
        long deadline = System.currentTimeMillis() + timeoutMs;
        JsonNode last = null;
        while (System.currentTimeMillis() < deadline) {
            ResponseEntity<String> response = rest.getForEntity("/api/jobs/" + id, String.class);
            assertEquals(HttpStatus.OK, response.getStatusCode(), String.valueOf(response.getBody()));
            last = json(response).path("data");
            if (expected.equals(last.path("status").asText())) return last;
            Thread.sleep(80);
        }
        throw new AssertionError("等待任务状态 " + expected + " 超时，最后状态："
                + (last == null ? "未知" : last.path("status").asText()));
    }

    private Map<String, byte[]> unzip(byte[] bytes) throws IOException {
        Map<String, byte[]> entries = new LinkedHashMap<>();
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(bytes), StandardCharsets.UTF_8)) {
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                entries.put(entry.getName(), zip.readAllBytes());
            }
        }
        return entries;
    }

    private JsonNode parse(byte[] jsonBytes) throws IOException {
        return MAPPER.readTree(jsonBytes);
    }

    @Test
    void healthReportsQueueReady() {
        requireMongo();
        ResponseEntity<String> response = rest.getForEntity("/api/health", String.class);
        assertEquals(HttpStatus.OK, response.getStatusCode());
        JsonNode body = json(response);
        assertTrue(body.path("ok").asBoolean());
        assertTrue(body.at("/data/mongoReady").asBoolean());
        assertTrue(body.at("/data/jobQueueReady").asBoolean(), "队列启动后健康检查应显示 jobQueueReady=true");
        assertEquals("ok", body.at("/data/status").asText());
    }

    @Test
    void validationErrorsMatchNodeMessages() {
        requireMongo();
        // 未知类型 / 缺少 payload / 空 HTML / 没有选择
        assertEquals(HttpStatus.BAD_REQUEST, post("/api/jobs", Map.of()).getStatusCode());
        assertEquals("不支持的后台任务类型", json(post("/api/jobs", Map.of())).path("error").asText());
        assertEquals(HttpStatus.BAD_REQUEST,
                post("/api/jobs", Map.of("type", "unknown", "payload", Map.of())).getStatusCode());
        ResponseEntity<String> pdfNoPayload = post("/api/jobs", Map.of("type", "pdf"));
        assertEquals(HttpStatus.BAD_REQUEST, pdfNoPayload.getStatusCode());
        assertEquals("PDF 任务缺少 payload", json(pdfNoPayload).path("error").asText());
        ResponseEntity<String> pdfNoHtml = post("/api/jobs", Map.of("type", "pdf", "payload", Map.of()));
        assertEquals(HttpStatus.BAD_REQUEST, pdfNoHtml.getStatusCode());
        assertEquals("PDF 任务缺少 HTML 内容", json(pdfNoHtml).path("error").asText());
        ResponseEntity<String> exportEmpty = post("/api/jobs", Map.of("type", "data-export", "payload", Map.of()));
        assertEquals(HttpStatus.BAD_REQUEST, exportEmpty.getStatusCode());
        assertEquals("请至少选择一名学生、一道错题、一份组卷或一份报告", json(exportEmpty).path("error").asText());

        // Java 版暂未支持的数据导出选项在提交时明确拒绝
        ResponseEntity<String> exportCardOnly = post("/api/jobs", Map.of("type", "data-export",
                "payload", Map.of("studentIds", List.of(), "cardIds", List.of("card_1"))));
        assertEquals(HttpStatus.BAD_REQUEST, exportCardOnly.getStatusCode());
        assertTrue(json(exportCardOnly).path("error").asText().contains("只支持按学生导出"));
        ResponseEntity<String> exportFields = post("/api/jobs", Map.of("type", "data-export",
                "payload", Map.of("studentIds", List.of(STUDENT_ID), "fields", List.of("student.name"))));
        assertEquals(HttpStatus.BAD_REQUEST, exportFields.getStatusCode());
        assertTrue(json(exportFields).path("error").asText().contains("自定义导出字段"));
        ResponseEntity<String> exportPrivacy = post("/api/jobs", Map.of("type", "data-export",
                "payload", Map.of("studentIds", List.of(STUDENT_ID),
                        "privacy", Map.of("anonymizeName", true))));
        assertEquals(HttpStatus.BAD_REQUEST, exportPrivacy.getStatusCode());
        assertTrue(json(exportPrivacy).path("error").asText().contains("匿名"));

        // 不存在的任务与冲突状态
        assertEquals(HttpStatus.NOT_FOUND, rest.getForEntity("/api/jobs/job_missing", String.class).getStatusCode());
        assertEquals("找不到这个后台任务",
                json(rest.getForEntity("/api/jobs/job_missing", String.class)).path("error").asText());
        assertEquals(HttpStatus.NOT_FOUND,
                rest.getForEntity("/api/jobs/job_missing/download", String.class).getStatusCode());
        ResponseEntity<String> cancelMissing = postEmpty("/api/jobs/job_missing/cancel");
        assertEquals(HttpStatus.CONFLICT, cancelMissing.getStatusCode());
        assertEquals("只有排队中的任务可以取消", json(cancelMissing).path("error").asText());
        ResponseEntity<String> retryMissing = postEmpty("/api/jobs/job_missing/retry");
        assertEquals(HttpStatus.CONFLICT, retryMissing.getStatusCode());
        assertEquals("只有失败或已取消的任务可以重试", json(retryMissing).path("error").asText());
        assertEquals(HttpStatus.METHOD_NOT_ALLOWED,
                rest.exchange("/api/jobs/job_missing", HttpMethod.DELETE,
                        new HttpEntity<>(new HttpHeaders()), String.class).getStatusCode());
    }

    @Test
    void pdfJobRendersAndDownloadsPdf() throws Exception {
        requireMongo();
        Assumptions.assumeTrue(pdfService.available(), "本机没有 Edge/Chrome，跳过 PDF 渲染测试");

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("type", "pdf");
        body.put("payload", Map.of("html",
                "<!doctype html><html><body><h1>后台任务 PDF 测试</h1><p>Hello PDF</p></body></html>",
                "filename", "测试 导出.pdf"));
        ResponseEntity<String> created = post("/api/jobs", body);
        assertEquals(HttpStatus.ACCEPTED, created.getStatusCode(), String.valueOf(created.getBody()));
        JsonNode createdData = json(created).path("data");
        String id = createdData.path("id").asText();
        assertTrue(id.startsWith("job_"));
        assertEquals("pdf", createdData.path("type").asText());
        assertTrue(List.of("queued", "running").contains(createdData.path("status").asText()));
        assertTrue(createdData.path("result").isNull());
        assertFalse(createdData.has("ownerId"));
        assertFalse(createdData.has("payload"));
        assertFalse(createdData.has("meta"));

        JsonNode job = waitForJob(id, 90_000);
        assertEquals("succeeded", job.path("status").asText(), job.path("error").asText());
        assertEquals(100, job.path("progress").asInt());
        assertEquals(1, job.path("attempts").asInt());
        assertEquals("测试 导出.pdf", job.at("/result/filename").asText());
        assertEquals("application/pdf", job.at("/result/contentType").asText());
        assertTrue(job.at("/result/size").asLong() > 100);
        assertEquals("/api/jobs/" + id + "/download", job.at("/result/downloadUrl").asText());

        ResponseEntity<byte[]> download = rest.exchange("/api/jobs/" + id + "/download", HttpMethod.GET,
                new HttpEntity<>(new HttpHeaders()), byte[].class);
        assertEquals(HttpStatus.OK, download.getStatusCode());
        assertEquals("application/pdf", download.getHeaders().getFirst("content-type"));
        assertEquals(job.at("/result/size").asLong(), download.getBody().length);
        assertTrue(new String(download.getBody(), 0, 5, StandardCharsets.US_ASCII).startsWith("%PDF-"));
        String disposition = download.getHeaders().getFirst("content-disposition");
        assertNotNull(disposition);
        assertTrue(disposition.contains("attachment; filename=\"download\"; filename*=UTF-8''"));
        assertTrue(disposition.contains("%E6%B5%8B%E8%AF%95%20%E5%AF%BC%E5%87%BA.pdf"));
        assertEquals("no-store", download.getHeaders().getFirst("cache-control"));

        // 已完成任务不能再取消或重试；结果文件被存储为 GridFS 文件
        assertEquals(HttpStatus.CONFLICT, postEmpty("/api/jobs/" + id + "/cancel").getStatusCode());
        assertEquals(HttpStatus.CONFLICT, postEmpty("/api/jobs/" + id + "/retry").getStatusCode());
        Document stored = rawClient.getDatabase(DB_NAME).getCollection("generation_jobs")
                .find(new Document("_id", id)).first();
        assertNotNull(stored);
        assertEquals("succeeded", stored.getString("status"));
        assertFalse(stored.containsKey("payload"), "任务成功后应移除 payload");
        assertNotNull(stored.get("result", Document.class).get("fileId"));
        assertEquals("测试 导出.pdf", stored.get("result", Document.class).getString("filename"));
        assertEquals(1, rawClient.getDatabase(DB_NAME).getCollection("job_files.files")
                .countDocuments(new Document("filename", "测试 导出.pdf")));

        // 列表包含该任务（倒序）
        ResponseEntity<String> listed = rest.getForEntity("/api/jobs?limit=10", String.class);
        assertEquals(HttpStatus.OK, listed.getStatusCode());
        JsonNode jobs = json(listed).at("/data/jobs");
        boolean found = false;
        for (JsonNode item : jobs) if (id.equals(item.path("id").asText())) found = true;
        assertTrue(found);
    }

    @Test
    void exportCatalogMatchesNodeShape() throws Exception {
        requireMongo();
        ResponseEntity<String> response = rest.getForEntity("/api/data/export/catalog", String.class);
        assertEquals(HttpStatus.OK, response.getStatusCode(), String.valueOf(response.getBody()));
        JsonNode data = json(response).path("data");
        assertEquals(2, data.path("students").size());
        JsonNode first = null;
        for (JsonNode item : data.path("students")) {
            if ("测试学生甲".equals(item.path("name").asText())) first = item;
        }
        assertNotNull(first, "catalog 应包含所选测试学生");
        assertEquals("测试学生甲", first.path("name").asText());
        assertEquals(STUDENT_ID, first.path("id").asText());
        assertEquals("七上", first.path("grade").asText());
        assertEquals("一班", first.path("group").asText());
        assertEquals(1, first.path("cardCount").asInt());
        assertEquals(1, first.path("wrongCardCount").asInt());
        assertEquals(1, first.path("similarCardCount").asInt());
        assertEquals(1, first.path("paperCount").asInt());
        assertEquals(1, first.path("reportCount").asInt());
        assertEquals(1, first.path("profileCount").asInt());
        assertEquals(1, first.path("documentCount").asInt());
        assertEquals(1, first.path("importedFileCount").asInt());

        assertEquals(3, data.path("cards").size());
        JsonNode card = null;
        for (JsonNode item : data.path("cards")) if ("card_1".equals(item.path("id").asText())) card = item;
        assertNotNull(card);
        assertEquals("测试学生甲", card.path("student").asText());
        assertEquals("wrong", card.path("type").asText());
        assertEquals("有理数", card.path("topic").asText());
        assertEquals("1+1=?", card.path("preview").asText());
        assertEquals(1, card.path("imageCount").asInt());
        assertEquals(1, data.path("papers").size(), "仅包含本账号的一份组卷");
        assertEquals(1, data.path("reports").size());
        assertEquals("学习报告", data.at("/reports/0/title").asText());
        assertEquals("2026-01-01", data.at("/reports/0/period/start").asText());
        assertEquals(1, data.path("profiles").size());
        assertEquals("计算需加强", data.at("/profiles/0/summary").asText());
        assertEquals(1, data.path("importedFiles").size());
        JsonNode imported = data.at("/importedFiles/0");
        assertEquals("import_1", imported.path("id").asText());
        assertEquals("导入 PDF", imported.path("title").asText());
        assertFalse(imported.has("data"), "catalog 不应返回导入文件内容");
        assertEquals(2, data.path("fields").size());
        assertEquals("student", data.at("/fields/0/id").asText());
        assertEquals(16, data.at("/fields/0/fields").size() + data.at("/fields/1/fields").size());
    }

    @Test
    void dataExportJobBuildsImportableZip() throws Exception {
        requireMongo();
        Assumptions.assumeTrue(pdfService.available(), "本机没有 Edge/Chrome，跳过数据导出测试");

        ResponseEntity<String> created = post("/api/jobs", Map.of("type", "data-export",
                "payload", Map.of("studentIds", List.of(STUDENT_ID))));
        assertEquals(HttpStatus.ACCEPTED, created.getStatusCode(), String.valueOf(created.getBody()));
        String id = json(created).at("/data/id").asText();
        JsonNode job = waitForJob(id, 120_000);
        assertEquals("succeeded", job.path("status").asText(), job.path("error").asText());
        assertEquals(100, job.path("progress").asInt());
        assertEquals("application/zip", job.at("/result/contentType").asText());
        String filename = job.at("/result/filename").asText();
        assertTrue(Pattern.matches("cuoti-export-local-\\d{4}-\\d{2}-\\d{2}\\.zip", filename), filename);
        assertEquals(LocalDate.now().toString(), filename.replaceAll("^cuoti-export-local-(\\d{4}-\\d{2}-\\d{2})\\.zip$", "$1"));
        String exportId = job.at("/result/meta/exportId").asText();
        assertTrue(exportId.startsWith("export_"));
        JsonNode resultCounts = job.at("/result/meta/counts");
        assertEquals(1, resultCounts.path("students").asInt());
        assertEquals(2, resultCounts.path("cards").asInt());
        assertEquals(1, resultCounts.path("images").asInt());
        assertEquals(1, resultCounts.path("papers").asInt());
        assertEquals(1, resultCounts.path("reports").asInt());
        assertEquals(2, resultCounts.path("pdfs").asInt());
        assertEquals(1, resultCounts.path("profiles").asInt());
        assertEquals(1, resultCounts.path("documents").asInt());
        assertEquals(1, resultCounts.path("importedFiles").asInt());
        assertEquals(1, resultCounts.path("paperRecords").asInt());
        assertEquals(1, resultCounts.path("reportRecords").asInt());
        assertEquals(1, resultCounts.path("paperPdfs").asInt());
        assertEquals(1, resultCounts.path("reportPdfs").asInt());

        ResponseEntity<byte[]> download = rest.exchange("/api/jobs/" + id + "/download", HttpMethod.GET,
                new HttpEntity<>(new HttpHeaders()), byte[].class);
        assertEquals(HttpStatus.OK, download.getStatusCode());
        assertEquals("application/zip", download.getHeaders().getFirst("content-type"));
        byte[] zipBytes = download.getBody();
        assertTrue(zipBytes.length > 1000);
        assertEquals('P', (char) zipBytes[0]);
        assertEquals('K', (char) zipBytes[1]);

        Map<String, byte[]> entries = unzip(zipBytes);
        for (String expected : List.of("manifest.json", "README.txt", "students.json", "cards.json",
                "profile-analyses.json", "papers.json", "reports.json", "documents.json", "imported-files.json",
                "papers/paper-1.pdf", "reports/report-1.pdf", "images/card-1-1.png",
                "imports/import-file-1.pdf")) {
            assertTrue(entries.containsKey(expected), "导出包缺少条目 " + expected + "，实际：" + entries.keySet());
        }
        assertEquals(13, entries.size(), "不应包含其他学生的题卡或多余文件：" + entries.keySet());

        JsonNode manifest = parse(entries.get("manifest.json"));
        assertEquals("cuoti-export", manifest.path("format").asText());
        assertEquals(2, manifest.path("version").asInt());
        assertFalse(manifest.path("pdfOnly").asBoolean());
        assertEquals(exportId, manifest.path("exportId").asText());
        assertFalse(manifest.path("anonymous").asBoolean());
        assertTrue(manifest.path("sourceAccount").has("accountId"));
        assertTrue(manifest.at("/sourceAccount/accountId").isNull());
        assertEquals("", manifest.at("/sourceAccount/displayName").asText());
        assertEquals(16, manifest.path("selectedFields").size());
        assertEquals("student.name", manifest.at("/selectedFields/0/key").asText());
        assertEquals(1, manifest.at("/counts/students").asInt());
        assertEquals(2, manifest.at("/counts/cards").asInt());
        assertEquals(2, manifest.at("/counts/pdfs").asInt());
        JsonNode privacy = manifest.path("privacy");
        assertEquals(12, privacy.size());
        for (JsonNode value : privacy) assertFalse(value.asBoolean());
        assertEquals(1, manifest.path("papers").size());
        assertEquals("papers/paper-1.pdf", manifest.at("/papers/0/file").asText());
        assertEquals("paper-1", manifest.at("/papers/0/recordExportId").asText());
        assertEquals("student-1", manifest.at("/papers/0/studentExportId").asText());
        assertTrue(manifest.at("/papers/0/companion").asBoolean());
        assertTrue(manifest.at("/papers/0/viewOnly").asBoolean());
        assertEquals(1, manifest.at("/papers/0/itemCount").asInt());
        assertEquals(1, manifest.path("reports").size());
        assertEquals("reports/report-1.pdf", manifest.at("/reports/0/file").asText());
        assertEquals("阶段学习报告", manifest.at("/reports/0/title").asText());
        assertEquals("2026-01-01", manifest.at("/reports/0/period/start").asText());
        assertEquals("report-1", manifest.at("/reports/0/recordExportId").asText());
        assertEquals(1, manifest.path("paperRecords").size());
        assertEquals("paper-1", manifest.at("/paperRecords/0/exportId").asText());
        assertEquals(1, manifest.path("reportRecords").size());
        assertEquals("report-1", manifest.at("/reportRecords/0/exportId").asText());
        assertEquals(1, manifest.path("documents").size());
        assertEquals("document-1", manifest.at("/documents/0/exportId").asText());
        assertEquals("学情周报", manifest.at("/documents/0/type").asText());
        assertEquals(1, manifest.path("importedFiles").size());
        assertEquals("imports/import-file-1.pdf", manifest.at("/importedFiles/0/file").asText());
        assertEquals(1, manifest.path("profiles").size());
        assertEquals("画像", manifest.at("/profiles/0/title").asText());
        assertEquals("高", manifest.at("/profiles/0/confidence").asText());
        assertTrue(manifest.path("note").asText().contains("students.json"));

        JsonNode students = parse(entries.get("students.json"));
        assertEquals(1, students.size());
        assertEquals("student-1", students.at("/0/exportId").asText());
        assertEquals(STUDENT_ID, students.at("/0/sourceId").asText());
        assertEquals("测试学生甲", students.at("/0/name").asText());
        assertEquals("七上", students.at("/0/grade").asText());
        assertEquals("一班", students.at("/0/group").asText());
        assertEquals("一班", students.at("/0/class_name").asText());
        assertEquals("2026-01-01T00:00:00.000Z", students.at("/0/created_at").asText());

        JsonNode cards = parse(entries.get("cards.json"));
        assertEquals(2, cards.size());
        JsonNode wrong = null;
        JsonNode similar = null;
        for (JsonNode card : cards) {
            assertFalse(card.has("ownerId"));
            assertFalse(card.has("relPath"));
            assertFalse(card.has("similar"));
            if ("card-1".equals(card.path("exportId").asText())) wrong = card;
            if ("card-2".equals(card.path("exportId").asText())) similar = card;
        }
        assertNotNull(wrong);
        assertNotNull(similar);
        assertEquals("card_1", wrong.path("sourceId").asText());
        assertEquals("student-1", wrong.path("studentExportId").asText());
        assertEquals("images/card-1-1.png", wrong.at("/images/0/path").asText());
        assertEquals("image/png", wrong.at("/images/0/mime").asText());
        assertFalse(wrong.at("/images/0/path").asText().startsWith("data:"));
        assertEquals("## 原题\n\n1+1=?", wrong.path("body").asText());
        assertArrayEquals(IMAGE_BYTES, entries.get("images/card-1-1.png"));
        JsonNode similarCard = similar;
        assertEquals("similar_1", similarCard.path("sourceId").asText());
        assertEquals("similar", similarCard.path("type").asText());
        assertEquals("card_1", similarCard.at("/relatedWrongIds/0").asText());
        assertEquals("2+2=?", similarCard.path("question").asText());

        JsonNode papers = parse(entries.get("papers.json"));
        assertEquals(1, papers.size());
        assertEquals("paper-1", papers.at("/0/exportId").asText());
        assertEquals("paper_1", papers.at("/0/sourceId").asText());
        assertFalse(papers.at("/0").has("ownerId"));
        assertFalse(papers.at("/0").has("savedPath"));
        assertEquals("student-1", papers.at("/0/studentExportIds/0").asText());
        assertEquals("测试学生甲", papers.at("/0/student").asText());
        assertEquals("card_1", papers.at("/0/items/0/id").asText());
        assertEquals("测试学生甲", papers.at("/0/items/0/student").asText());

        JsonNode reports = parse(entries.get("reports.json"));
        assertEquals(1, reports.size());
        assertEquals("report-1", reports.at("/0/exportId").asText());
        assertEquals("report_1", reports.at("/0/sourceId").asText());
        assertEquals("student-1", reports.at("/0/studentExportIds/0").asText());
        assertEquals("card_1", reports.at("/0/cardIds/0").asText());
        assertEquals("阶段学习报告", reports.at("/0/data/title").asText());
        assertEquals("2026-01-01", reports.at("/0/data/period/start").asText());

        JsonNode documents = parse(entries.get("documents.json"));
        assertEquals(1, documents.size());
        assertEquals("document-1", documents.at("/0/exportId").asText());
        assertEquals("doc_1", documents.at("/0/sourceId").asText());
        assertEquals("学情周报", documents.at("/0/type").asText());
        assertEquals("student-1", documents.at("/0/studentExportIds/0").asText());

        JsonNode imported = parse(entries.get("imported-files.json"));
        assertEquals(1, imported.size());
        assertEquals("import-file-1", imported.at("/0/exportId").asText());
        assertEquals("import_1", imported.at("/0/sourceId").asText());
        assertEquals("imports/import-file-1.pdf", imported.at("/0/file").asText());
        assertFalse(imported.at("/0").has("ownerId"));
        assertFalse(imported.at("/0").has("data"));
        assertFalse(imported.at("/0").has("importedFrom"));
        assertArrayEquals(IMPORTED_PDF, entries.get("imports/import-file-1.pdf"));

        JsonNode profiles = parse(entries.get("profile-analyses.json"));
        assertEquals(1, profiles.size());
        assertEquals("profile-1", profiles.at("/0/profileExportId").asText());
        assertEquals("测试学生甲", profiles.at("/0/student").asText());
        assertFalse(profiles.at("/0").has("ownerId"));

        for (String pdfEntry : List.of("papers/paper-1.pdf", "reports/report-1.pdf")) {
            byte[] pdf = entries.get(pdfEntry);
            assertNotNull(pdf);
            assertTrue(new String(pdf, 0, 5, StandardCharsets.US_ASCII).startsWith("%PDF-"), pdfEntry + " 不是有效 PDF");
        }
        String readme = new String(entries.get("README.txt"), StandardCharsets.UTF_8);
        assertTrue(readme.contains("cuoti-web 数据导出包"));
        assertTrue(readme.contains("导出字段："));
        assertTrue(readme.contains("本包不包含账号密码"));

        // 导出历史与数据审计
        MongoDatabase db = rawClient.getDatabase(DB_NAME);
        List<Document> exports = db.getCollection("data_exports").find(new Document("ownerId", OWNER))
                .into(new java.util.ArrayList<>());
        Document history = exports.stream().filter(doc -> exportId.equals(doc.getString("exportId"))).findFirst().orElse(null);
        assertNotNull(history, "应写入 data_exports 历史");
        assertEquals("data", history.getString("kind"));
        assertEquals(filename, history.getString("fileName"));
        assertNotNull(history.get("createdAt"));
        assertEquals(1, history.get("counts", Document.class).getInteger("students"));
        List<Document> audits = db.getCollection("data_audit_log")
                .find(new Document("event", "data_exported")).into(new java.util.ArrayList<>());
        Document audit = audits.stream().filter(doc -> exportId.equals(doc.get("details", Document.class).getString("exportId")))
                .findFirst().orElse(null);
        assertNotNull(audit, "应写入 data_audit_log");
        assertEquals("", audit.getString("actorId"));
        assertTrue(audit.get("actorAccountId") == null);
        assertEquals("", audit.getString("actorDisplayName"));
        assertTrue(audit.get("at") instanceof Date);
        Document details = audit.get("details", Document.class);
        assertEquals(false, details.getBoolean("anonymous"));
        assertEquals(List.of("测试学生甲"), details.get("studentNames", List.class));
        assertEquals(exportId, details.getString("exportId"));
        assertNotNull(details.get("counts", Document.class));
    }

    @Test
    void cancelRetryFailureAndOwnerIsolation() throws Exception {
        requireMongo();
        // 两个 hold 任务占满并发 2 的 worker
        String pdfValidationError = json(post("/api/jobs", Map.of("type", "pdf", "payload", Map.of())))
                .path("error").asText();
        assertTrue(pdfValidationError.contains("HTML"), "PDF 参数校验应先于任务创建");

        String[] holdIds = new String[2];
        String thirdId = null;
        try {
            for (int index = 0; index < 2; index++) {
                Map<String, Object> hold = queue.enqueue(OWNER, "test-hold", Map.of("index", index), Map.of());
                holdIds[index] = String.valueOf(hold.get("id"));
            }
            waitForStatus(holdIds[0], "running", 10_000);
            waitForStatus(holdIds[1], "running", 10_000);
            // 运行中的任务不能取消
            assertEquals(HttpStatus.CONFLICT, postEmpty("/api/jobs/" + holdIds[0] + "/cancel").getStatusCode());

            // 第三个任务保持排队
            Map<String, Object> queued = queue.enqueue(OWNER, "test-hold", Map.of("index", 2), Map.of());
            String queuedId = String.valueOf(queued.get("id"));
            thirdId = queuedId;
            assertEquals("queued", json(rest.getForEntity("/api/jobs/" + queuedId, String.class)).at("/data/status").asText());

            // 取消 → 已取消 → 再取消 409 → 重试 → 重新排队
            ResponseEntity<String> cancelled = postEmpty("/api/jobs/" + queuedId + "/cancel");
            assertEquals(HttpStatus.OK, cancelled.getStatusCode(), String.valueOf(cancelled.getBody()));
            assertEquals("cancelled", json(cancelled).at("/data/status").asText());
            assertFalse(json(cancelled).at("/data/finishedAt").isNull());
            assertFalse(json(cancelled).at("/data/expiresAt").isNull());
            ResponseEntity<String> cancelAgain = postEmpty("/api/jobs/" + queuedId + "/cancel");
            assertEquals(HttpStatus.CONFLICT, cancelAgain.getStatusCode());
            assertEquals("只有排队中的任务可以取消", json(cancelAgain).path("error").asText());
            ResponseEntity<String> retried = postEmpty("/api/jobs/" + queuedId + "/retry");
            assertEquals(HttpStatus.OK, retried.getStatusCode(), String.valueOf(retried.getBody()));
            JsonNode retriedData = json(retried).path("data");
            assertEquals("queued", retriedData.path("status").asText());
            assertEquals(0, retriedData.path("progress").asInt());
            assertEquals(0, retriedData.path("attempts").asInt());
            assertEquals("", retriedData.path("error").asText());
            assertTrue(retriedData.path("startedAt").isNull());
            assertTrue(retriedData.path("expiresAt").isNull());
        } finally {
            holdLatch.countDown();
        }
        // 放行后三人都应成功
        for (String holdId : holdIds) {
            assertEquals("succeeded", waitForJob(holdId, 20_000).path("status").asText());
        }
        // 取消后重试的第三个任务在 worker 释放后也会被重新领取并成功
        assertEquals("succeeded", waitForJob(thirdId, 20_000).path("status").asText());

        // 失败任务：错误脱敏 + 可以重试（重试后再次失败，attempts 重置为 1）
        Map<String, Object> failedJob = queue.enqueue(OWNER, "test-fail", Map.of(), Map.of());
        String failedId = String.valueOf(failedJob.get("id"));
        JsonNode failed = waitForJob(failedId, 20_000);
        assertEquals("failed", failed.path("status").asText());
        assertEquals("boom sk-*** Bearer ***", failed.path("error").asText());
        assertEquals(1, failed.path("attempts").asInt());
        ResponseEntity<String> retryFailed = postEmpty("/api/jobs/" + failedId + "/retry");
        assertEquals(HttpStatus.OK, retryFailed.getStatusCode(), String.valueOf(retryFailed.getBody()));
        JsonNode retryData = json(retryFailed).path("data");
        assertEquals("queued", retryData.path("status").asText());
        assertEquals(0, retryData.path("attempts").asInt());
        JsonNode failedAgain = waitForJob(failedId, 20_000);
        assertEquals("failed", failedAgain.path("status").asText());
        assertEquals(1, failedAgain.path("attempts").asInt());
        assertEquals("boom sk-*** Bearer ***", failedAgain.path("error").asText());

        // 跨 owner 隔离：看不到、不能取消/重试/下载别人的任务
        String otherOwner = "other-owner";
        assertTrue(queue.listJobs(otherOwner, 20).isEmpty());
        assertNull(queue.getJob(otherOwner, holdIds[0]));
        assertNull(queue.getDownload(otherOwner, holdIds[0]));
        assertNull(queue.cancelJob(otherOwner, failedId));
        assertNull(queue.retryJob(otherOwner, failedId));
        assertNotNull(queue.getJob(OWNER, holdIds[0]));
        assertNotNull(queue.getDownload(OWNER, holdIds[0]));

        // 队列统计（可选）应至少包含本次产生的成功/失败/取消记录
        Map<String, Object> stats = queue.getStats();
        assertTrue(((Number) stats.get("succeeded")).longValue() >= 3);
        assertTrue(((Number) stats.get("failed")).longValue() >= 1);
    }
}
