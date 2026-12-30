package com.cuoti.web;

import com.cuoti.web.security.SessionTokens;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mongodb.client.MongoClient;
import com.mongodb.client.MongoClients;
import com.sun.net.httpserver.HttpServer;
import org.bson.Document;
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

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * AI 设置接口的 Java 集成测试：与 Node 相同的文件格式、只读默认项保护、密钥不回显、测试连接（本地 stub 上游）。
 * 使用独立临时 Mongo 库与临时 CUOTI_HOME；不接触真实数据。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class AiSettingsIntegrationTest {

    private static final String MONGO_URI = firstNonBlank(
            System.getenv("CUOTI_TEST_MONGODB_URI"), System.getenv("MONGODB_URI"), "mongodb://127.0.0.1:27017");
    private static final String DB_NAME = "cuoti_java_ai_test_" + System.currentTimeMillis();
    private static final String USER_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    private static final String SALT = "00112233445566778899aabbccddeeff";
    private static final String PASSWORD = "test-password-123";
    private static final String SECRET = "java-ai-test-secret";
    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static Path homeDir;

    @Autowired
    private TestRestTemplate rest;

    private MongoClient rawClient;
    private boolean mongoAvailable = true;
    private String cookie;

    private static String firstNonBlank(String... values) {
        for (String value : values) {
            if (value != null && !value.isBlank()) return value;
        }
        return "";
    }

    private static synchronized Path home() {
        if (homeDir == null) {
            try {
                homeDir = Files.createTempDirectory("cuoti-java-ai-test-");
                String root = homeDir.resolve("library").toString().replace("\\", "\\\\");
                Files.writeString(homeDir.resolve("config.json"), "{\"root\":\"" + root + "\"}");
            } catch (IOException error) {
                throw new IllegalStateException(error);
            }
        }
        return homeDir;
    }

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("cuoti.mongo-uri", () -> MONGO_URI);
        registry.add("cuoti.mongo-db", () -> DB_NAME);
        registry.add("cuoti.home", () -> home().toString());
        registry.add("cuoti.password", () -> "");
        registry.add("cuoti.session-secret", () -> SECRET);
        registry.add("cuoti.public-dir", () -> Path.of("../public").toAbsolutePath().normalize().toString());
        registry.add("cuoti.ai-base-url", () -> "");
        registry.add("cuoti.ai-api-key", () -> "");
        registry.add("cuoti.ai-model", () -> "");
        registry.add("cuoti.ai-settings-file", () -> home().resolve("ai-settings.json").toString());
    }

    @BeforeAll
    void seed() {
        try {
            rawClient = MongoClients.create(MONGO_URI);
            rawClient.getDatabase(DB_NAME).runCommand(new Document("ping", 1));
        } catch (Exception error) {
            mongoAvailable = false;
            return;
        }
        rawClient.getDatabase(DB_NAME).drop();
        Document user = new Document()
                .append("id", USER_ID)
                .append("accountId", 1)
                .append("username", "admin")
                .append("usernameKey", "admin")
                .append("displayName", "超级管理员")
                .append("role", "super_admin")
                .append("status", "active")
                .append("createdAt", new java.util.Date())
                .append("updatedAt", new java.util.Date())
                .append("sessionVersion", 0)
                .append("salt", SALT)
                .append("passwordHash", SessionTokens.scryptHash(PASSWORD, SALT));
        rawClient.getDatabase(DB_NAME).getCollection("users").insertOne(user);
    }

    @AfterAll
    void cleanup() {
        try {
            if (rawClient != null) {
                rawClient.getDatabase(DB_NAME).drop();
                rawClient.close();
            }
        } catch (Exception ignored) {
        }
        try {
            if (homeDir != null && Files.exists(homeDir)) {
                try (var walk = Files.walk(homeDir)) {
                    walk.sorted(Comparator.reverseOrder()).forEach(path -> {
                        try {
                            Files.deleteIfExists(path);
                        } catch (IOException ignored) {
                        }
                    });
                }
            }
        } catch (Exception ignored) {
        }
    }

    private void requireMongo() {
        Assumptions.assumeTrue(mongoAvailable, "MongoDB 不可达，跳过 AI 设置集成测试");
    }

    private JsonNode json(ResponseEntity<String> response) {
        try {
            return MAPPER.readTree(response.getBody());
        } catch (Exception error) {
            throw new AssertionError("响应不是 JSON：" + response.getBody(), error);
        }
    }

    private String cookie() {
        if (cookie != null) return cookie;
        ResponseEntity<String> response = rest.postForEntity("/api/login",
                Map.of("username", "1", "password", PASSWORD), String.class);
        assertEquals(HttpStatus.OK, response.getStatusCode(), String.valueOf(response.getBody()));
        cookie = response.getHeaders().getFirst(HttpHeaders.SET_COOKIE).split(";", 2)[0];
        return cookie;
    }

    private ResponseEntity<String> get(String url) {
        HttpHeaders headers = new HttpHeaders();
        headers.add(HttpHeaders.COOKIE, cookie());
        return rest.exchange(url, HttpMethod.GET, new HttpEntity<>(headers), String.class);
    }

    private ResponseEntity<String> post(String url, Map<String, Object> body) {
        HttpHeaders headers = new HttpHeaders();
        headers.add(HttpHeaders.COOKIE, cookie());
        headers.setContentType(MediaType.APPLICATION_JSON);
        return rest.exchange(url, HttpMethod.POST, new HttpEntity<>(body, headers), String.class);
    }

    private JsonNode findByName(JsonNode array, String name) {
        for (JsonNode item : array) if (name.equals(item.path("name").asText())) return item;
        return null;
    }

    @Test
    void initialSettingsAndPromptDefaults() {
        requireMongo();
        ResponseEntity<String> response = get("/api/settings/ai");
        assertEquals(HttpStatus.OK, response.getStatusCode(), String.valueOf(response.getBody()));
        JsonNode data = json(response).get("data");
        assertFalse(data.get("enabled").asBoolean());
        assertEquals(0, data.get("configs").size());
        assertEquals(6, data.at("/prompts/scenarios").size());
        assertEquals(6, data.at("/prompts/standards").size());
        assertEquals("std_intake", data.at("/prompts/scenarioDefaults/intake").asText());
        assertEquals("default", data.at("/prompts/scenarios/intake/templates/0/id").asText());
        assertEquals("默认大纲", data.at("/prompts/scenarios/intake/templates/0/name").asText());
        assertEquals(true, data.at("/prompts/standards/0/isDefault").asBoolean());
        assertTrue(data.at("/prompts/scenarios/intake/defaultPrompt").asText().contains("{{standard}}"));
    }

    @Test
    void configCrudKeepsApiKeyServerSide() throws Exception {
        requireMongo();
        String apiKey = "sk-java-secret-should-not-leak-123";
        Map<String, Object> create = new LinkedHashMap<>();
        create.put("name", "Java 测试配置");
        create.put("baseUrl", "https://example.invalid/v1");
        create.put("model", "java-model");
        create.put("apiKey", apiKey);
        ResponseEntity<String> created = post("/api/settings/ai", create);
        assertEquals(HttpStatus.OK, created.getStatusCode(), String.valueOf(created.getBody()));
        assertFalse(created.getBody().contains(apiKey));
        JsonNode data = json(created).get("data");
        assertTrue(data.get("enabled").asBoolean());
        assertEquals(1, data.get("configs").size());
        assertEquals("Java 测试配置", data.at("/configs/0/name").asText());
        assertTrue(data.at("/configs/0/hasKey").asBoolean());
        assertEquals(true, data.at("/configs/0/active").asBoolean());
        assertFalse(data.toString().contains(apiKey));
        String configId = data.at("/configs/0/id").asText();

        // 配置文件写在与 Node 相同的位置，且只在服务端保存密钥
        Path file = home().resolve("ai-settings-accounts").resolve(USER_ID + ".json");
        assertTrue(Files.isRegularFile(file));
        String stored = Files.readString(file);
        assertTrue(stored.contains(apiKey));

        // 编辑时不填 apiKey 沿用旧密钥；改名不要求重填
        Map<String, Object> edit = new LinkedHashMap<>(create);
        edit.put("id", configId);
        edit.put("name", "Java 测试配置（改）");
        edit.put("apiKey", "");
        ResponseEntity<String> edited = post("/api/settings/ai", edit);
        assertEquals(HttpStatus.OK, edited.getStatusCode(), String.valueOf(edited.getBody()));
        assertTrue(json(edited).at("/data/enabled").asBoolean());
        assertEquals("Java 测试配置（改）", json(edited).at("/data/configs/0/name").asText());
        assertTrue(Files.readString(file).contains(apiKey));

        // 非法地址 / 缺模型名
        Map<String, Object> bad = new LinkedHashMap<>(create);
        bad.put("id", "");
        bad.put("name", "坏地址");
        bad.put("baseUrl", "ftp://example.invalid");
        assertEquals(HttpStatus.BAD_REQUEST, post("/api/settings/ai", bad).getStatusCode());

        // 删除后密钥从文件消失
        ResponseEntity<String> deleted = post("/api/settings/ai/delete", Map.of("id", configId));
        assertEquals(HttpStatus.OK, deleted.getStatusCode(), String.valueOf(deleted.getBody()));
        assertEquals(0, json(deleted).at("/data/configs").size());
        assertFalse(json(deleted).at("/data/enabled").asBoolean());
        assertFalse(Files.readString(file).contains(apiKey));
    }

    @Test
    void standardsAndTemplatesCrudProtectsDefaults() {
        requireMongo();
        // 默认标准只读
        ResponseEntity<String> modifyDefault = post("/api/settings/ai/standards",
                Map.of("id", "std_intake", "name", "篡改", "value", "篡改内容"));
        assertEquals(HttpStatus.BAD_REQUEST, modifyDefault.getStatusCode());
        assertEquals("默认标准不能修改或删除，请新建自定义标准", json(modifyDefault).get("error").asText());

        // 新增自定义标准
        ResponseEntity<String> addedStandard = post("/api/settings/ai/standards",
                Map.of("scenario", "intake", "name", "Java 自定义标准", "value", "更严格的分析要求"));
        assertEquals(HttpStatus.OK, addedStandard.getStatusCode(), String.valueOf(addedStandard.getBody()));
        JsonNode custom = findByName(json(addedStandard).at("/data/prompts/standards"), "Java 自定义标准");
        assertNotNull(custom);
        String customId = custom.get("id").asText();
        assertEquals("intake", custom.get("scenario").asText());
        assertTrue(custom.get("customized").asBoolean());

        // 编辑自定义标准
        ResponseEntity<String> edited = post("/api/settings/ai/standards",
                Map.of("id", customId, "name", "Java 自定义标准", "value", "修改后的要求"));
        assertEquals(HttpStatus.OK, edited.getStatusCode());
        assertEquals("修改后的要求", findByName(json(edited).at("/data/prompts/standards"), "Java 自定义标准").get("value").asText());

        // 设为场景默认
        ResponseEntity<String> defaultSet = post("/api/settings/ai/scenario-default",
                Map.of("scenario", "intake", "standardId", customId));
        assertEquals(HttpStatus.OK, defaultSet.getStatusCode());
        assertEquals(customId, json(defaultSet).at("/data/prompts/scenarioDefaults/intake").asText());

        // 新增大纲（模拟前端预填默认内容后保存）并删除
        ResponseEntity<String> addTemplate = post("/api/settings/ai/templates",
                Map.of("scenario", "intake", "name", "Java 测试大纲", "prompt", "请按 {{standard}} 分析"));
        assertEquals(HttpStatus.OK, addTemplate.getStatusCode(), String.valueOf(addTemplate.getBody()));
        JsonNode template = findByName(json(addTemplate).at("/data/prompts/scenarios/intake/templates"), "Java 测试大纲");
        assertNotNull(template);
        String templateId = template.get("id").asText();

        ResponseEntity<String> editTemplate = post("/api/settings/ai/templates",
                Map.of("scenario", "intake", "id", templateId, "name", "Java 测试大纲", "prompt", "请按 {{standard}} 仔细分析"));
        assertEquals(HttpStatus.OK, editTemplate.getStatusCode());
        assertEquals("请按 {{standard}} 仔细分析",
                findByName(json(editTemplate).at("/data/prompts/scenarios/intake/templates"), "Java 测试大纲").get("prompt").asText());

        ResponseEntity<String> deleteTemplate = post("/api/settings/ai/templates",
                Map.of("scenario", "intake", "id", templateId, "delete", true));
        assertEquals(HttpStatus.OK, deleteTemplate.getStatusCode());
        assertEquals(null, findByName(json(deleteTemplate).at("/data/prompts/scenarios/intake/templates"), "Java 测试大纲"));

        // 默认大纲不可修改/删除
        assertEquals(HttpStatus.BAD_REQUEST, post("/api/settings/ai/templates",
                Map.of("scenario", "intake", "id", "default", "name", "x", "prompt", "y")).getStatusCode());
        assertEquals(HttpStatus.BAD_REQUEST, post("/api/settings/ai/outlines/default/delete",
                Map.of("scenario", "intake")).getStatusCode());

        // 删除自定义标准：场景默认回退到内置标准
        ResponseEntity<String> deleteStandard = post("/api/settings/ai/standards",
                Map.of("id", customId, "delete", true));
        assertEquals(HttpStatus.OK, deleteStandard.getStatusCode());
        assertEquals(null, findByName(json(deleteStandard).at("/data/prompts/standards"), "Java 自定义标准"));
        assertEquals("std_intake", json(deleteStandard).at("/data/prompts/scenarioDefaults/intake").asText());
    }

    @Test
    void testConnectionCallsOpenAiCompatibleEndpoint() throws Exception {
        requireMongo();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        AtomicReference<String> authorization = new AtomicReference<>();
        AtomicReference<String> requestBody = new AtomicReference<>();
        server.createContext("/chat/completions", exchange -> {
            authorization.set(exchange.getRequestHeaders().getFirst("Authorization"));
            requestBody.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] response = "{\"choices\":[{\"message\":{\"content\":\"OK\"}}]}".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("content-type", "application/json");
            exchange.sendResponseHeaders(200, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });
        server.start();
        try {
            int port = server.getAddress().getPort();
            // 缺少 API 地址/模型
            ResponseEntity<String> missing = post("/api/settings/ai/test", Map.of("configId", "", "baseUrl", "", "model", ""));
            assertEquals(HttpStatus.BAD_REQUEST, missing.getStatusCode());
            assertEquals("请先填写 API 地址和模型名", json(missing).get("error").asText());

            Map<String, Object> draft = new LinkedHashMap<>();
            draft.put("configId", "");
            draft.put("baseUrl", "http://127.0.0.1:" + port);
            draft.put("model", "stub-model");
            draft.put("apiKey", "sk-stub-key-123");
            ResponseEntity<String> response = post("/api/settings/ai/test", draft);
            assertEquals(HttpStatus.OK, response.getStatusCode(), String.valueOf(response.getBody()));
            JsonNode data = json(response).get("data");
            assertTrue(data.get("ok").asBoolean());
            assertEquals("stub-model", data.get("model").asText());
            assertEquals("OK", data.get("reply").asText());
            assertEquals("Bearer sk-stub-key-123", authorization.get());
            assertTrue(requestBody.get().contains("\"model\":\"stub-model\""));
            assertTrue(requestBody.get().contains("回复 OK"));
            assertFalse(response.getBody().contains("sk-stub-key-123"));
        } finally {
            server.stop(0);
        }
    }
}
