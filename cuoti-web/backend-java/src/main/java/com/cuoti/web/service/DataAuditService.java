package com.cuoti.web.service;

import com.cuoti.web.config.MongoService;
import com.cuoti.web.web.ApiException;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.Sorts;
import org.bson.Document;
import org.bson.conversions.Bson;
import org.springframework.stereotype.Service;

import java.text.Collator;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * 数据审计与账号注销归档（Node lib/data-audit.js 的 Java 迁移，超管接口用）：
 * archiveAndDeleteWorkspace 把目标账号的学生/题卡/组卷/文档/快照复制进 data_audit_records 与 data_audits 后删除工作区数据；
 * listDataAudits / getDataAudit / listAccountAuditSummaries / listDataAuditLog 供 /api/superadmin/data-audits 使用。
 */
@Service
public class DataAuditService {

    private static final List<String> DATA_COLLECTIONS = List.of("students", "cards", "papers", "documents", "snapshots");
    private static final Pattern CARD_MARKUP = Pattern.compile("[#>*_`\\[\\]()!\\-]");
    private static final Pattern WHITESPACE = Pattern.compile("\\s+");

    private final MongoService mongo;

    public DataAuditService(MongoService mongo) {
        this.mongo = mongo;
    }

    // ================= 审计事件 =================

    public void logDataAuditEvent(String event, Map<String, Object> actor, Map<String, Object> details) {
        try {
            Map<String, Object> audit = new LinkedHashMap<>();
            audit.put("event", event == null ? "unknown" : event);
            audit.put("actorId", actor != null && actor.get("id") != null ? Values.text(actor.get("id")) : "");
            audit.put("actorAccountId", actor == null ? null : BsonValues.jsonSafe(actor.get("accountId")));
            audit.put("actorDisplayName", actor == null ? "" : Values.text(actor.get("displayName")));
            audit.put("details", details == null ? new LinkedHashMap<>() : details);
            audit.put("at", new Date());
            mongo.collection("data_audit_log").insertOne(BsonValues.toDocument(audit));
        } catch (Exception ignored) {
        }
    }

    public List<Map<String, Object>> listDataAuditLog(int limit) {
        int max = Math.max(1, Math.min(200, limit));
        List<Map<String, Object>> out = new ArrayList<>();
        mongo.collection("data_audit_log").find().sort(Sorts.descending("at")).limit(max)
                .forEach(doc -> out.add(asMap(BsonValues.jsonSafe(doc))));
        return out;
    }

    // ================= 注销归档 =================

    public Map<String, Object> archiveAndDeleteWorkspace(Document targetUser, Map<String, Object> actor) {
        if (!mongo.ready()) throw new ApiException(503, "MongoDB 未连接，无法归档账号数据");
        if (targetUser == null || Values.text(targetUser.get("id")).isEmpty()) {
            throw new ApiException(400, "缺少要归档的账号");
        }
        String ownerId = Values.text(targetUser.get("id"));
        String archiveId = "audit_" + System.currentTimeMillis() + "_" + Ids.randomHex(5);
        Map<String, Object> counts = new LinkedHashMap<>();
        Date now = new Date();
        try {
            for (String name : DATA_COLLECTIONS) {
                List<Document> docs = new ArrayList<>();
                mongo.collection(name).find(Filters.eq("ownerId", ownerId)).forEach(docs::add);
                counts.put(name, docs.size());
                if (docs.isEmpty()) continue;
                List<Document> records = new ArrayList<>();
                for (Document doc : docs) {
                    Map<String, Object> data = new LinkedHashMap<>();
                    for (Map.Entry<String, Object> entry : doc.entrySet()) {
                        if ("ownerId".equals(entry.getKey())) continue;
                        data.put(entry.getKey(), BsonValues.jsonSafe(entry.getValue()));
                    }
                    Document record = new Document()
                            .append("archiveId", archiveId)
                            .append("collection", name)
                            .append("originalId", BsonValues.jsonSafe(doc.get("_id")))
                            .append("data", BsonValues.toDocument(data))
                            .append("createdAt", now);
                    records.add(record);
                }
                for (int i = 0; i < records.size(); i += 200) {
                    mongo.collection("data_audit_records").insertMany(records.subList(i, Math.min(records.size(), i + 200)));
                }
            }
            long totalRecords = 0;
            for (Object value : counts.values()) totalRecords += ((Number) value).longValue();
            Document meta = new Document()
                    .append("_id", archiveId)
                    .append("type", "account_deleted")
                    .append("hostOwnerId", actor == null ? "" : Values.text(actor.get("id")))
                    .append("hostAccountId", actor == null ? null : actor.get("accountId"))
                    .append("hostDisplayName", actor == null ? "" : Values.text(actor.get("displayName")))
                    .append("targetOwnerId", targetUser.get("id"))
                    .append("targetAccountId", targetUser.get("accountId"))
                    .append("targetDisplayName", Values.text(targetUser.get("displayName")))
                    .append("targetEmail", Values.text(targetUser.get("email")))
                    .append("counts", BsonValues.toDocument(counts))
                    .append("totalRecords", totalRecords)
                    .append("createdAt", now);
            mongo.collection("data_audits").insertOne(meta);
        } catch (Exception error) {
            try { mongo.collection("data_audit_records").deleteMany(Filters.eq("archiveId", archiveId)); } catch (Exception ignored) { }
            try { mongo.collection("data_audits").deleteOne(Filters.eq("_id", archiveId)); } catch (Exception ignored) { }
            throw error instanceof ApiException api ? api : new ApiException(500, error.getMessage() == null ? "归档失败" : error.getMessage());
        }
        for (String name : DATA_COLLECTIONS) mongo.collection(name).deleteMany(Filters.eq("ownerId", ownerId));
        try {
            mongo.collection("data_audits").updateOne(Filters.eq("_id", archiveId), new Document("$set", new Document("dataDeletedAt", new Date())));
        } catch (Exception ignored) {
        }
        Map<String, Object> details = new LinkedHashMap<>();
        details.put("archiveId", archiveId);
        details.put("targetAccountId", targetUser.get("accountId"));
        details.put("targetDisplayName", Values.text(targetUser.get("displayName")));
        details.put("counts", counts);
        logDataAuditEvent("account_deleted_archive", actor, details);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("archiveId", archiveId);
        result.put("counts", counts);
        long totalRecords = 0;
        for (Object value : counts.values()) totalRecords += ((Number) value).longValue();
        result.put("totalRecords", totalRecords);
        return result;
    }

    // ================= 读取归档 =================

    public List<Map<String, Object>> listDataAudits() {
        List<Map<String, Object>> out = new ArrayList<>();
        mongo.collection("data_audits").find(Filters.eq("type", "account_deleted"))
                .sort(Sorts.descending("createdAt"))
                .forEach(doc -> out.add(asMap(BsonValues.jsonSafe(doc))));
        return out;
    }

    public Map<String, Object> getDataAudit(String archiveId) {
        String id = archiveId == null ? "" : archiveId.trim();
        if (id.isEmpty()) return null;
        Document meta = mongo.collection("data_audits").find(Filters.and(Filters.eq("_id", id), Filters.eq("type", "account_deleted"))).first();
        if (meta == null) return null;
        List<Document> records = new ArrayList<>();
        mongo.collection("data_audit_records").find(Filters.eq("archiveId", id)).forEach(records::add);
        List<Map<String, Object>> students = new ArrayList<>();
        List<Map<String, Object>> cards = new ArrayList<>();
        List<Map<String, Object>> papers = new ArrayList<>();
        List<Map<String, Object>> documents = new ArrayList<>();
        for (Document record : records) {
            String collection = Values.text(record.get("collection"));
            Map<String, Object> doc = asMap(BsonValues.jsonSafe(record.get("data")));
            if (doc == null) doc = new LinkedHashMap<>();
            switch (collection) {
                case "students" -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("name", Values.text(doc.get("name")));
                    item.put("grade", Values.text(doc.get("grade")));
                    item.put("group", Values.truthy(doc.get("group")) ? doc.get("group") : (Values.truthy(doc.get("class_name")) ? doc.get("class_name") : ""));
                    item.put("createdAt", Values.truthy(doc.get("created_at")) ? doc.get("created_at") : (Values.truthy(doc.get("createdAt")) ? doc.get("createdAt") : ""));
                    students.add(item);
                }
                case "cards" -> cards.add(cardPreview(doc));
                case "papers" -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("title", Values.truthy(doc.get("title")) ? doc.get("title") : "未命名组卷");
                    item.put("student", doc.getOrDefault("student", ""));
                    item.put("date", doc.getOrDefault("date", ""));
                    item.put("itemCount", doc.get("items") instanceof List<?> items ? items.size() : 0);
                    papers.add(item);
                }
                case "documents" -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("title", Values.truthy(doc.get("title")) ? doc.get("title")
                            : (Values.truthy(doc.get("type")) ? doc.get("type") : "未命名文档"));
                    item.put("type", doc.getOrDefault("type", ""));
                    item.put("student", doc.getOrDefault("student", ""));
                    item.put("createdAt", Values.truthy(doc.get("createdAt")) ? doc.get("createdAt")
                            : (Values.truthy(doc.get("created_at")) ? doc.get("created_at") : ""));
                    documents.add(item);
                }
                default -> {
                }
            }
        }
        Collator zh = Collator.getInstance(Locale.CHINA);
        students.sort((a, b) -> zh.compare(Values.text(a.get("name")), Values.text(b.get("name"))));
        cards.sort((a, b) -> Values.text(b.get("date")).compareTo(Values.text(a.get("date"))));
        documents.sort((a, b) -> Values.text(b.get("createdAt")).compareTo(Values.text(a.get("createdAt"))));
        Map<String, Object> out = asMap(BsonValues.jsonSafe(meta));
        Map<String, Object> preview = new LinkedHashMap<>();
        preview.put("students", students);
        preview.put("cards", cards);
        preview.put("papers", papers);
        preview.put("documents", documents);
        out.put("preview", preview);
        return out;
    }

    private static Map<String, Object> cardPreview(Map<String, Object> doc) {
        String raw = Values.truthy(doc.get("question")) ? Values.text(doc.get("question")) : Values.text(doc.get("body"));
        String text = CARD_MARKUP.matcher(raw).replaceAll(" ");
        text = WHITESPACE.matcher(text).replaceAll(" ").trim();
        if (text.length() > 140) text = text.substring(0, 140);
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("originalId", Values.text(BsonValues.idString(doc.get("_id"))));
        item.put("student", doc.getOrDefault("student", ""));
        item.put("date", doc.getOrDefault("date", ""));
        item.put("type", "similar".equals(Values.text(doc.get("type"))) ? "similar" : "wrong");
        item.put("topic", doc.getOrDefault("topic", ""));
        item.put("point", doc.getOrDefault("point", ""));
        item.put("cause", doc.getOrDefault("cause", ""));
        item.put("difficulty", doc.getOrDefault("difficulty", ""));
        item.put("status", doc.getOrDefault("status", ""));
        item.put("text", text);
        item.put("imageCount", doc.get("images") instanceof List<?> images ? images.size() : 0);
        return item;
    }

    // ================= 账号数据概览 =================

    public Map<String, Object> getAccountAudit(String ownerId) {
        String id = ownerId == null ? "" : ownerId.trim();
        if (id.isEmpty()) return null;
        Document user = mongo.collection("users").find(Filters.eq("id", id)).first();
        if (user == null) return null;
        List<Document> students = new ArrayList<>();
        List<Document> cards = new ArrayList<>();
        List<Document> papers = new ArrayList<>();
        List<Document> documents = new ArrayList<>();
        List<Document> importedFiles = new ArrayList<>();
        mongo.collection("students").find(Filters.eq("ownerId", id)).sort(Sorts.ascending("name")).forEach(students::add);
        mongo.collection("cards").find(Filters.eq("ownerId", id)).sort(Sorts.orderBy(Sorts.descending("date"), Sorts.descending("createdAt"))).forEach(cards::add);
        mongo.collection("papers").find(Filters.eq("ownerId", id)).sort(Sorts.descending("createdAt")).forEach(papers::add);
        mongo.collection("documents").find(Filters.eq("ownerId", id)).sort(Sorts.orderBy(Sorts.descending("updatedAt"), Sorts.descending("createdAt"))).forEach(documents::add);
        mongo.collection("imported_files").find(Filters.eq("ownerId", id)).projection(new Document("data", 0))
                .sort(Sorts.descending("createdAt")).forEach(importedFiles::add);
        Collator zh = Collator.getInstance(Locale.CHINA);
        List<Map<String, Object>> studentRows = new ArrayList<>();
        for (Document doc : students) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("name", Values.text(doc.get("name")));
            item.put("grade", Values.text(doc.get("grade")));
            item.put("group", Values.truthy(doc.get("group")) ? doc.get("group") : (Values.truthy(doc.get("class_name")) ? doc.get("class_name") : ""));
            item.put("createdAt", Values.truthy(doc.get("created_at")) ? doc.get("created_at") : (Values.truthy(doc.get("createdAt")) ? doc.get("createdAt") : ""));
            studentRows.add(item);
        }
        studentRows.sort((a, b) -> zh.compare(Values.text(a.get("name")), Values.text(b.get("name"))));
        List<Map<String, Object>> cardRows = new ArrayList<>();
        for (Document doc : cards) cardRows.add(cardPreview(asMap(BsonValues.jsonSafe(doc))));
        cardRows.sort((a, b) -> Values.text(b.get("date")).compareTo(Values.text(a.get("date"))));
        List<Map<String, Object>> paperRows = new ArrayList<>();
        for (Document doc : papers) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("title", Values.truthy(doc.get("title")) ? doc.get("title") : "未命名组卷");
            item.put("student", doc.getOrDefault("student", ""));
            item.put("date", doc.getOrDefault("date", ""));
            item.put("itemCount", doc.get("items") instanceof List<?> items ? items.size() : 0);
            paperRows.add(item);
        }
        List<Map<String, Object>> documentRows = new ArrayList<>();
        for (Document doc : documents) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("title", Values.truthy(doc.get("title")) ? doc.get("title") : (Values.truthy(doc.get("type")) ? doc.get("type") : "未命名文档"));
            item.put("type", doc.getOrDefault("type", ""));
            item.put("student", doc.getOrDefault("student", ""));
            item.put("createdAt", Values.truthy(doc.get("createdAt")) ? doc.get("createdAt") : (Values.truthy(doc.get("created_at")) ? doc.get("created_at") : ""));
            documentRows.add(item);
        }
        List<Map<String, Object>> importedRows = new ArrayList<>();
        for (Document doc : importedFiles) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("kind", doc.getOrDefault("kind", ""));
            item.put("name", doc.getOrDefault("name", ""));
            item.put("title", doc.getOrDefault("title", ""));
            item.put("student", doc.getOrDefault("student", ""));
            item.put("createdAt", doc.getOrDefault("createdAt", ""));
            importedRows.add(asMap(BsonValues.jsonSafe(item)));
        }
        Map<String, Object> preview = new LinkedHashMap<>();
        preview.put("students", studentRows);
        preview.put("cards", cardRows);
        preview.put("papers", paperRows);
        preview.put("documents", documentRows);
        preview.put("importedFiles", importedRows);
        long similar = 0;
        long reports = 0;
        long profiles = 0;
        for (Document doc : cards) if ("similar".equals(Values.text(doc.get("type")))) similar++;
        for (Document doc : documents) {
            String type = Values.text(doc.get("type"));
            if ("学习报告".equals(type)) reports++;
            if ("学生画像分析".equals(type)) profiles++;
        }
        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("students", students.size());
        counts.put("cards", cards.size());
        counts.put("wrongCards", Math.max(0, cards.size() - similar));
        counts.put("similarCards", similar);
        counts.put("papers", papers.size());
        counts.put("reports", reports);
        counts.put("profiles", profiles);
        counts.put("documents", documents.size());
        counts.put("importedFiles", importedFiles.size());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", Values.text(user.get("id")));
        out.put("accountId", user.get("accountId") instanceof Number n ? n.longValue() : null);
        String displayName = Values.text(user.get("displayName"));
        if (displayName.isEmpty()) displayName = Values.text(user.get("username"));
        if (displayName.isEmpty()) displayName = "未命名账号";
        out.put("displayName", displayName);
        out.put("email", Values.text(user.get("email")));
        out.put("role", "super_admin".equals(Values.text(user.get("role"))) ? "super_admin" : "user");
        out.put("status", Values.truthy(user.get("status")) ? Values.text(user.get("status")) : "active");
        out.put("createdAt", user.get("createdAt"));
        out.put("lastLoginAt", user.get("lastLoginAt"));
        out.put("counts", counts);
        out.put("preview", preview);
        return asMap(BsonValues.jsonSafe(out));
    }

    public List<Map<String, Object>> listAccountAuditSummaries() {
        List<Document> users = new ArrayList<>();
        mongo.collection("users").find().forEach(users::add);
        Map<String, Long> students = ownerCountMap("students", null);
        Map<String, Long> cards = ownerCountMap("cards", null);
        Map<String, Long> similarCards = ownerCountMap("cards", Filters.eq("type", "similar"));
        Map<String, Long> papers = ownerCountMap("papers", null);
        Map<String, Long> documents = ownerCountMap("documents", null);
        Map<String, Long> reports = ownerCountMap("documents", Filters.eq("type", "学习报告"));
        Map<String, Long> profiles = ownerCountMap("documents", Filters.eq("type", "学生画像分析"));
        Map<String, Long> importedFiles = ownerCountMap("imported_files", null);
        Collator zh = Collator.getInstance(Locale.CHINA);
        users.sort((a, b) -> {
            long ai = a.get("accountId") instanceof Number n ? n.longValue() : Long.MAX_VALUE;
            long bi = b.get("accountId") instanceof Number n ? n.longValue() : Long.MAX_VALUE;
            int cmp = Long.compare(ai, bi);
            if (cmp != 0) return cmp;
            return zh.compare(Values.text(a.get("displayName")), Values.text(b.get("displayName")));
        });
        List<Map<String, Object>> out = new ArrayList<>();
        for (Document user : users) {
            String id = Values.text(user.get("id"));
            long allCards = cards.getOrDefault(id, 0L);
            long similar = similarCards.getOrDefault(id, 0L);
            Map<String, Object> counts = new LinkedHashMap<>();
            counts.put("students", students.getOrDefault(id, 0L));
            counts.put("cards", allCards);
            counts.put("wrongCards", Math.max(0, allCards - similar));
            counts.put("similarCards", similar);
            counts.put("papers", papers.getOrDefault(id, 0L));
            counts.put("reports", reports.getOrDefault(id, 0L));
            counts.put("profiles", profiles.getOrDefault(id, 0L));
            counts.put("documents", documents.getOrDefault(id, 0L));
            counts.put("importedFiles", importedFiles.getOrDefault(id, 0L));
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", id);
            item.put("accountId", user.get("accountId") instanceof Number n ? n.longValue() : null);
            String displayName = Values.text(user.get("displayName"));
            if (displayName.isEmpty()) displayName = Values.text(user.get("username"));
            if (displayName.isEmpty()) displayName = "未命名账号";
            item.put("displayName", displayName);
            item.put("email", Values.text(user.get("email")));
            item.put("role", "super_admin".equals(Values.text(user.get("role"))) ? "super_admin" : "user");
            item.put("status", Values.truthy(user.get("status")) ? Values.text(user.get("status")) : "active");
            item.put("createdAt", user.get("createdAt"));
            item.put("lastLoginAt", user.get("lastLoginAt"));
            item.put("counts", counts);
            out.add(asMap(BsonValues.jsonSafe(item)));
        }
        return out;
    }

    private Map<String, Long> ownerCountMap(String collection, Bson match) {
        List<Bson> pipeline = new ArrayList<>();
        if (match != null) pipeline.add(new Document("$match", match.toBsonDocument()));
        pipeline.add(new Document("$group", new Document("_id", "$ownerId").append("count", new Document("$sum", 1))));
        Map<String, Long> out = new LinkedHashMap<>();
        mongo.collection(collection).aggregate(pipeline).forEach(doc -> {
            out.put(Values.text(doc.get("_id")), ((Number) doc.getOrDefault("count", 0)).longValue());
        });
        return out;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> asMap(Object value) {
        return value instanceof Map<?, ?> map ? (Map<String, Object>) map : new LinkedHashMap<>();
    }
}
