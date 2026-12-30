package com.cuoti.web.service;

import org.bson.Document;
import org.bson.types.Binary;
import org.bson.types.Decimal128;
import org.bson.types.ObjectId;

import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * BSON ↔ JSON 安全值的转换工具。
 * Node 后端直接用 JSON.stringify 输出 Mongo 文档（Date 自动变 ISO 字符串、ObjectId 变十六进制字符串）；
 * Java 这里做同样的转换，避免把 Date/ObjectId 原样交给 Jackson 造成字段形状不一致。
 */
public final class BsonValues {

    /** Node 的 Date.toISOString() 形状：yyyy-MM-dd'T'HH:mm:ss.SSS'Z'（UTC）。 */
    private static final DateTimeFormatter ISO_MILLIS =
            DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(ZoneOffset.UTC);

    private BsonValues() {
    }

    public static String iso(Date date) {
        return date == null ? null : ISO_MILLIS.format(date.toInstant());
    }

    public static String nowIso() {
        return ISO_MILLIS.format(Instant.now());
    }

    /** 把任意 BSON 值递归转换为可安全 JSON 序列化的 Java 值。 */
    public static Object jsonSafe(Object value) {
        if (value == null) return null;
        if (value instanceof Date date) return iso(date);
        if (value instanceof ObjectId id) return id.toHexString();
        if (value instanceof Decimal128 decimal) return decimal.bigDecimalValue();
        if (value instanceof Binary binary) return Base64.getEncoder().encodeToString(binary.getData());
        if (value instanceof byte[] bytes) return Base64.getEncoder().encodeToString(bytes);
        if (value instanceof Document document) {
            Map<String, Object> out = new LinkedHashMap<>();
            for (Map.Entry<String, Object> entry : document.entrySet()) {
                out.put(entry.getKey(), jsonSafe(entry.getValue()));
            }
            return out;
        }
        if (value instanceof Map<?, ?> map) {
            Map<String, Object> out = new LinkedHashMap<>();
            for (Map.Entry<?, ?> entry : map.entrySet()) {
                out.put(String.valueOf(entry.getKey()), jsonSafe(entry.getValue()));
            }
            return out;
        }
        if (value instanceof List<?> list) {
            List<Object> out = new ArrayList<>(list.size());
            for (Object item : list) out.add(jsonSafe(item));
            return out;
        }
        return value;
    }

    /** 把 JSON 形态的 Map/List 递归转换为 Mongo 驱动可直接存储的 Document/List。 */
    public static Object toMongo(Object value) {
        if (value instanceof Map<?, ?> map) {
            Document out = new Document();
            for (Map.Entry<?, ?> entry : map.entrySet()) {
                out.put(String.valueOf(entry.getKey()), toMongo(entry.getValue()));
            }
            return out;
        }
        if (value instanceof List<?> list) {
            List<Object> out = new ArrayList<>(list.size());
            for (Object item : list) out.add(toMongo(item));
            return out;
        }
        return value;
    }

    public static Document toDocument(Map<String, Object> map) {
        if (map == null) return null;
        return (Document) toMongo(map);
    }

    /** 与 Node 的 String(id) 对齐：ObjectId 输出十六进制，其余输出字符串。 */
    public static String idString(Object value) {
        if (value == null) return "";
        if (value instanceof ObjectId id) return id.toHexString();
        return String.valueOf(value);
    }

    /** 与 Node 的 String(value ?? '') 对齐：null 输出空字符串。 */
    public static String text(Object value) {
        return value == null ? "" : String.valueOf(value);
    }

    /** 按日期字段排序用的毫秒时间戳；缺省或无法解析时为 Long.MIN_VALUE。 */
    public static long sortMillis(Object value) {
        if (value instanceof Date date) return date.getTime();
        if (value instanceof String text) {
            if (text.isBlank()) return Long.MIN_VALUE;
            try {
                return Instant.parse(text.trim()).toEpochMilli();
            } catch (Exception ignored) {
                return Long.MIN_VALUE;
            }
        }
        return Long.MIN_VALUE;
    }
}
