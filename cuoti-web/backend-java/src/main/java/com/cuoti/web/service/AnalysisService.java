package com.cuoti.web.service;

import com.cuoti.web.web.ApiException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.Semaphore;

/**
 * AI 分析调用（Node lib/analysis.js 的 Java 迁移）：
 * 解析当前账号的模型配置 → 构建分析消息（含标准/大纲/占位符/图片）→ 调 OpenAI 兼容 /chat/completions → 解析 JSON。
 * 并发上限由 CUOTI_AI_CONCURRENCY（默认 3）控制，单次请求超时 120 秒。
 * 上游错误统一转换为中文可读信息（见 ModelErrors），不把原始密钥/响应暴露给前端。
 */
@Service
public class AnalysisService {

    public static final int MODEL_TIMEOUT_SECONDS = 120;
    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final HttpClient HTTP = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(15)).build();

    private final AiConfigService aiConfig;
    private final AnalysisPrompts analysisPrompts;
    private final Semaphore limiter;

    public AnalysisService(AiConfigService aiConfig, AnalysisPrompts analysisPrompts, Environment env) {
        this.aiConfig = aiConfig;
        this.analysisPrompts = analysisPrompts;
        int max = 3;
        String raw = env.getProperty("cuoti.ai-concurrency");
        if (raw == null || raw.isBlank()) raw = env.getProperty("CUOTI_AI_CONCURRENCY");
        if (raw != null && !raw.isBlank()) {
            try {
                int parsed = Integer.parseInt(raw.trim());
                if (parsed > 0) max = parsed;
            } catch (NumberFormatException ignored) {
            }
        }
        this.limiter = new Semaphore(max, true);
    }

    /**
     * 运行一次 AI 分析，返回与 Node runAnalysis 相同的扁平结构：
     * { ok:true, scenario, mode:"ai", model, data }。
     */
    public Map<String, Object> runAnalysis(String ownerId, Map<String, Object> input) {
        Map<String, Object> config = aiConfig.resolveRuntimeConfig(ownerId, Values.text(input.get("configId")));
        if (!Boolean.TRUE.equals(config.get("enabled"))) {
            throw new ApiException(500, "还没有配置分析模型，请先在设置里填写 API 地址、模型和 Key");
        }
        Map<String, Object> settings = aiConfig.promptSettings(ownerId);
        Map<String, Object> built;
        try {
            built = analysisPrompts.buildAnalysisMessages(input, settings,
                    Values.text(input.get("promptOverride")), Values.text(input.get("standardId")));
        } catch (IllegalArgumentException error) {
            throw new ApiException(400, error.getMessage());
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("model", config.get("model"));
        body.put("messages", built.get("messages"));
        body.put("temperature", built.get("temperature"));
        String content = complete(config, body, MODEL_TIMEOUT_SECONDS);
        Object data = parseModelJson(content);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("scenario", built.get("scenario"));
        out.put("mode", "ai");
        out.put("model", config.get("model"));
        out.put("data", data);
        return out;
    }

    /**
     * 调用 /chat/completions 并返回模型消息内容（字符串）。失败时抛出带中文说明的 ApiException。
     * config 为 AiConfigService.resolveRuntimeConfig 返回的内部配置（含 apiKey，只在服务端使用）。
     */
    public String complete(Map<String, Object> config, Map<String, Object> body, int timeoutSeconds) {
        String baseUrl = Values.text(config.get("baseUrl")).replaceAll("/+$", "");
        String requestJson;
        try {
            requestJson = MAPPER.writeValueAsString(body);
        } catch (Exception error) {
            throw new IllegalStateException("无法序列化模型请求", error);
        }
        boolean acquired = false;
        try {
            limiter.acquire();
            acquired = true;
            HttpRequest request = HttpRequest.newBuilder(URI.create(baseUrl + "/chat/completions"))
                    .timeout(Duration.ofSeconds(timeoutSeconds))
                    .header("Content-Type", "application/json")
                    .header("Authorization", "Bearer " + Values.text(config.get("apiKey")))
                    .POST(HttpRequest.BodyPublishers.ofString(requestJson, StandardCharsets.UTF_8))
                    .build();
            HttpResponse<String> response;
            try {
                response = HTTP.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            } catch (HttpTimeoutException error) {
                throw new ApiException(500, ModelErrors.formatTimeoutError(timeoutSeconds));
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
                throw new ApiException(500, ModelErrors.formatTimeoutError(timeoutSeconds));
            } catch (Exception error) {
                throw new ApiException(500, ModelErrors.formatNetworkError(error, timeoutSeconds));
            }
            int status = response.statusCode();
            String rawBody = response.body() == null ? "" : response.body();
            if (status < 200 || status >= 300) {
                throw new ApiException(500, ModelErrors.formatHttpError(status, rawBody));
            }
            JsonNode json;
            try {
                json = MAPPER.readTree(rawBody);
            } catch (Exception error) {
                throw new ApiException(500, ModelErrors.formatInvalidResponse(status));
            }
            if (json == null || !json.isObject()) {
                throw new ApiException(500, ModelErrors.formatInvalidResponse(status));
            }
            JsonNode errorNode = json.get("error");
            if (errorNode != null && !errorNode.isNull() && !errorNode.isMissingNode()
                    && !(errorNode.isTextual() && errorNode.asText().isEmpty())) {
                throw new ApiException(500, ModelErrors.formatHttpError(status, rawBody));
            }
            String content = ModelErrors.messageContent(json);
            if (content == null || content.trim().isEmpty()) {
                throw new ApiException(500, ModelErrors.formatEmptyResponse());
            }
            return content;
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new ApiException(500, ModelErrors.formatTimeoutError(timeoutSeconds));
        } finally {
            if (acquired) limiter.release();
        }
    }

    /** 解析模型返回的 JSON（去掉 ```json 代码围栏，取第一个 { 到最后一个 } 之间）。 */
    public static Object parseModelJson(String content) {
        String raw = content == null ? "" : content.trim();
        String unfenced = raw.replaceFirst("(?i)^```(?:json)?\\s*", "")
                .replaceFirst("(?is)```\\s*$", "").trim();
        int start = unfenced.indexOf('{');
        int end = unfenced.lastIndexOf('}');
        if (start < 0 || end < 0) throw new ApiException(500, ModelErrors.formatInvalidJson());
        try {
            return MAPPER.readValue(unfenced.substring(start, end + 1), Object.class);
        } catch (Exception error) {
            throw new ApiException(500, ModelErrors.formatInvalidJson());
        }
    }
}
