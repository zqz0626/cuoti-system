package com.cuoti.web.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Node lib/analysis-prompts.js 中消息拼装部分的 Java 迁移：
 * renderPromptTemplate / buildValues / normalizeImages / buildAnalysisMessages / buildIntakePrompt / listScenarios。
 * 默认提示词与标准来自 PromptDefaults（analysis-prompts-defaults.json），用户自定义项来自 PromptSettingsService.resolve()。
 */
@Component
public class AnalysisPrompts {

    public static final String SYSTEM_ANCHOR =
            "你是一名严谨的初中数学教学分析助手。请严格遵循用户消息里的分析标准和场景提示词，只输出要求的 JSON。";
    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final Pattern SLOT = Pattern.compile("\\{\\{\\s*([a-zA-Z0-9_]+)\\s*\\}\\}");
    private static final Pattern STANDARD_SLOT = Pattern.compile("\\{\\{\\s*standard\\s*\\}\\}");
    private static final Pattern IMAGE_DATA = Pattern.compile(
            "(?i)^data:image/(?:png|jpeg|jpg|webp|gif);base64,.+", Pattern.DOTALL);
    private static final Pattern IMAGE_HTTP = Pattern.compile("(?i)^https?://\\S+");

    private final PromptDefaults defaults;

    public AnalysisPrompts(PromptDefaults defaults) {
        this.defaults = defaults;
    }

    public static String renderPromptTemplate(String template, Map<String, Object> values) {
        if (template == null) return "";
        Matcher matcher = SLOT.matcher(template);
        StringBuilder out = new StringBuilder();
        while (matcher.find()) {
            String key = matcher.group(1);
            String replacement = values.containsKey(key) ? String.valueOf(values.get(key)) : matcher.group(0);
            matcher.appendReplacement(out, Matcher.quoteReplacement(replacement));
        }
        matcher.appendTail(out);
        return out.toString();
    }

    /** GET /api/analysis/scenarios 的列表（Node listScenarios）。 */
    public List<Map<String, Object>> listScenarios(Map<String, Object> settings) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map.Entry<String, Map<String, Object>> entry : defaults.scenarios().entrySet()) {
            Map<String, Object> definition = entry.getValue();
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", entry.getKey());
            item.put("label", Values.text(definition.get("label")));
            item.put("description", Values.text(definition.get("description")));
            item.put("requiresImages", definition.getOrDefault("requiresImages", new ArrayList<>()));
            item.put("imageRoles", defaults.imageRoles());
            out.add(item);
        }
        return out;
    }

    private String textValue(Object value, String fallback) {
        if (value == null) return fallback;
        String text = String.valueOf(value).trim();
        return text.isEmpty() ? fallback : text;
    }

    private String imageManifest(List<Map<String, Object>> images) {
        if (images.isEmpty()) return "（没有图片输入）";
        Map<String, Object> roles = defaults.imageRoles();
        StringBuilder out = new StringBuilder();
        for (int index = 0; index < images.size(); index++) {
            Map<String, Object> image = images.get(index);
            String role = Values.text(image.get("role")).isEmpty() ? "other" : Values.text(image.get("role"));
            String label = Values.truthy(roles.get(role)) ? String.valueOf(roles.get(role)) : (role.isEmpty() ? "图片" : role);
            String caption = Values.text(image.get("caption"));
            if (index > 0) out.append('\n');
            out.append(index + 1).append(". ").append(role).append("：").append(label);
            if (!caption.isEmpty()) out.append("，").append(caption);
        }
        return out.toString();
    }

    private String dataBlock(Map<String, Object> input) {
        Object data = input.get("data");
        if (!Values.truthy(data)) return "（无结构化数据）";
        String text;
        if (data instanceof String string) text = string;
        else {
            try {
                text = MAPPER.writeValueAsString(data);
            } catch (Exception error) {
                text = String.valueOf(data);
            }
        }
        return text.length() > 120000 ? text.substring(0, 120000) : text;
    }

    private Map<String, Object> buildValues(Map<String, Object> input, List<Map<String, Object>> images) {
        Map<String, Object> values = new LinkedHashMap<>();
        values.put("student", textValue(input.get("student"), "未提供"));
        values.put("grade", textValue(input.get("grade"), "未提供"));
        values.put("question", textValue(input.get("question"), "（未提供，请从题目图读题）"));
        values.put("answer", textValue(input.get("answer"), "（未提供）"));
        values.put("correctAnswer", textValue(input.get("correctAnswer"), "（未提供）"));
        values.put("note", textValue(input.get("note"), "无"));
        values.put("point", textValue(input.get("point"), "未提供"));
        values.put("cause", textValue(input.get("cause"), "未提供"));
        values.put("source", textValue(input.get("source"), ""));
        values.put("count", textValue(input.get("count"), "3"));
        values.put("start", textValue(input.get("start"), "未提供"));
        values.put("end", textValue(input.get("end"), "未提供"));
        values.put("topics", textValue(input.get("topicsText"), "（未提供）"));
        values.put("data", dataBlock(input));
        values.put("images", imageManifest(images));
        return values;
    }

    /** 图片清洗：字符串按位置标记 question/page；对象保留 role/url/caption；只保留 data:image 与 http(s)。 */
    List<Map<String, Object>> normalizeImages(Object rawImages) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (!(rawImages instanceof List<?> list)) return out;
        int index = 0;
        for (Object raw : list) {
            int position = index++;
            String role;
            String url;
            String caption;
            if (raw instanceof String text) {
                role = position == 0 ? "question" : "page";
                url = text;
                caption = "";
            } else if (raw instanceof Map<?, ?> map) {
                role = Values.text(map.get("role")).isEmpty() ? "page" : Values.text(map.get("role"));
                url = Values.truthy(map.get("url")) ? Values.text(map.get("url")) : Values.text(map.get("dataUrl"));
                caption = Values.text(map.get("caption"));
            } else continue;
            if (!IMAGE_DATA.matcher(url).matches() && !IMAGE_HTTP.matcher(url).matches()) continue;
            Map<String, Object> image = new LinkedHashMap<>();
            image.put("role", role);
            image.put("url", url);
            image.put("caption", caption);
            out.add(image);
        }
        return out;
    }

    private String selectedStandardText(Map<String, Object> settings, String standardId, String scenarioId) {
        List<Map<String, Object>> standards = PromptSettingsService.listOfMaps(settings.get("standards"));
        Map<String, Object> scenarioDefaults = PromptSettingsService.mapOf(settings.get("scenarioDefaults"));
        String targetId = standardId == null || standardId.isEmpty() ? Values.text(scenarioDefaults.get(scenarioId))
                : standardId;
        if (targetId.isEmpty() && !standards.isEmpty()) targetId = Values.text(standards.get(0).get("id"));
        Map<String, Object> picked = null;
        for (Map<String, Object> item : standards) {
            if (targetId.equals(Values.text(item.get("id"))) && availableStandard(item, scenarioId)) {
                picked = item;
                break;
            }
        }
        if (picked == null) {
            for (Map<String, Object> item : standards) {
                if (availableStandard(item, scenarioId)) {
                    picked = item;
                    break;
                }
            }
        }
        if (picked == null && !standards.isEmpty()) picked = standards.get(0);
        return picked == null ? "" : Values.text(picked.get("value"));
    }

    private static boolean availableStandard(Map<String, Object> item, String scenarioId) {
        String scenario = Values.text(item.get("scenario"));
        return scenarioId == null || scenarioId.isEmpty() || scenario.isEmpty()
                || scenario.equals(scenarioId) || "all".equals(scenario);
    }

    private static String composeUserText(String template, Map<String, Object> values, String standard) {
        String safeTemplate = template == null ? "" : template;
        boolean hasSlot = STANDARD_SLOT.matcher(safeTemplate).find();
        Map<String, Object> withStandard = new LinkedHashMap<>(values);
        withStandard.put("standard", standard);
        String rendered = renderPromptTemplate(safeTemplate, withStandard);
        return hasSlot ? rendered : standard + "\n\n" + rendered;
    }

    private static String effectivePrompt(Map<String, Object> scenario, String promptOverride) {
        if (promptOverride != null && !promptOverride.trim().isEmpty()) return promptOverride;
        String prompt = Values.text(scenario.get("prompt"));
        if (!prompt.trim().isEmpty()) return prompt;
        if (scenario.get("templates") instanceof List<?> templates && !templates.isEmpty()
                && templates.get(0) instanceof Map<?, ?> template) {
            return Values.text(template.get("prompt"));
        }
        return "";
    }

    /**
     * Node buildAnalysisMessages 的 Java 版。返回 { scenario, temperature, messages }。
     * 校验失败抛 IllegalArgumentException（由调用方转换为 400）。
     */
    @SuppressWarnings("unchecked")
    public Map<String, Object> buildAnalysisMessages(Map<String, Object> input, Map<String, Object> settings,
                                                     String promptOverride, String standardId) {
        Map<String, Object> scenarios = PromptSettingsService.mapOf(settings.get("scenarios"));
        String scenarioId = Values.text(input.get("scenario"));
        Object rawScenario = scenarios.get(scenarioId);
        Map<String, Object> scenario = rawScenario instanceof Map<?, ?> map ? (Map<String, Object>) map : null;
        if (scenario == null) throw new IllegalArgumentException("未知分析场景：" + (scenarioId.isEmpty() ? "（空）" : scenarioId));
        List<Map<String, Object>> images = normalizeImages(input.get("images"));
        Map<String, Object> imageRoles = defaults.imageRoles();
        List<String> missing = new ArrayList<>();
        Object requires = scenario.get("requiresImages");
        if (requires instanceof List<?> requiredRoles) {
            for (Object roleRaw : requiredRoles) {
                String role = Values.text(roleRaw);
                boolean found = false;
                for (Map<String, Object> image : images) {
                    if (role.equals(Values.text(image.get("role")))) {
                        found = true;
                        break;
                    }
                }
                if (!found) missing.add(Values.truthy(imageRoles.get(role)) ? String.valueOf(imageRoles.get(role)) : role);
            }
        }
        if (!missing.isEmpty()) throw new IllegalArgumentException("缺少图片：" + String.join("、", missing));
        if (images.size() > 8) throw new IllegalArgumentException("一次最多 8 张图片");
        Map<String, Object> values = buildValues(input, images);
        String standard = selectedStandardText(settings,
                standardId == null || standardId.isEmpty() ? Values.text(input.get("standardId")) : standardId,
                scenarioId);
        String text = composeUserText(effectivePrompt(scenario, promptOverride), values, standard);
        List<Object> content = new ArrayList<>();
        Map<String, Object> textPart = new LinkedHashMap<>();
        textPart.put("type", "text");
        textPart.put("text", text);
        content.add(textPart);
        for (Map<String, Object> image : images) {
            String role = Values.text(image.get("role"));
            Map<String, Object> labelPart = new LinkedHashMap<>();
            labelPart.put("type", "text");
            labelPart.put("text", "【图片：" + (Values.truthy(imageRoles.get(role)) ? imageRoles.get(role) : role) + "】");
            content.add(labelPart);
            Map<String, Object> imagePart = new LinkedHashMap<>();
            imagePart.put("type", "image_url");
            Map<String, Object> imageUrl = new LinkedHashMap<>();
            imageUrl.put("url", image.get("url"));
            imagePart.put("image_url", imageUrl);
            content.add(imagePart);
        }
        Map<String, Object> systemMessage = new LinkedHashMap<>();
        systemMessage.put("role", "system");
        systemMessage.put("content", SYSTEM_ANCHOR);
        Map<String, Object> userMessage = new LinkedHashMap<>();
        userMessage.put("role", "user");
        userMessage.put("content", content);
        List<Object> messages = new ArrayList<>();
        messages.add(systemMessage);
        messages.add(userMessage);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("scenario", scenarioId);
        result.put("temperature", scenario.get("temperature"));
        result.put("messages", messages);
        return result;
    }

    /**
     * Node buildIntakePrompt 的 Java 版（/api/analyze 录入草稿使用）。返回 { system, text, temperature, images }。
     */
    @SuppressWarnings("unchecked")
    public Map<String, Object> buildIntakePrompt(Map<String, Object> input, Map<String, Object> settings,
                                                 String promptOverride, String standardId) {
        Map<String, Object> scenarios = PromptSettingsService.mapOf(settings.get("scenarios"));
        Object rawScenario = scenarios.get("intake");
        Map<String, Object> scenario = rawScenario instanceof Map<?, ?> map ? (Map<String, Object>) map : null;
        if (scenario == null) throw new IllegalArgumentException("缺少录入分析场景");
        List<Map<String, Object>> rawImages = new ArrayList<>();
        if (Values.truthy(input.get("image"))) {
            Map<String, Object> image = new LinkedHashMap<>();
            image.put("role", "question");
            image.put("url", input.get("image"));
            rawImages.add(image);
        }
        if (Values.truthy(input.get("answerImage"))) {
            Map<String, Object> image = new LinkedHashMap<>();
            image.put("role", "student_answer");
            image.put("url", input.get("answerImage"));
            rawImages.add(image);
        }
        List<Map<String, Object>> images = normalizeImages(rawImages);
        Map<String, Object> values = buildValues(input, images);
        String standard = selectedStandardText(settings,
                standardId == null || standardId.isEmpty() ? Values.text(input.get("standardId")) : standardId,
                "intake");
        String text = composeUserText(effectivePrompt(scenario, promptOverride), values, standard);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("system", SYSTEM_ANCHOR);
        result.put("text", text);
        result.put("temperature", scenario.get("temperature"));
        result.put("images", images);
        return result;
    }
}
