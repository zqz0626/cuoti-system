package com.cuoti.web.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Service;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 分类数据接口（Node lib/intake.js 的 taxonomyData + lib/taxonomy.json）：
 * 年级、专题（含知识点与常见错误）、错因、难度、状态，以及当前账号是否启用 AI。
 * taxonomy.json 从 Node 侧 lib/taxonomy.json 原样复制（npm run java:sync-taxonomy）。
 */
@Service
public class TaxonomyService {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final List<String> CAUSES = List.of(
            "计算失误", "审题偏差", "概念不清", "步骤不规范", "公式定理记错",
            "思路不会", "分类讨论遗漏", "数形结合不足", "知识迁移不足", "时间不够");
    private static final List<String> DIFFICULTY = List.of("易", "中", "难");
    private static final List<String> STATUSES = List.of("已分析", "待分析");

    private final AiConfigService aiConfig;
    private final JsonNode taxonomy;

    public TaxonomyService(AiConfigService aiConfig) {
        this.aiConfig = aiConfig;
        try (InputStream in = getClass().getClassLoader().getResourceAsStream("taxonomy.json")) {
            if (in == null) throw new IllegalStateException("缺少资源 taxonomy.json");
            this.taxonomy = MAPPER.readTree(in);
        } catch (Exception error) {
            throw new IllegalStateException("读取分类数据失败", error);
        }
    }

    public Map<String, Object> data(String ownerId) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("grades", jsonValue(taxonomy.path("grades")));
        List<Map<String, Object>> topics = new ArrayList<>();
        for (JsonNode topic : taxonomy.withArray("topics")) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", topic.path("id").asText(""));
            item.put("name", topic.path("name").asText(""));
            item.put("grade", topic.path("grade").asText(""));
            item.put("points", jsonValue(topic.path("points")));
            item.put("commonErrors", jsonValue(topic.path("common_errors")));
            topics.add(item);
        }
        out.put("topics", topics);
        out.put("causes", CAUSES);
        out.put("difficulty", DIFFICULTY);
        out.put("statuses", STATUSES);
        Object enabled = aiConfig.publicAiConfig(ownerId).get("enabled");
        out.put("aiEnabled", Boolean.TRUE.equals(enabled));
        return out;
    }

    private Object jsonValue(JsonNode node) {
        if (node == null || node.isMissingNode() || node.isNull()) return new ArrayList<>();
        return MAPPER.convertValue(node, Object.class);
    }
}
