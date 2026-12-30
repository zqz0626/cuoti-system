package com.cuoti.web.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Component;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Node lib/analysis-prompts.js 中默认场景/默认标准/默认大纲的 Java 数据源。
 * 资源文件 analysis-prompts-defaults.json 由 Node 的导出原样生成，避免手抄默认提示词造成偏差；
 * 若 Node 侧修改默认提示词，请重新生成该 JSON（见 JAVA-MIGRATION.md）。
 */
@Component
public class PromptDefaults {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private final JsonNode root;

    public PromptDefaults() {
        try (InputStream in = getClass().getClassLoader().getResourceAsStream("analysis-prompts-defaults.json")) {
            if (in == null) throw new IllegalStateException("缺少资源 analysis-prompts-defaults.json");
            this.root = MAPPER.readTree(in);
        } catch (Exception error) {
            throw new IllegalStateException("读取默认提示词资源失败", error);
        }
    }

    public List<String> scenarioIds() {
        List<String> out = new ArrayList<>();
        for (JsonNode node : root.path("scenarioIds")) out.add(node.asText());
        return out;
    }

    public List<Map<String, Object>> standards() {
        return listOfMaps(root.path("standards"));
    }

    public Map<String, Object> scenarioDefaults() {
        return mapOf(root.path("scenarioDefaults"));
    }

    public Map<String, Map<String, Object>> scenarios() {
        Map<String, Map<String, Object>> out = new LinkedHashMap<>();
        JsonNode scenarios = root.path("scenarios");
        scenarios.fieldNames().forEachRemaining(id -> out.put(id, mapOf(scenarios.get(id))));
        return out;
    }

    public Map<String, Object> imageRoles() {
        return mapOf(root.path("imageRoles"));
    }

    @SuppressWarnings("unchecked")
    public static Map<String, Object> mapOf(JsonNode node) {
        if (node == null || !node.isObject()) return new LinkedHashMap<>();
        return MAPPER.convertValue(node, LinkedHashMap.class);
    }

    @SuppressWarnings("unchecked")
    public static List<Map<String, Object>> listOfMaps(JsonNode node) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (node == null || !node.isArray()) return out;
        for (JsonNode item : node) out.add(MAPPER.convertValue(item, LinkedHashMap.class));
        return out;
    }
}
