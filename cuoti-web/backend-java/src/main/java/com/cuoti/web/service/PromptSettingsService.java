package com.cuoti.web.service;

import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Node lib/analysis-prompts.js 的 resolvePromptSettings() 的 Java 版：
 * 六个内置场景/默认标准只读，自定义标准/大纲叠加，默认标准按场景选择。
 * 字段名与默认文案直接从 analysis-prompts-defaults.json 读取，确保与 Node 输出一致。
 */
@Service
public class PromptSettingsService {

    private final PromptDefaults defaults;

    public PromptSettingsService(PromptDefaults defaults) {
        this.defaults = defaults;
    }

    public Map<String, Object> resolve(Map<String, Object> rawInput) {
        Map<String, Object> raw = rawInput == null ? new LinkedHashMap<>() : rawInput;
        List<String> scenarioIds = defaults.scenarioIds();
        Map<String, Object> builtinDefaults = defaults.scenarioDefaults();

        Set<String> seenStandards = new LinkedHashSet<>();
        List<Map<String, Object>> standards = new ArrayList<>();
        for (Map<String, Object> definition : defaults.standards()) {
            Map<String, Object> item = new LinkedHashMap<>();
            String id = str(definition.get("id"));
            seenStandards.add(id);
            item.put("id", id);
            item.put("scenario", str(definition.get("scenario")));
            item.put("name", str(definition.get("name")));
            item.put("value", str(definition.get("value")));
            item.put("default", str(definition.get("value")));
            item.put("customized", false);
            item.put("isDefault", true);
            standards.add(item);
        }
        for (Map<String, Object> item : listOfMaps(raw.get("standards"))) {
            String name = str(item.get("name")).trim();
            String value = str(item.get("value"));
            if (name.isEmpty() || value.trim().isEmpty()) continue;
            String id = str(item.get("id")).trim().replaceAll("[^a-zA-Z0-9_]", "_");
            if (id.isEmpty() || seenStandards.contains(id)) continue;
            seenStandards.add(id);
            String scenario = str(item.get("scenario"));
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("id", id);
            out.put("scenario", scenarioIds.contains(scenario) ? scenario : "all");
            out.put("name", name);
            out.put("value", value);
            out.put("default", "");
            out.put("customized", true);
            out.put("isDefault", false);
            standards.add(out);
        }
        Object global = raw.get("globalStandards");
        if (global instanceof String text && !text.trim().isEmpty() && !seenStandards.contains("legacy_default")) {
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("id", "legacy_default");
            out.put("scenario", "all");
            out.put("name", "旧默认标准");
            out.put("value", text);
            out.put("default", "");
            out.put("customized", true);
            out.put("isDefault", false);
            standards.add(out);
        }

        Map<String, Object> rawDefaults = mapOf(raw.get("scenarioDefaults"));
        Map<String, Object> scenarioDefaults = new LinkedHashMap<>();
        for (String scenarioId : scenarioIds) {
            String candidate = str(rawDefaults.get(scenarioId));
            String builtin = str(builtinDefaults.get(scenarioId));
            List<Map<String, Object>> available = available(standards, scenarioId);
            String chosen = "";
            if (!candidate.isEmpty() && containsId(available, candidate)) chosen = candidate;
            else if (!builtin.isEmpty() && containsId(available, builtin)) chosen = builtin;
            else if (!available.isEmpty()) chosen = str(available.get(0).get("id"));
            scenarioDefaults.put(scenarioId, chosen);
        }

        Map<String, Object> rawTemplates = mapOf(raw.get("templates"));
        Map<String, Object> scenarios = new LinkedHashMap<>();
        for (Map.Entry<String, Map<String, Object>> entry : defaults.scenarios().entrySet()) {
            String scenarioId = entry.getKey();
            Map<String, Object> definition = entry.getValue();
            String defaultPrompt = str(definition.get("defaultPrompt"));
            Map<String, Object> scenario = new LinkedHashMap<>();
            scenario.put("id", scenarioId);
            scenario.put("label", str(definition.get("label")));
            scenario.put("description", str(definition.get("description")));
            scenario.put("requiresImages", definition.getOrDefault("requiresImages", new ArrayList<>()));
            scenario.put("temperature", definition.get("temperature"));
            scenario.put("imageRoles", defaults.imageRoles());
            scenario.put("prompt", defaultPrompt);
            scenario.put("defaultPrompt", defaultPrompt);
            scenario.put("customized", false);
            scenario.put("templates", normalizeTemplates(scenarioId, defaultPrompt, rawTemplates));
            scenarios.put(scenarioId, scenario);
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("standards", standards);
        out.put("scenarioDefaults", scenarioDefaults);
        out.put("scenarios", scenarios);
        return out;
    }

    private List<Map<String, Object>> normalizeTemplates(String scenarioId, String defaultPrompt, Map<String, Object> rawTemplates) {
        List<Map<String, Object>> list = new ArrayList<>();
        Map<String, Object> defaultTemplate = new LinkedHashMap<>();
        defaultTemplate.put("id", "default");
        defaultTemplate.put("name", "默认大纲");
        defaultTemplate.put("prompt", defaultPrompt);
        defaultTemplate.put("isDefault", true);
        list.add(defaultTemplate);
        Set<String> seen = new HashSet<>();
        seen.add("default");
        Object raw = rawTemplates.get(scenarioId);
        if (raw instanceof List<?> items) {
            for (Object value : items) {
                if (!(value instanceof Map<?, ?> item)) continue;
                String name = str(item.get("name")).trim();
                String prompt = str(item.get("prompt"));
                if (name.isEmpty() || prompt.trim().isEmpty()) continue;
                String id = str(item.get("id")).trim().replaceAll("[^a-zA-Z0-9_]", "_");
                if (id.isEmpty() || seen.contains(id)) continue;
                seen.add(id);
                Map<String, Object> template = new LinkedHashMap<>();
                template.put("id", id);
                template.put("name", name);
                template.put("prompt", prompt);
                template.put("isDefault", false);
                list.add(template);
            }
        }
        return list;
    }

    public List<Map<String, Object>> available(List<Map<String, Object>> standards, String scenarioId) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> standard : standards) {
            String scenario = str(standard.get("scenario"));
            if (scenario.equals(scenarioId) || scenario.equals("all")) out.add(standard);
        }
        return out;
    }

    private boolean containsId(List<Map<String, Object>> items, String id) {
        for (Map<String, Object> item : items) if (id.equals(str(item.get("id")))) return true;
        return false;
    }

    public boolean isDefaultStandardId(String id) {
        for (Map<String, Object> item : defaults.standards()) if (id.equals(str(item.get("id")))) return true;
        return false;
    }

    public Map<String, Object> defaultStandard(String id) {
        for (Map<String, Object> item : defaults.standards()) if (id.equals(str(item.get("id")))) return item;
        return null;
    }

    public List<String> scenarioIds() {
        return defaults.scenarioIds();
    }

    public String defaultPromptFor(String scenarioId) {
        Map<String, Object> definition = defaults.scenarios().get(scenarioId);
        return definition == null ? "" : str(definition.get("defaultPrompt"));
    }

    public boolean isDefaultOutlineId(String id) {
        return "default".equals(id);
    }

    @SuppressWarnings("unchecked")
    public static Map<String, Object> mapOf(Object value) {
        if (value instanceof Map<?, ?> map) {
            Map<String, Object> out = new LinkedHashMap<>();
            for (Map.Entry<?, ?> entry : map.entrySet()) out.put(String.valueOf(entry.getKey()), entry.getValue());
            return out;
        }
        return new LinkedHashMap<>();
    }

    public static List<Map<String, Object>> listOfMaps(Object value) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (value instanceof List<?> list) {
            for (Object item : list) {
                if (item instanceof Map<?, ?>) out.add(mapOf(item));
            }
        }
        return out;
    }

    public static String str(Object value) {
        return value == null ? "" : String.valueOf(value);
    }
}
