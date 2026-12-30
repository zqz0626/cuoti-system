package com.cuoti.web.service;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * 题卡标签规范化（对应 Node lib/tags.js 的 normalizeTags）：
 * 输入可以是数组或逗号/空白分隔的字符串；每个标签最多 7 个字符（按码点），去重，最多 20 个。
 */
public final class TagUtils {

    public static final int MAX_TAG_LENGTH = 7;
    public static final int MAX_TAGS = 20;

    private TagUtils() {
    }

    public static List<String> normalizeTags(Object value) {
        List<Object> raw = new ArrayList<>();
        if (value instanceof List<?> list) raw.addAll(list);
        else if (value != null) {
            for (String item : String.valueOf(value).split("[,，\\s]+")) raw.add(item);
        }
        Set<String> tags = new LinkedHashSet<>();
        for (Object item : raw) {
            if (tags.size() >= MAX_TAGS) break;
            String tag = item == null ? "" : String.valueOf(item).strip();
            if (tag.isEmpty()) continue;
            int codePoints = tag.codePointCount(0, tag.length());
            if (codePoints > MAX_TAG_LENGTH) {
                tag = tag.substring(0, tag.offsetByCodePoints(0, MAX_TAG_LENGTH));
            }
            if (!tag.isEmpty()) tags.add(tag);
        }
        return new ArrayList<>(tags);
    }
}
