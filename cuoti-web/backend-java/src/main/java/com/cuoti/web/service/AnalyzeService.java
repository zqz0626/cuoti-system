package com.cuoti.web.service;

import com.cuoti.web.web.ApiException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Service;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * 录入草稿分析（Node lib/intake.js 的 analyzeDraft / aiAnalysis / localAnalysis）。
 * 配置了多模态模型时先调 AI；AI 失败或未配置且题面有文字时退回本地规则草稿（并带 aiError）；
 * 只有图片、没有文字时必须有 AI（否则给出可理解的中文错误）。
 */
@Service
public class AnalyzeService {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final List<String> DIFFICULTIES = List.of("易", "中", "难");
    private static final List<CauseRule> CAUSE_RULES = List.of(
            new CauseRule(Pattern.compile("计算|乘方|去括号|移项|化简|代入|消元"), "计算失误"),
            new CauseRule(Pattern.compile("审题|看错|条件|单位|范围"), "审题偏差"),
            new CauseRule(Pattern.compile("证明|不会|辅助线|判定|构造"), "思路不会"),
            new CauseRule(Pattern.compile("公式|定理|判别式|性质"), "公式定理记错"),
            new CauseRule(Pattern.compile("分类|多种情况|讨论"), "分类讨论遗漏"),
            new CauseRule(Pattern.compile("图像|图象|坐标|数形"), "数形结合不足")
    );

    private record CauseRule(Pattern pattern, String cause) {
    }

    private final AiConfigService aiConfig;
    private final AnalysisPrompts analysisPrompts;
    private final AnalysisService analysis;
    private final JsonNode taxonomy;

    public AnalyzeService(AiConfigService aiConfig, AnalysisPrompts analysisPrompts, AnalysisService analysis) {
        this.aiConfig = aiConfig;
        this.analysisPrompts = analysisPrompts;
        this.analysis = analysis;
        try (InputStream in = getClass().getClassLoader().getResourceAsStream("taxonomy.json")) {
            if (in == null) throw new IllegalStateException("缺少资源 taxonomy.json");
            this.taxonomy = MAPPER.readTree(in);
        } catch (Exception error) {
            throw new IllegalStateException("读取分类数据失败", error);
        }
    }

    /** POST /api/analyze 的数据：返回 { mode:"ai"|"local", ... }（失败时可能带 aiError）。 */
    public Map<String, Object> analyzeDraft(String ownerId, Map<String, Object> payload) {
        Map<String, Object> body = payload == null ? Map.of() : payload;
        boolean hasQuestion = body.get("question") instanceof String text && !text.isEmpty();
        try {
            Map<String, Object> ai = aiAnalysis(ownerId, body);
            if (ai != null) return ai;
        } catch (ApiException error) {
            if (!hasQuestion) throw new ApiException(500, "图片分析失败：" + error.getMessage());
            Map<String, Object> local = localAnalysis(body);
            local.put("aiError", error.getMessage());
            return local;
        }
        if (!hasQuestion) throw new ApiException(500, "图片分析需要配置多模态模型（CUOTI_AI_*）");
        return localAnalysis(body);
    }

    private Map<String, Object> aiAnalysis(String ownerId, Map<String, Object> payload) {
        Map<String, Object> config = aiConfig.resolveRuntimeConfig(ownerId, Values.text(payload.get("configId")));
        if (!Boolean.TRUE.equals(config.get("enabled"))) return null;
        String grade = Values.text(payload.get("grade"));
        List<JsonNode> topics = topicsFor(grade);
        StringBuilder topicsText = new StringBuilder();
        for (JsonNode topic : topics) {
            if (topicsText.length() > 0) topicsText.append("；");
            topicsText.append(topic.path("id").asText("")).append(':').append(topic.path("name").asText("")).append('(');
            List<String> points = stringList(topic.get("points"));
            topicsText.append(String.join("、", points)).append(')');
        }
        Map<String, Object> input = new LinkedHashMap<>(payload);
        input.put("topicsText", topicsText.toString());
        Map<String, Object> settings = aiConfig.promptSettings(ownerId);
        Map<String, Object> built;
        try {
            built = analysisPrompts.buildIntakePrompt(input, settings,
                    Values.text(payload.get("promptOverride")), Values.text(payload.get("standardId")));
        } catch (IllegalArgumentException error) {
            throw new ApiException(400, error.getMessage());
        }
        List<Object> messageContent = new ArrayList<>();
        Map<String, Object> textPart = new LinkedHashMap<>();
        textPart.put("type", "text");
        textPart.put("text", built.get("text"));
        messageContent.add(textPart);
        if (built.get("images") instanceof List<?> images) {
            for (Object rawImage : images) {
                if (!(rawImage instanceof Map<?, ?> image)) continue;
                String role = Values.text(image.get("role"));
                Map<String, Object> labelPart = new LinkedHashMap<>();
                labelPart.put("type", "text");
                labelPart.put("text", "【图片：" + ("student_answer".equals(role) ? "学生错误答案图片" : "题目图片") + "】");
                messageContent.add(labelPart);
                Map<String, Object> imagePart = new LinkedHashMap<>();
                imagePart.put("type", "image_url");
                Map<String, Object> imageUrl = new LinkedHashMap<>();
                imageUrl.put("url", image.get("url"));
                imagePart.put("image_url", imageUrl);
                messageContent.add(imagePart);
            }
        }
        Map<String, Object> systemMessage = new LinkedHashMap<>();
        systemMessage.put("role", "system");
        systemMessage.put("content", built.get("system"));
        Map<String, Object> userMessage = new LinkedHashMap<>();
        userMessage.put("role", "user");
        userMessage.put("content", messageContent);
        List<Object> messages = new ArrayList<>();
        messages.add(systemMessage);
        messages.add(userMessage);
        Map<String, Object> requestBody = new LinkedHashMap<>();
        requestBody.put("model", config.get("model"));
        requestBody.put("messages", messages);
        requestBody.put("temperature", built.get("temperature"));
        String content = analysis.complete(config, requestBody, AnalysisService.MODEL_TIMEOUT_SECONDS);
        Object parsedObject = AnalysisService.parseModelJson(content);
        Map<String, Object> parsed = parsedObject instanceof Map<?, ?> map ? Values.map(map) : Map.of();

        JsonNode matched = null;
        String wantedId = Values.text(parsed.get("topic_id"));
        String wantedName = Values.text(parsed.get("topic"));
        for (JsonNode topic : topics) {
            if (!wantedId.isEmpty() && wantedId.equals(topic.path("id").asText(""))) {
                matched = topic;
                break;
            }
        }
        if (matched == null && !wantedName.isEmpty()) {
            for (JsonNode topic : topics) {
                if (wantedName.equals(topic.path("name").asText(""))) {
                    matched = topic;
                    break;
                }
            }
        }
        String topicId = matched != null ? matched.path("id").asText("") : Values.text(parsed.get("topic_id"));
        String topicName = matched != null ? matched.path("name").asText("") : warnedName(parsed);
        String point = Values.text(parsed.get("point"));
        if (point.isEmpty() && matched != null) {
            List<String> points = stringList(matched.get("points"));
            if (!points.isEmpty()) point = points.get(0);
        }
        String cause = Values.text(parsed.get("cause"));
        if (cause.isEmpty()) cause = "概念不清";
        String difficulty = Values.text(parsed.get("difficulty"));
        if (!DIFFICULTIES.contains(difficulty)) difficulty = "中";
        List<Map<String, Object>> steps = normalizeSteps(parsed.get("steps"));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("mode", "ai");
        out.put("question", Values.text(parsed.get("question")));
        out.put("topic_id", topicId);
        out.put("topic", topicName);
        out.put("point", point);
        out.put("cause", cause);
        out.put("difficulty", difficulty);
        out.put("answer", Values.text(parsed.get("answer")));
        out.put("analysis", Values.text(parsed.get("analysis")));
        out.put("steps", steps);
        out.put("confidence", Values.text(parsed.get("confidence")));
        return out;
    }

    private static String warnedName(Map<String, Object> parsed) {
        return Values.text(parsed.get("topic"));
    }

    private static List<Map<String, Object>> normalizeSteps(Object rawSteps) {
        List<Map<String, Object>> steps = new ArrayList<>();
        if (!(rawSteps instanceof List<?> list)) return steps;
        int index = 0;
        for (Object raw : list) {
            int number = index + 1;
            index++;
            String title;
            String detail;
            if (raw instanceof String text) {
                title = "第 " + number + " 步";
                detail = text;
            } else if (raw instanceof Map<?, ?> map) {
                String t = Values.text(map.get("title"));
                title = t.isEmpty() ? "第 " + number + " 步" : t;
                detail = Values.text(map.get("detail"));
            } else {
                title = "第 " + number + " 步";
                detail = "";
            }
            if (detail.isEmpty()) continue;
            Map<String, Object> step = new LinkedHashMap<>();
            step.put("title", title);
            step.put("detail", detail);
            steps.add(step);
        }
        return steps;
    }

    /** Node localAnalysis：按年级和题目关键词匹配专题/知识点，按信号词判断错因和难度。 */
    Map<String, Object> localAnalysis(Map<String, Object> payload) {
        String grade = Values.text(payload.get("grade"));
        String question = Values.text(payload.get("question"));
        String q = question.replaceAll("\\s+", "");
        JsonNode allTopics = taxonomy.path("topics");
        List<JsonNode> filtered = new ArrayList<>();
        for (JsonNode topic : allTopics) {
            if (grade.isEmpty() || grade.equals(topic.path("grade").asText(""))) filtered.add(topic);
        }
        List<JsonNode> topics = filtered;
        JsonNode bestTopic = topics.isEmpty() ? (allTopics.size() > 0 ? allTopics.get(0) : null) : topics.get(0);
        String bestPoint = bestTopic == null ? "" : firstPoint(bestTopic);
        int bestScore = 0;
        for (JsonNode topic : topics) {
            for (String point : stringList(topic.get("points"))) {
                String normalized = point.replaceAll("\\s+", "");
                int score = !normalized.isEmpty() && q.contains(normalized) ? normalized.length() : 0;
                if (score > bestScore) {
                    bestScore = score;
                    bestTopic = topic;
                    bestPoint = point;
                }
            }
            List<String> aliases = new ArrayList<>();
            aliases.add(topic.path("name").asText(""));
            aliases.addAll(stringList(topic.get("aliases")));
            for (String alias : aliases) {
                if (alias.isEmpty()) continue;
                String normalized = alias.replaceAll("\\s+", "");
                if (!normalized.isEmpty() && q.contains(normalized)) {
                    int score = normalized.length();
                    if (score > bestScore) {
                        bestScore = score;
                        bestTopic = topic;
                        String first = firstPoint(topic);
                        if (!first.isEmpty()) bestPoint = first;
                    }
                }
            }
        }
        String cause = "概念不清";
        for (CauseRule rule : CAUSE_RULES) {
            if (rule.pattern().matcher(question).find()) {
                cause = rule.cause();
                break;
            }
        }
        String difficulty = "中";
        if (Pattern.compile("证明|综合|动点|最值|压轴").matcher(question).find()) difficulty = "难";
        else if (Pattern.compile("计算|直接|求值").matcher(question).find()) difficulty = "易";
        String topicName = bestTopic == null ? "" : bestTopic.path("name").asText("");
        String topicId = bestTopic == null ? "" : bestTopic.path("id").asText("");
        List<Map<String, Object>> steps = new ArrayList<>();
        Map<String, Object> step1 = new LinkedHashMap<>();
        step1.put("title", "识别专题");
        step1.put("detail", "按" + (grade.isEmpty() ? "当前" : grade) + "年级和题目关键词，匹配到「"
                + (topicName.isEmpty() ? "未分类" : topicName) + "」。");
        steps.add(step1);
        Map<String, Object> step2 = new LinkedHashMap<>();
        step2.put("title", "判断错因");
        step2.put("detail", "题目里出现了与「" + cause + "」相关的信号词。");
        steps.add(step2);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("mode", "local");
        out.put("topic_id", topicId);
        out.put("topic", topicName);
        out.put("point", bestPoint);
        out.put("cause", cause);
        out.put("difficulty", difficulty);
        out.put("answer", Values.text(payload.get("answer")));
        out.put("analysis", Values.text(payload.get("analysis")));
        out.put("steps", steps);
        out.put("title", topicName.isEmpty() ? "未分类" : topicName);
        return out;
    }

    private List<JsonNode> topicsFor(String grade) {
        List<JsonNode> topics = new ArrayList<>();
        for (JsonNode topic : taxonomy.path("topics")) {
            if (grade.isEmpty() || grade.equals(topic.path("grade").asText(""))) topics.add(topic);
        }
        return topics;
    }

    private static String firstPoint(JsonNode topic) {
        List<String> points = stringList(topic.get("points"));
        return points.isEmpty() ? "" : points.get(0);
    }

    private static List<String> stringList(JsonNode node) {
        List<String> out = new ArrayList<>();
        if (node != null && node.isArray()) {
            for (JsonNode item : node) out.add(item.asText(""));
        }
        return out;
    }
}
