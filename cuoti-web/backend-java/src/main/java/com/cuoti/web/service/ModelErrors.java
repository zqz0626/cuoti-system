package com.cuoti.web.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * 模型请求错误的中文包装（Node lib/model-errors.js 的 Java 迁移）。
 * 覆盖 HTTP 错误、网络错误、超时、无效响应、空响应、无效 JSON，并脱敏密钥。
 */
public final class ModelErrors {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final Map<Integer, String> STATUS_MESSAGES = new LinkedHashMap<>();
    private static final Map<String, String> ISSUE_MESSAGES = new LinkedHashMap<>();

    private static final Pattern AUTH = Pattern.compile(
            "invalid[_ -]?api[_ -]?key|incorrect api key|api key.*(?:invalid|missing|incorrect|not found|empty)|unauthorized|authentication|invalid token|token.*(?:expired|invalid)|expired.*token|未提供.*(?:令牌|token)|令牌.*(?:无效|过期|缺失|错误)|密钥.*(?:无效|过期|错误|缺失)|认证失败",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern QUOTA = Pattern.compile(
            "insufficient[_ -]?quota|quota|billing|credit|balance|payment|余额不足|额度.*(?:不足|用尽|用完|超)|欠费|请充值|超过.*额度",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern RATE = Pattern.compile(
            "rate[_ -]?limit|too many requests|请求.*(?:频繁|过多)|调用频率|频率限制|限流", Pattern.CASE_INSENSITIVE);
    private static final Pattern CONTEXT = Pattern.compile(
            "context[_ -]?length|maximum context|too many tokens|token limit|上下文.*(?:超|长|限制)|内容.*过长|input.*too long",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern IMAGE = Pattern.compile("\\bimage|\\bvision|multimodal|图片|图像|视觉", Pattern.CASE_INSENSITIVE);
    private static final Pattern POLICY = Pattern.compile(
            "content[_ -]?policy|content[_ -]?filter|safety|moderation|high risk|敏感|违规内容|审核不通过|内容审核",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern MODEL = Pattern.compile(
            "model.*(?:does not exist|not found|not exist|unknown|unavailable|not supported)|unknown model|no available.*(?:model|channel)|无可用渠道|模型.*(?:不存在|未找到|不可用|不支持|错误)|找不到.*模型",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern JSON_ISSUE = Pattern.compile("\\bjson\\b|结构化|parse.*(?:error|fail)|解析失败", Pattern.CASE_INSENSITIVE);

    static {
        STATUS_MESSAGES.put(400, "模型服务认为这次请求有问题。请检查模型名、接口地址和请求参数是否匹配当前配置。");
        STATUS_MESSAGES.put(401, "模型服务拒绝了登录凭证。请检查 API Key 是否正确、是否过期，或是否复制完整。");
        STATUS_MESSAGES.put(402, "模型账户余额不足或额度已用完。请充值、检查账户额度，或换一个可用的模型配置。");
        STATUS_MESSAGES.put(403, "模型服务拒绝了访问。请检查 API Key 是否有这个模型的权限，以及模型名和接口地址是否正确。");
        STATUS_MESSAGES.put(404, "找不到模型接口或模型。请检查 API 地址是否写对（兼容 OpenAI 的地址通常以 /v1 结尾），以及模型名是否存在。");
        STATUS_MESSAGES.put(405, "模型接口不接受当前的请求方式。请检查 API 地址是否填成了网页地址。");
        STATUS_MESSAGES.put(408, "模型服务响应超时。请稍后重试。");
        STATUS_MESSAGES.put(413, "请求内容太大。请减少图片数量，或缩短题目和提示词后再试。");
        STATUS_MESSAGES.put(422, "模型服务无法处理这次的请求参数。请检查模型名和接口配置。");
        STATUS_MESSAGES.put(429, "模型服务限制了调用。请稍等一会儿再试，并检查账户的调用频率和额度。");
        ISSUE_MESSAGES.put("auth", "模型服务的 API Key 无效、已过期，或没有通过认证。请到“AI 设置”重新填写正确的 API Key 后重试。");
        ISSUE_MESSAGES.put("quota", "模型账户余额不足或调用额度已用完。请充值、检查账户额度，或换一个可用的模型配置。");
        ISSUE_MESSAGES.put("rate", "请求太频繁，模型服务暂时限制了调用。请等一会儿再试；如果一直出现，请检查账户的并发或频率限制。");
        ISSUE_MESSAGES.put("context", "题目或提示词太长了，超出了模型的上下文限制。请减少图片数量或缩短题目，或换一个支持更长上下文的模型。");
        ISSUE_MESSAGES.put("image", "模型无法处理这张图片。请确认当前模型支持图片输入、图片没有损坏；也可以换支持视觉的模型，或改用文字题目。");
        ISSUE_MESSAGES.put("policy", "模型服务拒绝了这次内容。请检查题目或图片是否包含不适合的内容，或调整提示词后再试。");
        ISSUE_MESSAGES.put("model", "模型服务找不到这个模型或可用渠道。请检查模型名是否拼写正确，以及接口地址能否提供这个模型。");
        ISSUE_MESSAGES.put("json", "模型返回的内容不是有效的结构化结果。请重试；如果反复出现，可以换一个更稳定的模型，并确认提示词要求只输出 JSON。");
    }

    private ModelErrors() {
    }

    private record Provider(String message, String code, String type) {
    }

    private static String cleanText(Object value) {
        return Values.text(value).replace("\u0000", " ").replaceAll("\\s+", " ").trim();
    }

    private static String truncate(Object value, int limit) {
        String text = cleanText(value);
        return text.length() > limit ? text.substring(0, limit - 1) + "…" : text;
    }

    static String redactSecrets(Object value) {
        String text = Values.text(value);
        text = text.replaceAll("\\bsk-[A-Za-z0-9_-]{4,}\\b", "sk-***");
        text = text.replaceAll("(?i)\\bBearer\\s+[A-Za-z0-9._~+/=-]{8,}\\b", "Bearer ***");
        text = text.replaceAll("(?i)((?:api[_-]?key|access[_-]?token|authorization)[\"']?\\s*[:=]\\s*[\"']?)[A-Za-z0-9._~+/=-]{8,}", "$1***");
        return text;
    }

    static Provider parseProviderError(Object value) {
        if (value instanceof Map<?, ?> map) {
            Object error = map.get("error");
            if (error instanceof String text) {
                return new Provider(cleanText(text), cleanText(firstTruthy(map.get("code"), map.get("error_code"))), cleanText(map.get("type")));
            }
            if (error instanceof Map<?, ?> errorMap) {
                Object nested = errorMap.get("error");
                String message = cleanText(firstTruthy(errorMap.get("message"), errorMap.get("msg"), errorMap.get("detail"),
                        nested instanceof String ? nested : ""));
                String code = cleanText(firstTruthy(errorMap.get("code"), errorMap.get("type"), map.get("code")));
                return new Provider(message, code, cleanText(errorMap.get("type")));
            }
            String message = cleanText(firstTruthy(map.get("message"), map.get("msg"), map.get("detail")));
            return new Provider(message, cleanText(map.get("code")), cleanText(map.get("type")));
        }
        String text = value == null ? "" : String.valueOf(value).trim();
        if (text.isEmpty()) return new Provider("", "", "");
        try {
            return parseProviderError(MAPPER.readValue(text, Object.class));
        } catch (Exception ignored) {
        }
        for (String line : text.split("\\r?\\n")) {
            String candidate = line.trim().replaceFirst("(?i)^data:\\s*", "");
            if (!candidate.startsWith("[") && !candidate.startsWith("{")) continue;
            try {
                return parseProviderError(MAPPER.readValue(candidate, Object.class));
            } catch (Exception ignored) {
            }
        }
        String plain = text
                .replaceAll("(?is)<script[\\s\\S]*?</script>", " ")
                .replaceAll("(?is)<style[\\s\\S]*?</style>", " ")
                .replaceAll("<[^>]+>", " ")
                .replaceAll("(?i)&nbsp;", " ")
                .replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
                .replace("&quot;", "\"").replace("&#39;", "'");
        return new Provider(cleanText(plain).substring(0, Math.min(500, cleanText(plain).length())), "", "");
    }

    private static Object firstTruthy(Object... values) {
        for (Object value : values) if (Values.truthy(value)) return value;
        return "";
    }

    private static String classifyProviderIssue(Provider provider) {
        String text = (provider.message() + " " + provider.code() + " " + provider.type()).toLowerCase();
        if (AUTH.matcher(text).find()) return "auth";
        if (QUOTA.matcher(text).find()) return "quota";
        if (RATE.matcher(text).find()) return "rate";
        if (CONTEXT.matcher(text).find()) return "context";
        if (IMAGE.matcher(text).find()) return "image";
        if (POLICY.matcher(text).find()) return "policy";
        if (MODEL.matcher(text).find()) return "model";
        if (JSON_ISSUE.matcher(text).find()) return "json";
        return "";
    }

    public static String formatHttpError(int status, String rawBody) {
        Provider provider = parseProviderError(rawBody);
        String issue = classifyProviderIssue(provider);
        String fallback = status >= 500 ? "模型服务暂时出错。请稍后重试，或换一个模型配置。"
                : status >= 400 ? "模型服务没有接受这次请求。请检查模型名、接口地址和参数设置。" : "模型服务返回了错误。";
        String base = ISSUE_MESSAGES.containsKey(issue) ? ISSUE_MESSAGES.get(issue)
                : STATUS_MESSAGES.containsKey(status) ? STATUS_MESSAGES.get(status) : fallback;
        base = base.replaceFirst("。$", "");
        String code = !provider.code().isEmpty() && provider.code().length() <= 48 ? "，" + provider.code() : "";
        String message = status > 0 ? base + "（HTTP " + status + code + "）" : base + "。";
        if (issue.isEmpty() && !provider.message().isEmpty()) {
            message += "；服务返回：" + truncate(redactSecrets(provider.message()), 180);
        }
        return message;
    }

    public static String formatNetworkError(Throwable error, Integer timeoutSeconds) {
        if (error instanceof java.net.http.HttpTimeoutException) {
            return formatTimeoutError(timeoutSeconds == null ? 0 : timeoutSeconds);
        }
        String message = error == null || error.getMessage() == null ? "" : error.getMessage();
        String text = message.toLowerCase();
        if (text.contains("unknownhost") || text.contains("enotfound") || text.contains("eai_again")) {
            return "找不到模型服务的地址。请检查 API 地址是否写错，或网络/DNS 是否正常。";
        }
        if (text.contains("connection refused") || text.contains("econnrefused")) {
            return "模型服务拒绝了连接。请检查 API 地址和端口是否正确，并确认对应服务正在运行。";
        }
        if (text.contains("cert") || text.contains("ssl") || text.contains("tls")) {
            return "模型服务的 HTTPS 证书校验失败。请检查 API 地址和网络代理设置。";
        }
        if (text.contains("timed out") || text.contains("timeout") || text.contains("reset") || text.contains("econnreset")) {
            return "和模型服务的连接超时或被中断。请检查网络或代理后重试；如果经常出现，可能是模型服务暂时不稳定。";
        }
        return "无法连接到模型服务。请检查网络、代理和 API 地址后重试。";
    }

    public static String formatTimeoutError(int seconds) {
        String within = seconds > 0 ? "在 " + seconds + " 秒内没有响应" : "响应超时";
        return "模型服务" + within + "。请稍后重试；如果题目或图片较多，可以精简内容，或换一个更快的模型。";
    }

    public static String formatInvalidResponse(int status) {
        String code = status > 0 ? "（HTTP " + status + "）" : "";
        return "模型接口返回了无法识别的响应" + code + "。请检查 API 地址是否填写正确（兼容 OpenAI 的地址通常以 /v1 结尾），或稍后重试。";
    }

    public static String formatEmptyResponse() {
        return "模型没有返回任何内容。请稍后重试；如果一直为空，可以换一个模型配置，或检查服务商的接口是否兼容。";
    }

    public static String formatInvalidJson() {
        return "模型返回的内容无法解析成所需的结构。请重试；如果反复出现，请换一个更稳定的模型，并检查提示词是否要求只输出 JSON、不要附加说明。";
    }

    /** 从 JSON 响应体中提取 choices[0].message.content；没有内容返回空字符串。 */
    public static String messageContent(JsonNode body) {
        if (body == null) return "";
        return body.path("choices").path(0).path("message").path("content").asText("");
    }
}
