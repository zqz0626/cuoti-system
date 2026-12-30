package com.cuoti.web.service;

import com.cuoti.web.config.MongoService;
import com.cuoti.web.web.ApiException;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.Sorts;
import com.mongodb.client.model.Updates;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * 学生画像分析历史（Node lib/mongo-store.js 的 mongoListProfileAnalyses / mongoSaveProfileAnalysis /
 * mongoUpdateProfileAnalysis / mongoDeleteProfileAnalysis / backfillProfileAnalysisTitles）。
 * 每次分析新增一条记录；默认标题格式为“日期 · 置信度{高/中/低} · 学生姓名”（日期按 Asia/Shanghai）。
 * 启动时与 Node 一样回填旧默认标题（不修改 titleCustomized=true 的自定义名称）。
 */
@Service
public class ProfileAnalysisService {

    private static final Logger log = LoggerFactory.getLogger(ProfileAnalysisService.class);
    private static final ZoneId SHANGHAI = ZoneId.of("Asia/Shanghai");
    private static final DateTimeFormatter DATE_LABEL = DateTimeFormatter.ofPattern("yyyy-MM-dd");

    private final MongoService mongo;

    public ProfileAnalysisService(MongoService mongo) {
        this.mongo = mongo;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void backfillOnReady() {
        if (!mongo.ready()) return;
        try {
            int updated = backfillProfileAnalysisTitles();
            if (updated > 0) log.info("画像分析默认命名迁移：{} 条", updated);
        } catch (Exception error) {
            log.warn("画像分析默认命名迁移失败：{}", error.getMessage());
        }
    }

    /** Node backfillProfileAnalysisTitles：全库扫描（无 owner 上下文），返回更新条数。 */
    public int backfillProfileAnalysisTitles() {
        MongoCollection<Document> documents = mongo.collection("documents");
        List<Document> docs = new ArrayList<>();
        documents.find(Filters.eq("type", "学生画像分析")).forEach(docs::add);
        int updated = 0;
        for (Document doc : docs) {
            if (Boolean.TRUE.equals(doc.get("titleCustomized"))) continue;
            Document result = doc.get("result") instanceof Document d ? d : new Document();
            String summary = !Values.text(doc.get("summary")).trim().isEmpty()
                    ? Values.text(doc.get("summary")).trim() : Values.text(result.get("summary")).trim();
            String oldTitle = Values.text(doc.get("title")).trim();
            String oldDefault = !summary.isEmpty() ? truncateCodePoints(summary, 120) : "AI 画像分析";
            String confidence = !Values.text(doc.get("confidence")).isEmpty()
                    ? Values.text(doc.get("confidence")) : Values.text(result.get("confidence"));
            String title = defaultTitle(Values.text(doc.get("student")), confidence, doc.get("createdAt"));
            String previousDefault = previousTitle(Values.text(doc.get("student")), confidence, doc.get("createdAt"));
            boolean recognizable = oldTitle.isEmpty() || oldTitle.equals(oldDefault) || oldTitle.equals("AI 画像分析")
                    || oldTitle.equals(previousDefault);
            if (!recognizable) continue;
            if (title.isEmpty() || title.equals(oldTitle)) continue;
            documents.updateOne(
                    Filters.and(Filters.eq("_id", doc.get("_id")), Filters.eq("type", "学生画像分析")),
                    Updates.combine(Updates.set("title", title), Updates.set("titleCustomized", false)));
            updated++;
        }
        return updated;
    }

    public List<Map<String, Object>> list(String ownerId, String student) {
        String name = Values.trimmed(student);
        if (name.isEmpty()) throw new ApiException(400, "缺少学生姓名");
        List<Map<String, Object>> out = new ArrayList<>();
        mongo.collection("documents").find(Filters.and(Filters.eq("ownerId", ownerId),
                        Filters.eq("type", "学生画像分析"), Filters.eq("student", name)))
                .sort(Sorts.descending("createdAt"))
                .forEach(doc -> {
                    Map<String, Object> safe = Values.map(BsonValues.jsonSafe(doc));
                    if (safe != null) out.add(safe);
                });
        return out;
    }

    public Map<String, Object> save(String ownerId, Map<String, Object> payload) {
        Map<String, Object> body = payload == null ? Map.of() : payload;
        String student = Values.trimmed(body.get("student"));
        if (student.isEmpty()) throw new ApiException(400, "缺少画像所属学生");
        if (mongo.collection("students").find(Filters.and(Filters.eq("ownerId", ownerId),
                Filters.eq("name", student))).first() == null) {
            throw new ApiException(400, "学生「" + student + "」不存在");
        }
        if (!(body.get("result") instanceof Map<?, ?> resultMap)) {
            throw new ApiException(400, "缺少画像分析内容");
        }
        Map<String, Object> result = Values.map(resultMap);
        String now = BsonValues.nowIso();
        String id = "profile_" + System.currentTimeMillis() + "_" + Ids.randomHex(5);
        Map<String, Object> snapshot = body.get("snapshot") instanceof Map<?, ?> snapshotMap ? Values.map(snapshotMap) : Map.of();
        String customTitle = truncateCodePoints(Values.text(body.get("title")).trim(), 120).trim();
        String confidence = Values.text(result.get("confidence")).trim();
        String summary = Values.text(result.get("summary")).trim();
        String grade = Values.trimmed(Values.firstText(body.get("grade"), snapshot.get("grade"), ""));
        String title = !customTitle.isEmpty() ? customTitle : defaultTitle(student, confidence, now);
        Map<String, Object> snapshotOut = new LinkedHashMap<>();
        snapshotOut.put("count", Math.max(0, (long) Values.number(snapshot.get("count"), 0)));
        snapshotOut.put("unanalyzed", Math.max(0, (long) Values.number(snapshot.get("unanalyzed"), 0)));
        snapshotOut.put("reviewTotal", Math.max(0, (long) Values.number(snapshot.get("reviewTotal"), 0)));

        Map<String, Object> doc = new LinkedHashMap<>();
        doc.put("_id", id);
        doc.put("type", "学生画像分析");
        doc.put("kind", "student_profile_analysis");
        doc.put("student", student);
        doc.put("grade", grade);
        doc.put("title", title);
        doc.put("titleCustomized", !customTitle.isEmpty());
        doc.put("summary", summary);
        doc.put("confidence", confidence);
        doc.put("model", Values.text(body.get("model")).trim());
        doc.put("snapshot", snapshotOut);
        doc.put("result", result);
        doc.put("path", student + "/画像分析/" + id);
        doc.put("createdAt", now);
        doc.put("updatedAt", now);
        Document mongoDoc = BsonValues.toDocument(doc);
        mongoDoc.put("ownerId", ownerId);
        mongo.collection("documents").insertOne(mongoDoc);
        Map<String, Object> out = Values.map(BsonValues.jsonSafe(mongoDoc));
        if (out != null) out.remove("ownerId");
        return out == null ? new LinkedHashMap<>() : out;
    }

    public Map<String, Object> update(String ownerId, Map<String, Object> payload) {
        Map<String, Object> body = payload == null ? Map.of() : payload;
        String id = Values.trimmed(body.get("id"));
        if (id.isEmpty()) throw new ApiException(400, "缺少画像分析编号");
        MongoCollection<Document> documents = mongo.collection("documents");
        Document existing = documents.find(Filters.and(Filters.eq("ownerId", ownerId),
                Filters.eq("_id", id), Filters.eq("type", "学生画像分析"))).first();
        if (existing == null) throw new ApiException(404, "找不到这份画像分析");
        boolean hasResult = body.containsKey("result");
        boolean hasTitle = body.containsKey("title");
        if (!hasResult && !hasTitle) throw new ApiException(400, "缺少要修改的内容");
        Map<String, Object> update = new LinkedHashMap<>();
        update.put("updatedAt", BsonValues.nowIso());
        if (hasResult) {
            if (!(body.get("result") instanceof Map<?, ?> resultMap)) {
                throw new ApiException(400, "缺少画像分析内容");
            }
            Map<String, Object> result = Values.map(resultMap);
            update.put("result", result);
            String summary = Values.text(result.get("summary")).trim();
            String confidence = Values.text(result.get("confidence")).trim();
            update.put("summary", summary);
            update.put("confidence", confidence);
            if (!Boolean.TRUE.equals(existing.get("titleCustomized"))) {
                update.put("title", defaultTitle(Values.text(existing.get("student")), confidence, existing.get("createdAt")));
            } else if (!hasTitle) {
                String existingTitle = Values.text(existing.get("title"));
                update.put("title", !existingTitle.isEmpty() ? existingTitle
                        : defaultTitle(Values.text(existing.get("student")), confidence, existing.get("createdAt")));
            }
        }
        if (hasTitle) {
            String title = truncateCodePoints(Values.text(body.get("title")).trim(), 120).trim();
            if (title.isEmpty()) throw new ApiException(400, "分析名称不能为空");
            update.put("title", title);
            update.put("titleCustomized", true);
        }
        List<Bson> sets = new ArrayList<>();
        for (Map.Entry<String, Object> entry : update.entrySet()) {
            sets.add(Updates.set(entry.getKey(), BsonValues.toMongo(entry.getValue())));
        }
        documents.updateOne(Filters.and(Filters.eq("ownerId", ownerId), Filters.eq("_id", id),
                Filters.eq("type", "学生画像分析")), Updates.combine(sets.toArray(new Bson[0])));
        Map<String, Object> safe = Values.map(BsonValues.jsonSafe(existing));
        if (safe == null) safe = new LinkedHashMap<>();
        safe.putAll(Values.map(BsonValues.jsonSafe(BsonValues.toDocument(update))));
        return safe;
    }

    public Map<String, Object> delete(String ownerId, String analysisId) {
        String id = Values.trimmed(analysisId);
        if (id.isEmpty()) throw new ApiException(400, "缺少画像分析编号");
        long deleted = mongo.collection("documents").deleteOne(Filters.and(
                Filters.eq("ownerId", ownerId), Filters.eq("_id", id), Filters.eq("type", "学生画像分析")))
                .getDeletedCount();
        if (deleted == 0) throw new ApiException(404, "找不到这份画像分析");
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", id);
        return out;
    }

    // ------------------------------------------------------------------ 标题规则

    static String defaultTitle(String student, Object confidence, Object createdAt) {
        return joinTitle(dateLabel(createdAt), "置信度" + confidenceLabel(confidence), Values.text(student).trim());
    }

    static String previousTitle(String student, Object confidence, Object createdAt) {
        return joinTitle(dateLabel(createdAt), confidenceLabel(confidence), Values.text(student).trim());
    }

    private static String joinTitle(String... parts) {
        List<String> list = new ArrayList<>();
        for (String part : parts) if (part != null && !part.isEmpty()) list.add(part);
        return String.join(" · ", list);
    }

    static String confidenceLabel(Object value) {
        String raw = Values.text(value).trim().toLowerCase(Locale.ROOT);
        return switch (raw) {
            case "high", "高" -> "高";
            case "medium", "中" -> "中";
            case "low", "低" -> "低";
            default -> "中";
        };
    }

    static String dateLabel(Object value) {
        Date date = toDate(value);
        return date == null ? "" : DATE_LABEL.format(date.toInstant().atZone(SHANGHAI));
    }

    private static Date toDate(Object value) {
        if (value instanceof Date date) return date;
        if (value instanceof Number number) return new Date(number.longValue());
        if (value instanceof String text && !text.trim().isEmpty()) {
            String trimmed = text.trim();
            try {
                return Date.from(Instant.parse(trimmed));
            } catch (Exception ignored) {
            }
            try {
                return Date.from(LocalDate.parse(trimmed).atStartOfDay(SHANGHAI).toInstant());
            } catch (Exception ignored) {
            }
        }
        return null;
    }

    static String truncateCodePoints(String value, int max) {
        if (value == null) return "";
        int codePoints = value.codePointCount(0, value.length());
        if (codePoints <= max) return value;
        return value.substring(0, value.offsetByCodePoints(0, max));
    }
}
