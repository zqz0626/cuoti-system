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
 * 题卡读写（Node lib/mongo-store.js 的 mongoSaveCard / readMongoCard / mongoUpdateCard / mongoAdjustReviewCount）。
 * 只支持 Mongo 模式（生产当前即 Mongo）；与 Node 一样按 ownerId 隔离，题卡 _id 即 path。
 */
@Service
public class CardService {

    private static final List<String> DIFFICULTIES = List.of("易", "中", "难");
    private static final List<String> CORE_FIELDS = List.of("question", "answer", "analysis");

    private final MongoService mongo;

    public CardService(MongoService mongo) {
        this.mongo = mongo;
    }

    /** 保存错题（新建）。返回 { path, image, date }，与 Node mongoSaveCard 一致。 */
    public Map<String, Object> saveCard(String ownerId, Map<String, Object> payload) {
        Map<String, Object> body = payload == null ? Map.of() : payload;
        MongoCollection<Document> cards = mongo.collection("cards");
        MongoCollection<Document> students = mongo.collection("students");
        String student = Values.trimmed(body.get("student"));
        String question = Values.trimmed(body.get("question"));
        String image = dataImage(body.get("image"));
        String answerImage = dataImage(body.get("answerImage"));
        if (student.isEmpty() || (question.isEmpty() && image.isEmpty())) {
            throw new ApiException(400, "缺少学生，以及原题或题图");
        }
        if (students.find(Filters.and(Filters.eq("ownerId", ownerId), Filters.eq("name", student))).first() == null) {
            throw new ApiException(400, "学生「" + student + "」不存在，先新增学生");
        }
        String id = "mongo_" + System.currentTimeMillis() + "_" + Ids.randomHex(5);
        String date = LocalDate.now().toString();
        String topic = Values.trimmed(Values.firstText(body.get("topic"), body.get("customTopic")));
        if (topic.isEmpty()) topic = "未分类";
        String point = Values.trimmed(body.get("point"));
        String cause = Values.trimmed(body.get("cause"));
        if (cause.isEmpty()) cause = "待分析";
        String answer = Values.trimmed(Values.firstText(body.get("correctAnswer"), body.get("answer")));
        String analysis = Values.trimmed(body.get("analysis"));
        String notes = Values.trimmed(body.get("notes"));
        String myAnswer = Values.trimmed(body.get("myAnswer"));
        List<String> tags = TagUtils.normalizeTags(body.get("tags"));
        List<Document> images = new ArrayList<>();
        if (!image.isEmpty()) images.add(new Document("name", "题图").append("path", image));
        if (!answerImage.isEmpty()) images.add(new Document("name", "学生错误答案").append("path", answerImage));

        StringBuilder steps = new StringBuilder();
        if (body.get("steps") instanceof List<?> stepList) {
            int index = 0;
            for (Object rawStep : stepList) {
                int number = index + 1;
                index++;
                Map<String, Object> step = Values.map(rawStep);
                String title = step == null ? "" : Values.text(step.get("title"));
                if (title.isEmpty()) title = "第 " + number + " 步";
                String detail = step == null ? "" : Values.text(step.get("detail"));
                if (detail.isEmpty()) continue;
                if (steps.length() > 0) steps.append('\n');
                steps.append(number).append(". **").append(title).append("**：").append(detail);
            }
        }

        StringBuilder cardBody = new StringBuilder();
        cardBody.append("> 这里只写关键步骤和检查点，不整篇复制解析。\n\n");
        cardBody.append("## 原题\n\n").append(question.isEmpty() ? "（见题图）" : question).append("\n\n");
        cardBody.append("**我的答案：** ").append(myAnswer).append("\n\n");
        cardBody.append("**正确答案：** ").append(answer).append("\n\n");
        cardBody.append("## 错因\n\n").append(cause).append("\n\n");
        cardBody.append("## 易错点\n\n- 先看清题目条件和范围\n- 每一步检查符号和依据\n\n");
        cardBody.append("## 解题过程\n\n**思路：** ")
                .append(analysis.isEmpty() ? "先提取条件，再按对应知识点一步步处理。" : analysis).append("\n\n");
        if (steps.length() > 0) cardBody.append("**分析过程：**\n\n").append(steps).append("\n\n");
        cardBody.append("**答案：** ").append(answer).append("\n\n");
        if (!notes.isEmpty()) cardBody.append("## 补充备注\n\n").append(notes).append("\n\n");
        cardBody.append("## 总结\n\n- 识别信号：").append(!point.isEmpty() ? point : topic)
                .append("\n- 通法：先列条件，再计算，最后检验\n- 检查点：符合题目所有限制\n- 下次遇到：不要跳步，先写清依据\n");

        String grade = Values.text(body.get("grade"));
        String topicId = Values.text(body.get("topic_id"));
        String source = Values.textOr(body.get("source"), "手动录入");
        String difficultyRaw = Values.text(body.get("difficulty"));
        String difficulty = DIFFICULTIES.contains(difficultyRaw) ? difficultyRaw : "中";
        String status = "已分析".equals(body.get("status")) ? "已分析" : "待分析";

        Document meta = new Document("student", student)
                .append("grade", grade)
                .append("date", date)
                .append("recorded_at", BsonValues.nowIso())
                .append("topic_id", topicId)
                .append("topic", topic)
                .append("point", point)
                .append("cause", cause)
                .append("cause_2", "")
                .append("source", source)
                .append("difficulty", difficulty)
                .append("status", status)
                .append("tags", tags)
                .append("review_count", "0");
        Document card = new Document("_id", id)
                .append("relPath", id)
                .append("type", "wrong")
                .append("student", student)
                .append("grade", grade)
                .append("topicId", topicId)
                .append("topic", topic)
                .append("point", point)
                .append("cause", cause)
                .append("status", status)
                .append("difficulty", difficulty)
                .append("reviewCount", 0)
                .append("date", date)
                .append("dir", "")
                .append("images", images)
                .append("meta", meta)
                .append("body", cardBody.toString())
                .append("similar", new ArrayList<>())
                .append("tags", tags)
                .append("notes", notes)
                .append("createdAt", new Date())
                .append("ownerId", ownerId);
        cards.insertOne(card);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("path", id);
        out.put("image", "");
        out.put("date", date);
        return out;
    }

    /** 读取题卡详情：错题附带同类型题列表；同类型题附带关联错题摘要（Node readMongoCard）。 */
    public Map<String, Object> getCard(String ownerId, String relPath) {
        MongoCollection<Document> cards = mongo.collection("cards");
        String key = Values.trimmed(relPath);
        Document card = key.isEmpty() ? null : cards.find(Filters.and(
                Filters.eq("ownerId", ownerId),
                Filters.or(Filters.eq("_id", key), Filters.eq("relPath", key)))).first();
        if (card == null) throw new ApiException(404, "找不到这张错题卡");
        Map<String, Object> copy = Values.map(BsonValues.jsonSafe(card));
        if (copy == null) copy = new LinkedHashMap<>();
        copy.remove("_id");
        copy.remove("syncedAt");
        if (isSimilarCard(card)) {
            List<String> ids = Values.stringList(card.get("relatedWrongIds"));
            List<Document> wrongs = new ArrayList<>();
            if (!ids.isEmpty()) {
                cards.find(Filters.and(Filters.eq("ownerId", ownerId), Filters.in("_id", ids),
                        Filters.ne("type", "similar"))).forEach(wrongs::add);
            }
            List<String> keptIds = new ArrayList<>();
            List<Map<String, Object>> relatedWrongs = new ArrayList<>();
            for (Document wrong : wrongs) {
                keptIds.add(BsonValues.idString(wrong.get("_id")));
                relatedWrongs.add(wrongSummary(wrong));
            }
            copy.put("relatedWrongIds", keptIds);
            copy.put("relatedWrongs", relatedWrongs);
            copy.put("similar", new ArrayList<>());
        } else {
            List<Document> similarDocs = new ArrayList<>();
            cards.find(Filters.and(Filters.eq("ownerId", ownerId), Filters.eq("type", "similar"),
                            Filters.eq("relatedWrongIds", card.get("_id"))))
                    .sort(Sorts.orderBy(Sorts.descending("date"), Sorts.descending("createdAt")))
                    .forEach(similarDocs::add);
            List<Map<String, Object>> similar = new ArrayList<>();
            if (!similarDocs.isEmpty()) {
                for (Document doc : similarDocs) similar.add(similarForCard(doc));
            } else if (card.get("similar") instanceof List<?> legacy) {
                for (Object item : legacy) {
                    Map<String, Object> map = Values.map(BsonValues.jsonSafe(item));
                    if (map != null) similar.add(map);
                }
            }
            copy.put("similar", similar);
        }
        return copy;
    }

    /** 部分更新题卡（Node mongoUpdateCard）。返回 { path }。 */
    public Map<String, Object> updateCard(String ownerId, Map<String, Object> payload) {
        Map<String, Object> body = payload == null ? Map.of() : payload;
        String path = Values.trimmed(body.get("path"));
        if (path.isEmpty()) throw new ApiException(400, "缺少题卡 path");
        MongoCollection<Document> cards = mongo.collection("cards");
        Document card = cards.find(Filters.and(Filters.eq("ownerId", ownerId), Filters.eq("_id", path))).first();
        if (card == null) throw new ApiException(404, "找不到这张题卡");

        Map<String, Object> fields = new LinkedHashMap<>();
        for (String key : List.of("topic", "point", "cause", "difficulty", "status")) {
            if (body.containsKey(key)) fields.put(key, Values.trimmed(body.get(key)));
        }
        if (fields.containsKey("topic") && ((String) fields.get("topic")).isEmpty()) fields.put("topic", "未分类");
        if (fields.containsKey("cause") && ((String) fields.get("cause")).isEmpty()) fields.put("cause", "待分析");
        if (fields.containsKey("difficulty") && !DIFFICULTIES.contains(fields.get("difficulty"))) {
            fields.put("difficulty", "中");
        }
        if (fields.containsKey("status")) {
            String status = (String) fields.get("status");
            fields.put("status", List.of("已分析", "拓展").contains(status) ? "已分析" : "待分析");
        }
        if (body.containsKey("body")) fields.put("body", Values.text(body.get("body")));

        boolean similarCoreChanged = false;
        if (isSimilarCard(card)) {
            for (String key : CORE_FIELDS) {
                if (body.containsKey(key)) {
                    fields.put(key, Values.text(body.get(key)));
                    similarCoreChanged = true;
                }
            }
            if (similarCoreChanged && !body.containsKey("body")) {
                String question = fields.containsKey("question") ? (String) fields.get("question")
                        : Values.text(card.get("question"));
                String answer = fields.containsKey("answer") ? (String) fields.get("answer")
                        : Values.text(card.get("answer"));
                String analysis = fields.containsKey("analysis") ? (String) fields.get("analysis")
                        : Values.text(card.get("analysis"));
                String source = !Values.text(card.get("source")).isEmpty() ? Values.text(card.get("source"))
                        : metaText(card, "source");
                fields.put("body", buildSimilarBody(question, answer, analysis,
                        Values.text(card.get("similarity")), source, Values.text(card.get("notes"))));
            }
        }
        if (body.containsKey("tags")) fields.put("tags", TagUtils.normalizeTags(body.get("tags")));
        if (body.containsKey("relatedWrongIds") && isSimilarCard(card)) {
            List<String> requested = parseIdList(body.get("relatedWrongIds"));
            Set<String> valid = new LinkedHashSet<>();
            if (!requested.isEmpty()) {
                cards.find(Filters.and(Filters.eq("ownerId", ownerId), Filters.in("_id", requested),
                                Filters.ne("type", "similar")))
                        .projection(new Document("_id", 1))
                        .forEach(doc -> valid.add(BsonValues.idString(doc.get("_id"))));
            }
            List<String> kept = new ArrayList<>();
            for (String id : requested) if (valid.contains(id)) kept.add(id);
            fields.put("relatedWrongIds", kept);
        }
        if (body.containsKey("topicId")) fields.put("topicId", Values.text(body.get("topicId")));
        fields.put("updatedAt", new Date());

        Map<String, Object> metaPatch = new LinkedHashMap<>();
        for (String key : List.of("topic", "point", "cause", "difficulty", "status", "tags")) {
            if (fields.containsKey(key)) metaPatch.put(key, fields.get(key));
        }
        if (body.containsKey("body") || similarCoreChanged) metaPatch.put("updated_at", BsonValues.nowIso());

        List<Bson> updates = new ArrayList<>();
        for (Map.Entry<String, Object> entry : fields.entrySet()) {
            updates.add(Updates.set(entry.getKey(), entry.getValue()));
        }
        if (!metaPatch.isEmpty()) {
            Document merged = new Document(meta(card));
            merged.putAll(metaPatch);
            updates.add(Updates.set("meta", merged));
        }
        cards.updateOne(Filters.and(Filters.eq("ownerId", ownerId), Filters.eq("_id", path)),
                Updates.combine(updates.toArray(new Bson[0])));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("path", path);
        return out;
    }

    /** 调整复习次数（Node mongoAdjustReviewCount），结果不小于 0。 */
    public Map<String, Object> adjustReview(String ownerId, Map<String, Object> payload) {
        Map<String, Object> body = payload == null ? Map.of() : payload;
        String key = Values.trimmed(body.get("path"));
        if (key.isEmpty()) throw new ApiException(400, "缺少题卡路径");
        double deltaRaw;
        Object deltaValue = body.get("delta");
        if (deltaValue instanceof Number number) deltaRaw = number.doubleValue();
        else if (deltaValue instanceof String text && !text.trim().isEmpty()) {
            try {
                deltaRaw = Double.parseDouble(text.trim());
            } catch (NumberFormatException error) {
                throw new ApiException(400, "增量必须是非零整数");
            }
        } else {
            throw new ApiException(400, "增量必须是非零整数");
        }
        if (!Double.isFinite(deltaRaw) || deltaRaw != Math.rint(deltaRaw) || deltaRaw == 0) {
            throw new ApiException(400, "增量必须是非零整数");
        }
        long delta = (long) deltaRaw;
        MongoCollection<Document> cards = mongo.collection("cards");
        Document card = cards.find(Filters.and(Filters.eq("ownerId", ownerId),
                Filters.or(Filters.eq("_id", key), Filters.eq("relPath", key)))).first();
        if (card == null) throw new ApiException(404, "找不到这张题卡");
        long current = Math.max(0, number(card.get("reviewCount")));
        long next = Math.max(0, current + delta);
        cards.updateOne(Filters.and(Filters.eq("ownerId", ownerId), Filters.eq("_id", card.get("_id"))),
                Updates.combine(
                        Updates.set("reviewCount", next),
                        Updates.set("meta.review_count", String.valueOf(next)),
                        Updates.set("updatedAt", new Date())));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("path", !Values.text(card.get("relPath")).isEmpty()
                ? Values.text(card.get("relPath")) : BsonValues.idString(card.get("_id")));
        out.put("reviewCount", next);
        return out;
    }

    // ------------------------------------------------------------------ 辅助

    private static boolean isSimilarCard(Document card) {
        return "similar".equals(card.get("type"));
    }

    private static String dataImage(Object value) {
        if (value instanceof String text && text.toLowerCase().startsWith("data:image/")) return text;
        return "";
    }

    private static String metaText(Document card, String key) {
        return meta(card).get(key) == null ? "" : String.valueOf(meta(card).get(key));
    }

    private static Document meta(Document card) {
        return card.get("meta") instanceof Document document ? document : new Document();
    }

    /** Node lib/similar.js 的 buildSimilarBody：依据同类型题字段重新拼装 Markdown 正文。 */
    private static String buildSimilarBody(String question, String answer, String analysis,
                                           String similarity, String source, String notes) {
        List<String> parts = new ArrayList<>();
        parts.add("## 原题\n\n" + (question == null || question.isEmpty() ? "（见题图）" : question));
        if (analysis != null && !analysis.isEmpty()) parts.add("## 解题过程\n\n" + analysis);
        if (answer != null && !answer.isEmpty()) parts.add("## 答案\n\n" + answer);
        if (similarity != null && !similarity.isEmpty()) parts.add("## 相似点\n\n- " + similarity);
        if (source != null && !source.isEmpty()) parts.add("## 来源\n\n" + source);
        if (notes != null && !notes.isEmpty()) parts.add("## 补充备注\n\n" + notes);
        return String.join("\n\n", parts);
    }

    private static List<String> parseIdList(Object value) {
        Set<String> ids = new LinkedHashSet<>();
        if (value instanceof List<?> list) {
            for (Object item : list) {
                String id = Values.text(item).trim();
                if (!id.isEmpty()) ids.add(id);
            }
        } else if (value != null) {
            for (String item : String.valueOf(value).split(",")) {
                String id = item.trim();
                if (!id.isEmpty()) ids.add(id);
            }
        }
        return new ArrayList<>(ids);
    }

    private static Map<String, Object> wrongSummary(Document doc) {
        Document meta = meta(doc);
        String grade = !Values.text(doc.get("grade")).isEmpty() ? Values.text(doc.get("grade"))
                : Values.text(meta.get("grade"));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", BsonValues.idString(doc.get("_id")));
        out.put("relPath", !Values.text(doc.get("relPath")).isEmpty() ? Values.text(doc.get("relPath"))
                : BsonValues.idString(doc.get("_id")));
        out.put("type", "wrong");
        out.put("student", Values.text(doc.get("student")));
        out.put("grade", grade);
        out.put("date", Values.text(doc.get("date")));
        out.put("topic", Values.textOr(doc.get("topic"), "未分类"));
        out.put("point", Values.text(doc.get("point")));
        out.put("cause", Values.textOr(doc.get("cause"), "待确认"));
        out.put("difficulty", Values.textOr(doc.get("difficulty"), "未标定"));
        out.put("status", Values.textOr(doc.get("status"), "待分析"));
        return out;
    }

    private static Map<String, Object> similarSummary(Document doc) {
        Document meta = meta(doc);
        List<String> relatedWrongIds = Values.stringList(doc.get("relatedWrongIds"));
        List<String> tags = doc.get("tags") instanceof List<?> list ? Values.stringList(list)
                : meta.get("tags") instanceof List<?> list ? Values.stringList(list) : List.of();
        String source = !Values.text(doc.get("source")).isEmpty() ? Values.text(doc.get("source"))
                : Values.text(meta.get("source"));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", BsonValues.idString(doc.get("_id")));
        out.put("relPath", !Values.text(doc.get("relPath")).isEmpty() ? Values.text(doc.get("relPath"))
                : BsonValues.idString(doc.get("_id")));
        out.put("type", "similar");
        out.put("kind", "similar");
        out.put("student", Values.text(doc.get("student")));
        out.put("studentName", Values.text(doc.get("student")));
        out.put("grade", !Values.text(doc.get("grade")).isEmpty() ? Values.text(doc.get("grade"))
                : Values.text(meta.get("grade")));
        out.put("date", Values.text(doc.get("date")));
        out.put("topicId", !Values.text(doc.get("topicId")).isEmpty() ? Values.text(doc.get("topicId"))
                : Values.text(meta.get("topic_id")));
        out.put("topic", Values.textOr(doc.get("topic"), "未分类"));
        out.put("point", Values.text(doc.get("point")));
        out.put("cause", Values.textOr(doc.get("cause"), "待分析"));
        out.put("difficulty", Values.textOr(doc.get("difficulty"), "未标定"));
        out.put("status", Values.textOr(doc.get("status"), "待分析"));
        out.put("reviewCount", Math.max(0, number(doc.get("reviewCount"))));
        out.put("tags", tags);
        out.put("source", source);
        out.put("question", Values.text(doc.get("question")));
        out.put("answer", Values.text(doc.get("answer")));
        out.put("analysis", Values.text(doc.get("analysis")));
        out.put("similarity", Values.text(doc.get("similarity")));
        out.put("relatedWrongIds", relatedWrongIds);
        out.put("relatedWrongs", new ArrayList<>());
        return out;
    }

    private static Map<String, Object> similarForCard(Document doc) {
        Map<String, Object> out = similarSummary(doc);
        String question = Values.text(doc.get("question"));
        if (!question.isEmpty()) {
            String collapsed = question.replaceAll("\\s+", " ");
            if (collapsed.length() > 40) collapsed = collapsed.substring(0, 40);
            out.put("name", Values.textOr(doc.get("topic"), "同类型题") + "：" + collapsed);
        } else {
            out.put("name", "同类型题");
        }
        out.put("body", Values.text(doc.get("body")));
        out.put("images", doc.get("images") instanceof List<?> images ? BsonValues.jsonSafe(images) : new ArrayList<>());
        out.put("dir", Values.text(doc.get("dir")));
        Map<String, Object> meta = new LinkedHashMap<>();
        if (doc.get("meta") instanceof Document rawMeta) {
            Map<String, Object> safe = Values.map(BsonValues.jsonSafe(rawMeta));
            if (safe != null) meta.putAll(safe);
        }
        meta.put("type", "similar");
        out.put("meta", meta);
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
