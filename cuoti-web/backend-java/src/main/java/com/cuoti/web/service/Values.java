package com.cuoti.web.service;

import java.util.List;
import java.util.Map;

/**
 * 小工具：模拟 Node/JS 中常见的真值判断与取值语义（`value || fallback`、`String(value ?? '')`）。
 */
public final class Values {

    private Values() {
    }

    /** JS 真值：null / false / 0 / 空字符串 / NaN 为假；空对象与空数组为真。 */
    public static boolean truthy(Object value) {
        if (value == null) return false;
        if (value instanceof Boolean bool) return bool;
        if (value instanceof String text) return !text.isEmpty();
        if (value instanceof Number number) {
            double d = number.doubleValue();
            return d != 0 && !Double.isNaN(d);
        }
        return true;
    }

    public static String text(Object value) {
        return value == null ? "" : String.valueOf(value);
    }

    public static String trimmed(Object value) {
        return text(value).strip();
    }

    /** JS 的 `a || b || c ...`，全部为假时返回空字符串。 */
    public static String firstText(Object... values) {
        for (Object value : values) {
            if (truthy(value)) return String.valueOf(value);
        }
        return "";
    }

    /** JS 的 `value || fallback`，返回 String。 */
    public static String textOr(Object value, String fallback) {
        return truthy(value) ? String.valueOf(value) : fallback;
    }

    /** JS 的 `Number(value) || fallback`（只接受数字或数字字符串）。 */
    public static double number(Object value, double fallback) {
        double parsed = 0;
        if (value instanceof Number number) parsed = number.doubleValue();
        else if (value instanceof String text) {
            try {
                String trimmed = text.trim();
                if (!trimmed.isEmpty()) parsed = Double.parseDouble(trimmed);
            } catch (NumberFormatException ignored) {
            }
        }
        return parsed == 0 || Double.isNaN(parsed) ? fallback : parsed;
    }

    /** 列表中的字符串化版本（元素为 null 时按 "" 处理）。 */
    public static List<String> stringList(Object value) {
        if (!(value instanceof List<?> list)) return List.of();
        return list.stream().map(item -> item == null ? "" : String.valueOf(item)).toList();
    }

    @SuppressWarnings("unchecked")
    public static Map<String, Object> map(Object value) {
        return value instanceof Map<?, ?> map ? (Map<String, Object>) map : null;
    }

    /** 取 map 里的文本，null 视为空字符串。 */
    public static String mapText(Map<String, Object> map, String key) {
        return map == null ? "" : text(map.get(key));
    }
}
