package com.cuoti.web.service;

import com.cuoti.web.config.MongoService;
import com.cuoti.web.web.ApiException;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.Sorts;
import com.mongodb.client.model.Updates;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 组卷读写（Node lib/mongo-store.js 的 mongoSavePaper / mongoListPapers / mongoDeletePaper / mongoRecordPaperResults）。
 * 与 Node 一致：这些路由要求 config.json 的题库根目录已配置（否则 409 “还没有建库”）；数据写入 Mongo papers 集合。
 */
@Service
public class PaperService {

    private final MongoService mongo;
    private final WorkspaceRoots roots;

    public PaperService(MongoService mongo, WorkspaceRoots roots) {
        this.mongo = mongo;
        this.roots = roots;
    }

    /** GET /api/papers → { papers: [...] }，按 createdAt 倒序，附加 path（等于 _id）。 */
    public Map<String, Object> listPapers(String ownerId) {
        roots.requireRoot();
        List<Map<String, Object>> papers = new ArrayList<>();
        mongo.collection("papers").find(Filters.eq("ownerId", ownerId))
                .sort(Sorts.descending("createdAt"))
                .forEach(row -> {
                    Map<String, Object> out = Values.map(BsonValues.jsonSafe(row));
                    if (out == null) return;
                    out.put("path", BsonValues.idString(row.get("_id")));
                    papers.add(out);
                });
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("papers", papers);
        return result;
    }

    /** POST /api/paper：保存一份组卷。 */
    public Map<String, Object> savePaper(String ownerId, Map<String, Object> payload) {
        roots.requireRoot();
        Map<String, Object> body = payload == null ? Map.of() : payload;
        List<Map<String, Object>> items = new ArrayList<>();
        if (body.get("items") instanceof List<?> rawItems) {
            for (Object raw : rawItems) {
                if (!(raw instanceof Map<?, ?>)) continue;
                Map<String, Object> item = Values.map(raw);
                if (item == null || !Values.truthy(item.get("id"))) continue;
                String id = String.valueOf(item.get("id"));
                String file = Values.textOr(item.get("file"), id);
                int hash = file.indexOf('#');
                if (hash >= 0) file = file.substring(0, hash);
                Map<String, Object> out = new LinkedHashMap<>();
                out.put("id", id);
                out.put("file", file);
                out.put("kind", "similar".equals(item.get("kind")) ? "similar" : "wrong");
                out.put("label", Values.text(item.get("label")));
                out.put("topic", Values.text(item.get("topic")));
                out.put("point", Values.text(item.get("point")));
                out.put("date", Values.text(item.get("date")));
                out.put("student", Values.text(item.get("student")));
                out.put("question", Values.text(item.get("question")));
                out.put("answer", Values.text(item.get("answer")));
                out.put("similarity", Values.text(item.get("similarity")));
                items.add(out);
            }
        }
        if (items.isEmpty()) throw new ApiException(400, "没有选中的题目");
        String scope = "all".equals(body.get("scope")) ? "all" : "student";
        String student = Values.text(body.get("student"));
        String dateRaw = Values.text(body.get("date"));
        String date = dateRaw.matches("\\d{4}-\\d{2}-\\d{2}") ? dateRaw : LocalDate.now().toString();
        String id = "paper_" + System.currentTimeMillis() + "_" + Ids.randomHex(5);
        Map<String, Object> paper = new LinkedHashMap<>();
        paper.put("_id", id);
        paper.put("path", id);
        paper.put("version", 1);
        paper.put("scope", scope);
        paper.put("student", student);
        paper.put("date", date);
        paper.put("title", Values.textOr(body.get("title"),
                "all".equals(scope) ? "跨学生 · 同类型重组卷" : student + " · 重组卷"));
        paper.put("answerMode", Values.textOr(body.get("answerMode"), "end"));
        paper.put("createdAt", BsonValues.nowIso());
        paper.put("completedAt", "");
        paper.put("results", new ArrayList<>());
        paper.put("items", items);
        Document doc = BsonValues.toDocument(paper);
        doc.put("ownerId", ownerId);
        mongo.collection("papers").insertOne(doc);
        return paper;
    }

    /** DELETE /api/paper?path=：删除组卷，返回 { id }。 */
    public Map<String, Object> deletePaper(String ownerId, String paperId) {
        roots.requireRoot();
        String id = Values.trimmed(paperId);
        if (id.isEmpty()) throw new ApiException(400, "缺少试卷编号");
        long deleted = mongo.collection("papers")
                .deleteOne(Filters.and(Filters.eq("ownerId", ownerId), Filters.eq("_id", id))).getDeletedCount();
        if (deleted == 0) throw new ApiException(404, "找不到这份试卷");
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", id);
        return out;
    }

    /** POST /api/paper/result：记录一次组卷结果，同时把涉及的题卡复习次数 +1。 */
    public Map<String, Object> recordResults(String ownerId, String paperId, Object rawResults) {
        roots.requireRoot();
        String id = Values.trimmed(paperId);
        if (id.isEmpty()) throw new ApiException(400, "缺少试卷路径");
        MongoCollection<Document> papers = mongo.collection("papers");
        Document paper = papers.find(Filters.and(Filters.eq("ownerId", ownerId), Filters.eq("_id", id))).first();
        if (paper == null) throw new ApiException(404, "找不到这份试卷记录");
        Map<String, Document> byId = new LinkedHashMap<>();
        if (paper.get("items") instanceof List<?> items) {
            for (Object raw : items) {
                if (raw instanceof Document item && item.get("id") != null) {
                    byId.put(String.valueOf(item.get("id")), item);
                }
            }
        }
        List<Map<String, Object>> rows = new ArrayList<>();
        if (rawResults instanceof List<?> results) {
            for (Object raw : results) {
                if (!(raw instanceof Map<?, ?>)) continue;
                Map<String, Object> result = Values.map(raw);
                if (result == null) continue;
                Document item = byId.get(String.valueOf(result.get("id")));
                if (item == null) continue;
                String cause = Values.textOr(result.get("cause"), "");
                if (cause.length() > 80) cause = cause.substring(0, 80);
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("id", item.get("id"));
                row.put("label", Values.text(item.get("label")));
                row.put("correct", Values.truthy(result.get("correct")));
                row.put("cause", cause);
                rows.add(row);
            }
        }
        if (rows.isEmpty()) throw new ApiException(400, "没有可记录的结果");

        Set<String> reviewed = new LinkedHashSet<>();
        for (Map<String, Object> row : rows) {
            Document item = byId.get(String.valueOf(row.get("id")));
            if (item != null) {
                String file = Values.text(item.get("file"));
                if (!file.isEmpty()) reviewed.add(file);
            }
        }
        if (!reviewed.isEmpty()) {
            List<String> files = new ArrayList<>(reviewed);
            MongoCollection<Document> cards = mongo.collection("cards");
            Bson cardFilter = Filters.and(Filters.eq("ownerId", ownerId),
                    Filters.or(Filters.in("_id", files), Filters.in("relPath", files)));
            cards.updateMany(cardFilter, Updates.inc("reviewCount", 1));
            List<Document> updated = new ArrayList<>();
            cards.find(cardFilter).projection(new Document("_id", 1).append("reviewCount", 1)).forEach(updated::add);
            Date now = new Date();
            for (Document card : updated) {
                long count = Math.max(0, number(card.get("reviewCount")));
                cards.updateOne(Filters.and(Filters.eq("ownerId", ownerId), Filters.eq("_id", card.get("_id"))),
                        Updates.combine(
                                Updates.set("meta.review_count", String.valueOf(count)),
                                Updates.set("updatedAt", now)));
            }
        }
        String completedAt = BsonValues.nowIso();
        papers.updateOne(Filters.and(Filters.eq("ownerId", ownerId), Filters.eq("_id", id)),
                Updates.combine(
                        Updates.set("completedAt", completedAt),
                        Updates.set("results", BsonValues.toMongo(rows))));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("path", id);
        out.put("completedAt", completedAt);
        out.put("updatedFiles", new ArrayList<>(reviewed));
        out.put("results", rows);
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
