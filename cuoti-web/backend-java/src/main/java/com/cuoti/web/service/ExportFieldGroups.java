package com.cuoti.web.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Component;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 数据导出可选字段清单。资源文件 export-field-groups.json 由 Node 的 EXPORT_FIELD_GROUPS 导出
 * （npm run java:sync-export-fields），避免 Java 与 Node 字段清单漂移。
 */
@Component
public class ExportFieldGroups {

    private final List<Map<String, Object>> groups;

    public ExportFieldGroups() {
        try (InputStream in = getClass().getClassLoader().getResourceAsStream("export-field-groups.json")) {
            if (in == null) throw new IllegalStateException("缺少资源 export-field-groups.json");
            this.groups = new ObjectMapper().readValue(in, new TypeReference<List<Map<String, Object>>>() {
            });
        } catch (Exception error) {
            throw new IllegalStateException("读取导出字段清单失败", error);
        }
    }

    /** Node EXPORT_FIELD_GROUPS 原样结构（catalog 接口的 fields 字段使用）。 */
    public List<Map<String, Object>> groups() {
        return groups;
    }

    /** 全部字段（按 Node EXPORT_FIELD_LIST 顺序展开）。 */
    public List<Map<String, Object>> fieldList() {
        List<Map<String, Object>> fields = new ArrayList<>();
        for (Map<String, Object> group : groups) {
            Object groupFields = group.get("fields");
            if (groupFields instanceof List<?> list) {
                for (Object item : list) {
                    if (item instanceof Map<?, ?> field) {
                        Map<String, Object> copy = new LinkedHashMap<>();
                        for (Map.Entry<?, ?> entry : field.entrySet()) {
                            copy.put(String.valueOf(entry.getKey()), entry.getValue());
                        }
                        fields.add(copy);
                    }
                }
            }
        }
        return fields;
    }

    /** 导出 manifest 里的 selectedFields 形状：[{key, label}]。 */
    public List<Map<String, Object>> selectedFields() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> field : fieldList()) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("key", field.get("key"));
            item.put("label", field.get("label"));
            out.add(item);
        }
        return out;
    }
}
