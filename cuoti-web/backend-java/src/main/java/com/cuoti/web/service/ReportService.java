package com.cuoti.web.service;

import com.cuoti.web.config.MongoService;
import com.cuoti.web.web.ApiException;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.ReplaceOptions;
import com.mongodb.client.model.Sorts;
import com.mongodb.client.model.Updates;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * 学习报告、文档与周报/画像汇总（Node lib/mongo-store.js 的 mongoListReports / mongoSaveReport /
 * mongoDeleteReport / mongoDocuments / mongoStudentReport）。
 * 仅 Mongo 模式。
 */
@Service
public class ReportService {

    private final MongoService mongo;

    public ReportService(MongoService mongo) {
        this.mongo = mongo;
    }

    public List<Map<String, Object>> listSavedReports(String ownerId) {
        List<Map<String, Object>> out = new ArrayList<>();
        mongo.collection("documents")
                .find(Filters.and(Filters.eq("ownerId", ownerId), Filters.eq("type", "学习报告")))
                .sort(Sorts.descending("updatedAt"))
                .forEach(doc -> {
                    Map<String, Object> safe = Values.map(BsonValues.jsonSafe(doc));
                    if (safe != null) out.add(safe);
                });
        return out;
    }

    /** POST /api/reports/saved：新建或更新学习报告（带 id 表示更新同类型已存在报告）。 */
    public Map<String, Object> saveReport(String ownerId, Map<String, Object> payload) {
        Map<String, Object> body = payload == null ? Map.of() : payload;
        String student = Values.trimmed(body.get("student"));
        if (student.isEmpty()) throw new ApiException(400, "缺少报告所属学生");
        MongoCollection<Document> documents = mongo.collection("documents");
        if (mongo.collection("students").find(Filters.and(
                Filters.eq("ownerId", ownerId), Filters.eq("name", student))).first() == null) {
            throw new ApiException(400, "学生「" + student + "」不存在");
        }
        Object resultRaw = body.get("result");
        if (!(resultRaw instanceof Map<?, ?>)) throw new ApiException(400, "缺少报告内容");
        Map<String, Object> result = Values.map(resultRaw);
        String now = BsonValues.nowIso();
        String requestedId = Values.trimmed(body.get("id"));
        String id;
        Object createdAt = now;
        if (!requestedId.isEmpty()) {
            Document existing = documents.find(Filters.and(
                    Filters.eq("ownerId", ownerId), Filters.eq("_id", requestedId),
                    Filters.eq("type", "学习报告"))).first();
            if (existing == null) throw new ApiException(404, "找不到要更新的报告");
            id = requestedId;
            if (Values.truthy(existing.get("createdAt"))) createdAt = existing.get("createdAt");
        } else {
            id = "report_" + System.currentTimeMillis() + "_" + Ids.randomHex(5);
        }
        Map<String, Object> resultPeriod = result.get("period") instanceof Map<?, ?> period
                ? Values.map(period) : Map.of();
        String title = Values.firstText(result.get("title"), body.get("title"), "学习报告").trim();
        if (title.isEmpty()) title = "学习报告";
        String range = Values.textOr(body.get("range"), "30");
        long count = Math.max(0, (long) Values.number(body.get("count"), 0));
        LinkedHashSet<String> cardIds = new LinkedHashSet<>();
        if (body.get("cardIds") instanceof List<?> rawCards) {
            for (Object raw : rawCards) {
                String cardId = Values.text(raw).trim();
                if (!cardId.isEmpty()) cardIds.add(cardId);
            }
        }
        String start = body.get("start") != null ? String.valueOf(body.get("start"))
                : resultPeriod.get("start") != null ? String.valueOf(resultPeriod.get("start")) : "";
        String end = body.get("end") != null ? String.valueOf(body.get("end"))
                : resultPeriod.get("end") != null ? String.valueOf(resultPeriod.get("end")) : "";
        Map<String, Object> period = new LinkedHashMap<>();
        period.put("start", start);
        period.put("end", end);

        Map<String, Object> doc = new LinkedHashMap<>();
        doc.put("_id", id);
        doc.put("type", "学习报告");
        doc.put("kind", "learning_report");
        doc.put("student", student);
        doc.put("title", title);
        doc.put("range", range);
        doc.put("count", count);
        doc.put("cardIds", new ArrayList<>(cardIds));
        doc.put("period", period);
        doc.put("data", result);
        doc.put("path", student + "/学习报告/" + id);
        doc.put("createdAt", createdAt);
        doc.put("updatedAt", now);

        List<Bson> sets = new ArrayList<>();
        for (Map.Entry<String, Object> entry : doc.entrySet()) {
            sets.add(Updates.set(entry.getKey(), BsonValues.toMongo(entry.getValue())));
        }
        documents.updateOne(
                Filters.and(Filters.eq("_id", id), Filters.eq("ownerId", ownerId)),
                Updates.combine(sets.toArray(new Bson[0])),
                new com.mongodb.client.model.UpdateOptions().upsert(true));
        Map<String, Object> out = Values.map(BsonValues.jsonSafe(BsonValues.toDocument(doc)));
        return out == null ? new LinkedHashMap<>() : out;
    }

    public Map<String, Object> deleteSavedReport(String ownerId, String reportId) {
        String id = Values.trimmed(reportId);
        if (id.isEmpty()) throw new ApiException(400, "缺少报告编号");
        long deleted = mongo.collection("documents").deleteOne(Filters.and(
                Filters.eq("ownerId", ownerId), Filters.eq("_id", id), Filters.eq("type", "学习报告")))
                .getDeletedCount();
        if (deleted == 0) throw new ApiException(404, "找不到这份报告");
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", id);
        return out;
    }

    /** GET /api/documents：按学生/类型筛选文档，默认不返回 content 正文。 */
    public List<Map<String, Object>> listDocuments(String ownerId, String student, String type, boolean includeContent) {
        List<Bson> conditions = new ArrayList<>();
        conditions.add(Filters.eq("ownerId", ownerId));
        if (student != null && !student.isEmpty()) conditions.add(Filters.eq("student", student));
        if (type != null && !type.isEmpty()) conditions.add(Filters.eq("type", type));
        com.mongodb.client.FindIterable<Document> find = mongo.collection("documents")
                .find(Filters.and(conditions))
                .sort(Sorts.descending("updatedAt"));
        if (!includeContent) find = find.projection(new Document("content", 0));
        List<Map<String, Object>> out = new ArrayList<>();
        find.forEach(doc -> {
            Map<String, Object> safe = Values.map(BsonValues.jsonSafe(doc));
            if (safe != null) out.add(safe);
        });
        return out;
    }

    /**
     * GET /api/reports/weekly 与 /api/reports/profile 共用的学生汇总（Node mongoStudentReport）。
     * profile 选项在 Node 中同样未改变输出结构，因此两者返回同一份汇总数据。
     */
    public Map<String, Object> studentReport(String ownerId, String student, String week) {
        String name = Values.trimmed(student);
        if (name.isEmpty()) throw new ApiException(400, "缺少学生");
        Document studentDoc = mongo.collection("students").find(Filters.and(
                Filters.eq("ownerId", ownerId), Filters.eq("name", name))).first();
        List<Document> rows = new ArrayList<>();
        mongo.collection("cards").find(Filters.and(
                        Filters.eq("ownerId", ownerId), Filters.ne("type", "similar"), Filters.eq("student", name)))
                .sort(Sorts.descending("date"))
                .forEach(rows::add);

        LocalDate base = LocalDate.now();
        String weekText = Values.text(week);
        if (weekText.matches("\\d{4}-\\d{2}-\\d{2}")) {
            try {
                base = LocalDate.parse(weekText);
            } catch (Exception ignored) {
            }
        }
        int day = base.getDayOfWeek().getValue(); // 周一=1 ... 周日=7，对应 Node 的 getDay() || 7
        LocalDate start = base.minusDays(day - 1);
        LocalDate end = start.plusDays(7);
        String startKey = start.toString();
        String endKey = end.toString();

        List<Map<String, Object>> all = new ArrayList<>();
        for (Document card : rows) all.add(summaryCard(card));
        List<Map<String, Object>> weekCards = new ArrayList<>();
        for (Map<String, Object> card : all) {
            String date = Values.text(card.get("date"));
            if (date.compareTo(startKey) >= 0 && date.compareTo(endKey) < 0) weekCards.add(card);
        }
        Summary profile = summarize(all);
        Summary weekly = summarize(weekCards);

        TreeMap<String, Integer> byDay = new TreeMap<>();
        TreeMap<String, Integer> months = new TreeMap<>();
        for (Map<String, Object> card : all) {
            String date = Values.text(card.get("date"));
            byDay.merge(date, 1, Integer::sum);
            String month = date.length() > 7 ? date.substring(0, 7) : date;
            if (!month.isEmpty()) months.merge(month, 1, Integer::sum);
        }
        List<Map<String, Object>> weeks = new ArrayList<>();
        List<Map.Entry<String, Integer>> dayEntries = new ArrayList<>(byDay.entrySet());
        for (Map.Entry<String, Integer> entry : dayEntries) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("date", entry.getKey());
            item.put("count", entry.getValue());
            weeks.add(item);
        }
        if (weeks.size() > 30) weeks = new ArrayList<>(weeks.subList(weeks.size() - 30, weeks.size()));
        List<Map<String, Object>> monthList = new ArrayList<>();
        for (Map.Entry<String, Integer> entry : months.entrySet()) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("month", entry.getKey());
            item.put("count", entry.getValue());
            monthList.add(item);
        }

        int analyzed = 0;
        int pending = 0;
        int reviewed = 0;
        for (Map<String, Object> card : all) {
            if ("已分析".equals(card.get("status"))) analyzed++;
            if ("待分析".equals(card.get("status"))) pending++;
            if (((Number) card.get("reviewCount")).longValue() > 0) reviewed++;
        }
        Map<String, Object> range = new LinkedHashMap<>();
        range.put("start", startKey);
        range.put("end", endKey);
        Map<String, Object> totals = new LinkedHashMap<>();
        totals.put("cards", all.size());
        totals.put("weeklyCards", weekCards.size());
        totals.put("analyzed", analyzed);
        totals.put("pending", pending);
        totals.put("reviewed", reviewed);
        totals.put("reviewTotal", profile.reviewTotal);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("student", name);
        out.put("grade", studentDoc == null ? "" : Values.text(studentDoc.get("grade")));
        out.put("range", range);
        out.put("totals", totals);
        out.put("topics", profile.topics);
        out.put("causes", profile.causes);
        out.put("difficulty", profile.difficulty);
        out.put("status", profile.status);
        out.put("weekly", weekly.toMap());
        out.put("weeks", weeks);
        out.put("months", monthList);
        out.put("recent", new ArrayList<>(all.subList(0, Math.min(60, all.size()))));
        return out;
    }

    // ------------------------------------------------------------------ 汇总辅助

    private record Summary(List<Map<String, Object>> topics, List<Map<String, Object>> causes,
                           List<Map<String, Object>> difficulty, List<Map<String, Object>> status,
                           long reviewTotal) {
        Map<String, Object> toMap() {
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("topics", topics);
            out.put("causes", causes);
            out.put("difficulty", difficulty);
            out.put("status", status);
            out.put("reviewTotal", reviewTotal);
            return out;
        }
    }

    private static Map<String, Object> summaryCard(Document card) {
        Map<String, Object> out = new LinkedHashMap<>();
        String relPath = Values.text(card.get("relPath"));
        out.put("relPath", !relPath.isEmpty() ? relPath : BsonValues.idString(card.get("_id")));
        out.put("student", Values.text(card.get("student")));
        out.put("date", Values.textOr(card.get("date"), ""));
        out.put("topic", Values.textOr(card.get("topic"), "未分类"));
        out.put("point", Values.text(card.get("point")));
        out.put("cause", Values.textOr(card.get("cause"), "未填写"));
        out.put("difficulty", Values.textOr(card.get("difficulty"), "未标定"));
        out.put("status", Values.textOr(card.get("status"), "待分析"));
        out.put("reviewCount", Math.max(0, number(card.get("reviewCount"))));
        out.put("tags", card.get("tags") instanceof List<?> tags ? BsonValues.jsonSafe(tags) : new ArrayList<>());
        return out;
    }

    private static Summary summarize(List<Map<String, Object>> cards) {
        Map<String, Integer> topics = new LinkedHashMap<>();
        Map<String, Integer> causes = new LinkedHashMap<>();
        Map<String, Integer> difficulty = new LinkedHashMap<>();
        Map<String, Integer> status = new LinkedHashMap<>();
        long reviewTotal = 0;
        for (Map<String, Object> card : cards) {
            topics.merge(Values.textOr(card.get("topic"), "未分类"), 1, Integer::sum);
            causes.merge(Values.textOr(card.get("cause"), "未填写"), 1, Integer::sum);
            difficulty.merge(Values.textOr(card.get("difficulty"), "未标定"), 1, Integer::sum);
            status.merge(Values.textOr(card.get("status"), "待分析"), 1, Integer::sum);
            reviewTotal += Math.max(0, ((Number) card.get("reviewCount")).longValue());
        }
        return new Summary(sortedEntries(topics, 12), sortedEntries(causes, 12),
                sortedEntries(difficulty, 5), sortedEntries(status, 5), reviewTotal);
    }

    private static List<Map<String, Object>> sortedEntries(Map<String, Integer> counts, int limit) {
        List<Map.Entry<String, Integer>> entries = new ArrayList<>(counts.entrySet());
        entries.sort((left, right) -> Integer.compare(right.getValue(), left.getValue()));
        List<Map<String, Object>> out = new ArrayList<>();
        for (int index = 0; index < Math.min(limit, entries.size()); index++) {
            Map.Entry<String, Integer> entry = entries.get(index);
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("name", entry.getKey());
            item.put("count", entry.getValue());
            out.add(item);
        }
        return out;
    }

    private static long number(Object value) {
        if (value instanceof Number number) return number.longValue();
        try {
            return Long.parseLong(String.valueOf(value));
        } catch (Exception ignored) {
            return 0;
        }
    }
}
