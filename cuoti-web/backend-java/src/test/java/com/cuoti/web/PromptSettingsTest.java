package com.cuoti.web;

import com.cuoti.web.service.PromptDefaults;
import com.cuoti.web.service.PromptSettingsService;
import org.junit.jupiter.api.Test;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static com.cuoti.web.service.PromptSettingsService.listOfMaps;
import static com.cuoti.web.service.PromptSettingsService.mapOf;
import static com.cuoti.web.service.PromptSettingsService.str;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PromptSettingsTest {

    private final PromptSettingsService service = new PromptSettingsService(new PromptDefaults());

    @Test
    void defaultsMatchNodeExportedData() {
        Map<String, Object> resolved = service.resolve(new LinkedHashMap<>());
        List<Map<String, Object>> scenarios = new java.util.ArrayList<>(mapOf(resolved.get("scenarios")).values().stream()
                .filter(value -> value instanceof Map<?, ?>).map(value -> mapOf(value)).toList());
        assertEquals(6, scenarios.size());
        assertEquals(List.of("intake", "single_question", "student_profile", "report", "similar_question", "similar_analysis"),
                scenarios.stream().map(item -> str(item.get("id"))).toList());
        List<Map<String, Object>> standards = listOfMaps(resolved.get("standards"));
        assertEquals(6, standards.size());
        assertTrue(standards.stream().allMatch(item -> Boolean.TRUE.equals(item.get("isDefault")) && Boolean.TRUE.equals(item.get("customized")) == false));
        Map<String, Object> intScenario = mapOf(mapOf(resolved.get("scenarios")).get("intake"));
        assertEquals("录入分析", intScenario.get("label"));
        assertEquals("默认大纲", str(listOfMaps(intScenario.get("templates")).get(0).get("name")));
        assertEquals("std_intake", str(mapOf(resolved.get("scenarioDefaults")).get("intake")));
        assertTrue(str(intScenario.get("defaultPrompt")).contains("{{standard}}"));
        assertFalse(listOfMaps(intScenario.get("templates")).isEmpty());
        assertTrue(intScenario.get("imageRoles") instanceof Map<?, ?>);
    }

    @Test
    void customStandardAndTemplatesAreLayeredAndDefaultsStayReadonly() {
        Map<String, Object> raw = new LinkedHashMap<>();
        Map<String, Object> custom = new LinkedHashMap<>();
        custom.put("id", "std_custom-1");
        custom.put("scenario", "intake");
        custom.put("name", "严格标准");
        custom.put("value", "自定义标准内容");
        raw.put("standards", List.of(custom));
        Map<String, Object> override = new LinkedHashMap<>();
        override.put("id", "std_intake");
        override.put("scenario", "report");
        override.put("name", "篡改默认");
        override.put("value", "篡改内容");
        raw.put("globalStandards", "旧全局标准");
        raw.put("standards", List.of(custom, override));
        Map<String, Object> scenarioDefaults = new LinkedHashMap<>();
        scenarioDefaults.put("intake", "std_custom_1");
        scenarioDefaults.put("report", "std_intake");
        raw.put("scenarioDefaults", scenarioDefaults);
        Map<String, Object> template = new LinkedHashMap<>();
        template.put("id", "tpl_a");
        template.put("name", "自备大纲");
        template.put("prompt", "按 {{standard}} 输出");
        Map<String, Object> templates = new LinkedHashMap<>();
        templates.put("intake", List.of(template));
        raw.put("templates", templates);

        Map<String, Object> resolved = service.resolve(raw);
        List<Map<String, Object>> standards = listOfMaps(resolved.get("standards"));
        // 6 个内置标准 + 1 个清洗后的自定义标准 + 1 个旧全局标准（legacy_default） = 8
        assertEquals(8, standards.size());
        // 内置 std_intake 无法被覆盖；合法 id 被清洗为 std_custom_1
        assertEquals(1, standards.stream().filter(item -> str(item.get("id")).equals("std_intake")).count());
        Map<String, Object> customOut = standards.stream().filter(item -> str(item.get("id")).equals("std_custom_1")).findFirst().orElseThrow();
        assertEquals("严格标准", customOut.get("name"));
        assertTrue(Boolean.TRUE.equals(customOut.get("customized")));
        assertEquals("std_custom_1", str(mapOf(resolved.get("scenarioDefaults")).get("intake")));
        // report 选择了不属于该场景的 std_intake（intake 专用）→ 回退到内置 std_report
        assertEquals("std_report", str(mapOf(resolved.get("scenarioDefaults")).get("report")));
        List<Map<String, Object>> templatesOut = listOfMaps(mapOf(mapOf(resolved.get("scenarios")).get("intake")).get("templates"));
        assertEquals(List.of("default", "tpl_a"), templatesOut.stream().map(item -> str(item.get("id"))).toList());
        assertFalse(listOfMaps(mapOf(mapOf(resolved.get("scenarios")).get("report")).get("templates")).stream()
                .anyMatch(item -> str(item.get("id")).equals("tpl_a")));
    }
}
