package com.cuoti.web.service;

import com.cuoti.web.config.MongoService;
import com.cuoti.web.web.ApiException;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.Updates;
import org.bson.Document;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.Normalizer;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Date;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 同类型题相关接口的 Java 迁移：
 * POST /api/similar/find（AI 找同类型题）、POST /api/similar/save（规范化/去重/合并关联/写入题库）、
 * POST /api/similar/analyze（普通题目分析）。对应 Node lib/similar.js、lib/mongo-store.js 的
 * mongoSaveSimilarItems / buildSimilarDocument / mongoGetCardDoc 以及 server.js 中的同类型题路由。
 */
@Service
public class SimilarService {

    private static final int MAX_IMAGES_PER_ROLE = 8;
    private static final int MAX_IMAGE_LENGTH = 4 * 1024 * 1024;
    private static final Pattern IMAGE_DATA = Pattern.compile(
            "(?i)^data:image/(?:png|jpe?g|webp|gif);base64,[a-z0-9+/=\\s]+$");
    private static final Pattern IMAGE_URL = Pattern.compile("(?i)^https?://\\S+$");
    private static final Pattern MD_IMAGE = Pattern.compile(
            "!\\[([^\\]]*)\\]\\(\\s*(<[^>]+>|[^)\\s]+)(?:\\s+[\"'][^\"']*[\"'])?\\s*\\)");
    private static final Pattern SOLUTION_ROLE = Pattern.compile(
            "(?i)^(?:solution|answer|explanation|analysis|解答|答案|解析)$");
    private static final List<String> DIFFICULTIES = List.of("易", "中", "难");

    private final MongoService mongo;
    private final AnalysisService analysis;

    public SimilarService(MongoService mongo, AnalysisService analysis) {
        this.mongo = mongo;
        this.analysis = analysis;
    }

    // ------------------------------------------------------------------ 接口

    /** POST /api/similar/find：对一道错题调用 similar_question 场景，返回可写入题库的同类型题。 */
    public Map<String, Object> find(String ownerId, Map<String, Object> payload) {
        Map<String, Object> body = payload == null ? Map.of() : payload;
        String sourcePath = Values.trimmed(body.get("path"));
        if (sourcePath.isEmpty()) throw new ApiException(400, "缺少原错题 path");
        Document source = findCard(ownerId, sourcePath);
        if (source == null) throw new ApiException(404, "找不到这道原错题");
        if ("similar".equals(source.get("type"))) throw new ApiException(400, "请选择一道错题来寻找同类型题");
        String cardBody = Values.text(source.get("body"));
        String question = markdownSection(cardBody, List.of("原题", "题目"));
        if (question.isEmpty()) question = Values.text(source.get("question"));
        if (question.isEmpty()) question = cardBody;
        String answer = markdownSection(cardBody, List.of("答案", "正确答案"));
        if (answer.isEmpty()) answer = Values.text(source.get("answer"));
        String analysisText = markdownSection(cardBody, List.of("解题过程", "解析", "解答", "思路"));
        if (analysisText.isEmpty()) analysisText = Values.text(source.get("analysis"));
        List<Map<String, Object>> sourceImages = new ArrayList<>();
        if (source.get("images") instanceof List<?> images) {
            for (Object raw : images) {
                if (!(raw instanceof Map<?, ?> image)) continue;
                String role = "solution".equals(Values.text(image.get("role"))) ? "page" : "question";
                String url = Values.truthy(image.get("path")) ? Values.text(image.get("path")) : Values.text(image.get("url"));
                String caption = Values.truthy(image.get("name")) ? Values.text(image.get("name")) : Values.text(image.get("caption"));
                if (!urlMatches(url)) continue;
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("role", role);
                item.put("url", url);
                item.put("caption", caption);
                sourceImages.add(item);
                if (sourceImages.size() >= 8) break;
            }
        }
        Object count = clampedCount(body.get("count"));
        Document meta = meta(source);
        Map<String, Object> sourceData = new LinkedHashMap<>();
        sourceData.put("id", BsonValues.idString(source.get("_id")));
        sourceData.put("student", Values.text(source.get("student")));
        sourceData.put("grade", firstNonEmpty(source.get("grade"), meta.get("grade"), ""));
        sourceData.put("question", question);
        sourceData.put("answer", answer);
        sourceData.put("analysis", analysisText);
        sourceData.put("topic", Values.text(source.get("topic")));
        sourceData.put("point", Values.text(source.get("point")));
        sourceData.put("cause", Values.text(source.get("cause")));
        sourceData.put("difficulty", Values.text(source.get("difficulty")));
        sourceData.put("tags", source.get("tags") instanceof List<?> tags ? BsonValues.jsonSafe(tags) : new ArrayList<>());
        String rawBody = Values.text(source.get("body"));
        sourceData.put("body", rawBody.length() > 30000 ? rawBody.substring(0, 30000) : rawBody);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("source", sourceData);

        Map<String, Object> input = new LinkedHashMap<>();
        input.put("scenario", "similar_question");
        input.put("student", Values.text(source.get("student")));
        input.put("grade", firstNonEmpty(source.get("grade"), meta.get("grade"), ""));
        input.put("question", question);
        input.put("answer", answer);
        input.put("correctAnswer", answer);
        input.put("point", firstNonEmpty(source.get("point"), meta.get("point"), ""));
        input.put("cause", firstNonEmpty(source.get("cause"), meta.get("cause"), ""));
        input.put("source", Values.text(meta.get("source")));
        input.put("count", count);
        input.put("images", sourceImages);
        input.put("data", data);
        input.put("promptOverride", Values.text(body.get("promptOverride")));
        input.put("standardId", Values.text(body.get("standardId")));
        input.put("configId", Values.text(body.get("configId")));

        Map<String, Object> result = analysis.runAnalysis(ownerId, input);
        List<Map<String, Object>> items = normalizeSimilarItems(result.get("data"),
                BsonValues.idString(source.get("_id")), source);
        Map<String, Object> sourceOut = new LinkedHashMap<>();
        sourceOut.put("id", BsonValues.idString(source.get("_id")));
        sourceOut.put("relPath", !Values.text(source.get("relPath")).isEmpty()
                ? Values.text(source.get("relPath")) : BsonValues.idString(source.get("_id")));
        sourceOut.put("student", Values.text(source.get("student")));
        sourceOut.put("date", Values.text(source.get("date")));
        sourceOut.put("topic", Values.text(source.get("topic")));
        sourceOut.put("point", Values.text(source.get("point")));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        out.put("model", Values.textOr(result.get("model"), ""));
        out.put("source", sourceOut);
        return out;
    }

    /** POST /api/similar/save：规范化并写入同类型题；重复题只合并 relatedWrongIds。 */
    public Map<String, Object> save(String ownerId, Map<String, Object> payload) {
        Map<String, Object> body = payload == null ? Map.of() : payload;
        if (!(body.get("items") instanceof List<?> rawItems) || rawItems.isEmpty()) {
            throw new ApiException(400, "请先选择要写入题库的同类型题");
        }
        String sourcePath = Values.trimmed(body.get("sourcePath"));
        Document source = null;
        if (!sourcePath.isEmpty()) {
            source = findCard(ownerId, sourcePath);
            if (source == null) throw new ApiException(404, "找不到原错题");
            if ("similar".equals(source.get("type"))) throw new ApiException(400, "只能从错题寻找同类型题");
        }
        String studentName = Values.trimmed(body.get("student"));
        MongoCollection<Document> students = mongo.collection("students");
        Document studentDoc = null;
        if (!studentName.isEmpty()) {
            studentDoc = students.find(Filters.and(Filters.eq("ownerId", ownerId), Filters.eq("name", studentName))).first();
            if (studentDoc == null) throw new ApiException(400, "学生「" + studentName + "」不存在，先新增学生");
        }
        String grade = studentDoc == null ? "" : Values.text(studentDoc.get("grade"));
        if (grade.isEmpty()) grade = Values.trimmed(body.get("grade"));
        if (grade.isEmpty() && source != null) grade = Values.text(source.get("grade"));
        if (grade.isEmpty() && source != null) grade = Values.text(meta(source).get("grade"));

        Set<String> allIds = new LinkedHashSet<>();
        for (Object raw : rawItems) {
            if (!(raw instanceof Map<?, ?> item)) continue;
            if (item.get("relatedWrongIds") instanceof List<?> ids) {
                for (Object id : ids) {
                    String value = Values.text(id).trim();
                    if (!value.isEmpty()) allIds.add(value);
                }
            }
        }
        if (source != null) allIds.add(BsonValues.idString(source.get("_id")));
        MongoCollection<Document> cards = mongo.collection("cards");
        List<Document> wrongDocs = new ArrayList<>();
        if (!allIds.isEmpty()) {
            cards.find(Filters.and(Filters.eq("ownerId", ownerId), Filters.in("_id", allIds),
                    Filters.ne("type", "similar"))).forEach(wrongDocs::add);
        }
        Map<String, Document> wrongMap = new LinkedHashMap<>();
        for (Document wrong : wrongDocs) wrongMap.put(BsonValues.idString(wrong.get("_id")), wrong);

        List<Map<String, Object>> saved = new ArrayList<>();
        int created = 0;
        int merged = 0;
        for (Object raw : rawItems) {
            Map<String, Object> record = normalizeSimilarItem(raw,
                    source == null ? "" : BsonValues.idString(source.get("_id")), source);
            if (record == null) throw new ApiException(400, "有一条同类型题缺少题目文字或图片");
            List<String> related = new ArrayList<>();
            for (String id : Values.stringList(record.get("relatedWrongIds"))) {
                if (wrongMap.containsKey(id) && !related.contains(id)) related.add(id);
            }
            record.put("relatedWrongIds", related);
            String dedupeKey = similarDedupeKey(record);
            record.put("dedupeKey", dedupeKey);
            Document existing = cards.find(Filters.and(Filters.eq("ownerId", ownerId),
                    Filters.eq("type", "similar"), Filters.eq("dedupeKey", dedupeKey))).first();
            if (existing != null) {
                List<String> oldIds = Values.stringList(existing.get("relatedWrongIds"));
                LinkedHashSet<String> nextIds = new LinkedHashSet<>(oldIds);
                nextIds.addAll(related);
                if (nextIds.size() != oldIds.size()) {
                    cards.updateOne(Filters.and(Filters.eq("ownerId", ownerId), Filters.eq("_id", existing.get("_id"))),
                            Updates.combine(Updates.set("relatedWrongIds", new ArrayList<>(nextIds)),
                                    Updates.set("updatedAt", new Date())));
                }
                Document mergedDoc = new Document(existing);
                mergedDoc.put("relatedWrongIds", new ArrayList<>(nextIds));
                saved.add(similarSummary(mergedDoc, wrongMap));
                merged++;
                continue;
            }
            String id = "similar_" + Long.toString(System.currentTimeMillis(), 36) + "_" + Ids.randomHex(4);
            Document doc = buildSimilarDocument(id, record, source, grade, studentName);
            doc.put("ownerId", ownerId);
            cards.insertOne(doc);
            saved.add(similarSummary(doc, wrongMap));
            created++;
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", saved);
        out.put("created", created);
        out.put("merged", merged);
        return out;
    }

    /** POST /api/similar/analyze：普通题目分析（similar_analysis 场景，不总结错因）。 */
    public Map<String, Object> analyze(String ownerId, Map<String, Object> payload) {
        Map<String, Object> body = payload == null ? Map.of() : payload;
        String path = Values.trimmed(body.get("path"));
        Document source;
        if (!path.isEmpty()) {
            source = findCard(ownerId, path);
            if (source == null) throw new ApiException(404, "找不到这道同类型题");
            if (!"similar".equals(source.get("type"))) throw new ApiException(400, "这张卡不是同类型题");
        } else {
            String draftQuestion = Values.trimmed(body.get("question"));
            String draftImage = body.get("image") instanceof String text && text.toLowerCase(Locale.ROOT).startsWith("data:image/")
                    ? text : "";
            if (draftQuestion.isEmpty() && draftImage.isEmpty()) {
                throw new ApiException(400, "缺少同类型题题目文字或图片");
            }
            String draftGrade = Values.trimmed(body.get("grade"));
            String draftSource = Values.firstText(body.get("source"), "手动录入");
            List<Object> images = new ArrayList<>();
            if (!draftImage.isEmpty()) {
                images.add(new Document("name", "题目图片 1").append("path", draftImage).append("role", "question"));
            }
            source = new Document("_id", "draft")
                    .append("relPath", "")
                    .append("type", "similar")
                    .append("question", draftQuestion)
                    .append("answer", Values.trimmed(Values.firstText(body.get("answer"), body.get("correctAnswer"))))
                    .append("grade", draftGrade)
                    .append("topic", Values.trimmed(body.get("topic")))
                    .append("topicId", Values.trimmed(Values.firstText(body.get("topicId"), body.get("topic_id"))))
                    .append("point", Values.trimmed(body.get("point")))
                    .append("source", draftSource)
                    .append("tags", body.get("tags") instanceof List<?> tags ? tags : new ArrayList<>())
                    .append("images", images)
                    .append("meta", new Document("source", draftSource).append("grade", draftGrade));
        }
        Document meta = meta(source);
        String cardBody = Values.text(source.get("body"));
        String question = Values.text(source.get("question")).trim();
        if (question.isEmpty()) question = markdownSection(cardBody, List.of("原题", "题目"));
        String answer = Values.text(source.get("answer")).trim();
        if (answer.isEmpty()) answer = markdownSection(cardBody, List.of("答案", "正确答案"));
        List<Map<String, Object>> questionImages = new ArrayList<>();
        if (source.get("images") instanceof List<?> images) {
            for (Object raw : images) {
                if (!(raw instanceof Map<?, ?> image)) continue;
                String role = Values.text(image.get("role"));
                if (!role.isEmpty() && !"question".equals(role)) continue;
                String url = Values.truthy(image.get("path")) ? Values.text(image.get("path")) : Values.text(image.get("url"));
                String caption = Values.truthy(image.get("name")) ? Values.text(image.get("name")) : Values.text(image.get("caption"));
                if (!urlMatches(url)) continue;
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("role", "question");
                item.put("url", url);
                item.put("caption", caption);
                questionImages.add(item);
                if (questionImages.size() >= 8) break;
            }
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("question", question);
        data.put("currentAnswer", answer);
        data.put("topic", Values.text(source.get("topic")));
        data.put("point", Values.text(source.get("point")));
        data.put("similarity", Values.text(source.get("similarity")));
        data.put("tags", source.get("tags") instanceof List<?> tags ? BsonValues.jsonSafe(tags) : new ArrayList<>());
        Map<String, Object> input = new LinkedHashMap<>();
        input.put("scenario", "similar_analysis");
        input.put("student", "");
        input.put("grade", firstNonEmpty(source.get("grade"), meta.get("grade"), ""));
        input.put("question", question);
        input.put("answer", answer);
        input.put("correctAnswer", answer);
        input.put("point", firstNonEmpty(source.get("point"), meta.get("point"), ""));
        input.put("source", firstNonEmpty(meta.get("source"), source.get("source"), ""));
        input.put("images", questionImages);
        input.put("data", data);
        input.put("promptOverride", Values.text(body.get("promptOverride")));
        input.put("standardId", Values.text(body.get("standardId")));
        input.put("configId", Values.text(body.get("configId")));
        Map<String, Object> result = analysis.runAnalysis(ownerId, input);
        Map<String, Object> normalized = normalizeSimilarAnalysis(result.get("data"), source);
        if (normalized == null) throw new ApiException(422, "模型没有返回可用的题目分析");
        String sourceId = BsonValues.idString(source.get("_id"));
        String relPath = Values.text(source.get("relPath"));
        Map<String, Object> sourceOut = new LinkedHashMap<>();
        sourceOut.put("id", path.isEmpty() ? "" : sourceId);
        sourceOut.put("relPath", path.isEmpty() ? "" : (relPath.isEmpty() ? sourceId : relPath));
        sourceOut.put("student", Values.text(source.get("student")));
        sourceOut.put("date", Values.text(source.get("date")));
        sourceOut.put("topic", Values.text(source.get("topic")));
        sourceOut.put("point", Values.text(source.get("point")));
        sourceOut.put("grade", firstNonEmpty(source.get("grade"), meta.get("grade"), ""));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("analysis", normalized);
        out.put("model", Values.textOr(result.get("model"), ""));
        out.put("source", sourceOut);
        return out;
    }

    // ------------------------------------------------------------------ 规范化（lib/similar.js）

    /** Node text()：数组递归拼接（换行）、对象取 title/detail 或所有值、其余 trim 为字符串。 */
    static String jsText(Object value) {
        if (value instanceof List<?> list) {
            List<String> parts = new ArrayList<>();
            for (Object item : list) {
                String text = jsText(item);
                if (!text.isEmpty()) parts.add(text);
            }
            return String.join("\n", parts);
        }
        if (value instanceof Map<?, ?> map) {
            if (Values.truthy(map.get("title"))) {
                Object detail = Values.truthy(map.get("detail")) ? map.get("detail") : map.get("content");
                List<Object> parts = new ArrayList<>();
                parts.add(map.get("title"));
                if (Values.truthy(detail)) parts.add(detail);
                return jsText(parts);
            }
            return jsText(new ArrayList<>(map.values()));
        }
        return value == null ? "" : String.valueOf(value).trim();
    }

    private static List<Object> jsList(Object value) {
        if (value instanceof List<?> list) return new ArrayList<>(list);
        if (value instanceof String text && !text.trim().isEmpty()) {
            return new ArrayList<>(Arrays.asList(text.split("[,，\\s]+")));
        }
        return new ArrayList<>();
    }

    private static Object nullishFirst(Map<?, ?> map, String... keys) {
        for (String key : keys) {
            if (map.containsKey(key) && map.get(key) != null) return map.get(key);
        }
        return null;
    }

    private static boolean urlMatches(String url) {
        return IMAGE_DATA.matcher(url).matches() || IMAGE_URL.matcher(url).matches();
    }

    private static String imageUrl(Object value) {
        String raw = jsText(value).replaceAll("^<", "").replaceAll(">$", "");
        if (raw.isEmpty() || raw.length() > MAX_IMAGE_LENGTH) return "";
        return urlMatches(raw) ? raw : "";
    }

    private static Map<String, Object> imageObject(Object value, String role, int index) {
        String url = "";
        String name = "";
        if (value instanceof String) {
            url = imageUrl(value);
        } else if (value instanceof Map<?, ?> map) {
            url = imageUrl(nullishFirst(map, "url", "path", "dataUrl", "src", "image"));
            name = jsText(Values.firstText(map.get("caption"), map.get("alt"), map.get("name")));
        }
        if (url.isEmpty()) return null;
        Map<String, Object> image = new LinkedHashMap<>();
        image.put("name", !name.isEmpty() ? name
                : ("solution".equals(role) ? "解答图片" : "题目图片") + " " + (index + 1));
        image.put("path", url);
        image.put("role", role);
        return image;
    }

    private static void collectImages(List<Map<String, Object>> target, Object value, String role) {
        for (Object item : jsList(value)) {
            if (target.size() >= MAX_IMAGES_PER_ROLE) break;
            Map<String, Object> image = imageObject(item, role, target.size());
            if (image != null) target.add(image);
        }
    }

    private record Extracted(String text, List<Map<String, Object>> images) {
    }

    private static Extracted extractMarkdownImages(String value, String role) {
        List<Map<String, Object>> images = new ArrayList<>();
        String source = value == null ? "" : value;
        Matcher matcher = MD_IMAGE.matcher(source);
        StringBuffer out = new StringBuffer();
        while (matcher.find()) {
            String alt = matcher.group(1) == null ? "" : matcher.group(1);
            Map<String, Object> image = imageObject(matcher.group(2), role, images.size());
            String replacement;
            if (image != null) {
                if (!alt.trim().isEmpty()) image.put("name", alt.trim());
                images.add(image);
                replacement = !alt.trim().isEmpty() ? "（图片：" + alt.trim() + "）" : "（见图片）";
            } else {
                replacement = matcher.group(0);
            }
            matcher.appendReplacement(out, Matcher.quoteReplacement(replacement));
        }
        matcher.appendTail(out);
        return new Extracted(out.toString(), images);
    }

    private static List<Map<String, Object>> uniqueImages(List<Map<String, Object>> images) {
        Set<String> seen = new LinkedHashSet<>();
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> image : images) {
            String path = Values.text(image.get("path"));
            if (path.isEmpty() || !seen.add(path)) continue;
            out.add(image);
        }
        return out;
    }

    private static String normalizeKey(Object value) {
        String text = jsText(value);
        return Normalizer.normalize(text, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT)
                .replaceAll("[\\s\\u3000\\p{P}\\p{S}]+", "");
    }

    private static String buildSimilarBody(Map<String, Object> record) {
        List<String> parts = new ArrayList<>();
        String question = Values.text(record.get("question"));
        parts.add("## 原题\n\n" + (question.isEmpty() ? "（见题图）" : question));
        for (String key : List.of("analysis", "answer")) {
            String value = Values.text(record.get(key));
            if (!value.isEmpty()) parts.add(("analysis".equals(key) ? "## 解题过程\n\n" : "## 答案\n\n") + value);
        }
        String similarity = Values.text(record.get("similarity"));
        if (!similarity.isEmpty()) parts.add("## 相似点\n\n- " + similarity);
        String source = Values.text(record.get("source"));
        if (!source.isEmpty()) parts.add("## 来源\n\n" + source);
        String notes = Values.text(record.get("notes"));
        if (!notes.isEmpty()) parts.add("## 补充备注\n\n" + notes);
        return String.join("\n\n", parts);
    }

    static String similarDedupeKey(Map<String, Object> record) {
        String questionKey = normalizeKey(record.get("question"));
        String firstQuestionImage = "";
        if (record.get("images") instanceof List<?> images) {
            for (Object raw : images) {
                if (raw instanceof Map<?, ?> image && "question".equals(Values.text(image.get("role")))) {
                    firstQuestionImage = Values.text(image.get("path"));
                    break;
                }
            }
        }
        String seed = !questionKey.isEmpty() ? questionKey : firstQuestionImage;
        try {
            MessageDigest sha1 = MessageDigest.getInstance("SHA-1");
            return HexFormat.of().formatHex(sha1.digest(seed.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }

    private static double jsNumber(Object value) {
        if (value instanceof Number number) return number.doubleValue();
        if (value instanceof Boolean bool) return bool ? 1 : 0;
        if (value instanceof String text) {
            String trimmed = text.trim();
            if (trimmed.isEmpty()) return 0;
            try {
                return Double.parseDouble(trimmed);
            } catch (NumberFormatException ignored) {
                return 0;
            }
        }
        return 0;
    }

    /** Node lib/similar.js 的 normalizeSimilarItem：把一条 AI/客户端同类型题整理成可入库的记录。 */
    @SuppressWarnings("unchecked")
    Map<String, Object> normalizeSimilarItem(Object rawValue, String sourceId, Document sourceDoc) {
        if (!(rawValue instanceof Map<?, ?> raw)) return null;
        Document source = sourceDoc == null ? new Document() : sourceDoc;
        Document sourceMeta = meta(source);
        String question = jsText(nullishFirst(raw, "question", "stem", "problem"));
        String analysis = jsText(nullishFirst(raw, "analysis", "explanation", "solutionText", "solution"));
        String answer = jsText(nullishFirst(raw, "answer", "correctAnswer"));

        List<Map<String, Object>> questionImages = new ArrayList<>();
        List<Map<String, Object>> solutionImages = new ArrayList<>();
        Extracted extractedQuestion = extractMarkdownImages(question, "question");
        question = extractedQuestion.text();
        questionImages.addAll(extractedQuestion.images());
        Extracted extractedAnalysis = extractMarkdownImages(analysis, "solution");
        analysis = extractedAnalysis.text();
        solutionImages.addAll(extractedAnalysis.images());
        Extracted extractedAnswer = extractMarkdownImages(answer, "solution");
        answer = extractedAnswer.text();
        solutionImages.addAll(extractedAnswer.images());
        collectImages(questionImages, raw.containsKey("questionImages") ? raw.get("questionImages") : raw.get("questionImage"), "question");
        collectImages(solutionImages, raw.containsKey("solutionImages") ? raw.get("solutionImages") : raw.get("solutionImage"), "solution");
        collectImages(solutionImages, raw.containsKey("answerImages") ? raw.get("answerImages") : raw.get("explanationImages"), "solution");
        for (Object rawImage : jsList(raw.get("images"))) {
            String roleHint = "";
            if (rawImage instanceof Map<?, ?> image) {
                roleHint = jsText(Values.firstText(image.get("role"), image.get("kind"), image.get("type"), ""));
            }
            boolean solutionRole = SOLUTION_ROLE.matcher(roleHint).matches();
            String role = solutionRole ? "solution" : "question";
            List<Map<String, Object>> target = solutionRole ? solutionImages : questionImages;
            Map<String, Object> image = imageObject(rawImage, role, target.size());
            if (image != null) target.add(image);
        }
        if (question.isEmpty() && questionImages.isEmpty()) return null;

        if (raw.get("steps") instanceof List<?> steps && !steps.isEmpty()) {
            StringBuilder stepText = new StringBuilder();
            int index = 0;
            for (Object rawStep : steps) {
                int number = index + 1;
                index++;
                String line;
                if (rawStep instanceof String text) {
                    line = number + ". " + text;
                } else if (rawStep instanceof Map<?, ?> step) {
                    String detail = jsText(Values.firstText(step.get("detail"), step.get("content")));
                    String title = jsText(step.get("title"));
                    line = detail.isEmpty() ? "" : number + ". **" + (title.isEmpty() ? "第 " + number + " 步" : title) + "**：" + detail;
                } else line = "";
                if (line.isEmpty()) continue;
                if (stepText.length() > 0) stepText.append('\n');
                stepText.append(line);
            }
            if (stepText.length() > 0) {
                analysis = analysis.isEmpty() ? stepText.toString() : analysis + "\n\n" + stepText;
            }
        }

        String sourceText = jsText(raw.get("source"));
        if (sourceText.isEmpty()) sourceText = "AI 生成同类型题";
        String rawDifficulty = jsText(raw.get("difficulty"));
        String difficulty = DIFFICULTIES.contains(rawDifficulty) ? rawDifficulty
                : (!Values.text(source.get("difficulty")).isEmpty() ? Values.text(source.get("difficulty")) : "中");
        String topic = firstNonEmpty(raw.get("topic"), source.get("topic"), sourceMeta.get("topic"), "未分类");
        String topicId = firstNonEmpty(nullishFirst(raw, "topicId", "topic_id"), source.get("topicId"),
                sourceMeta.get("topic_id"), "");
        String point = firstNonEmpty(raw.get("point"), source.get("point"), sourceMeta.get("point"), "");
        String cause = firstNonEmpty(raw.get("cause"), source.get("cause"), sourceMeta.get("cause"), "待分析");
        List<String> tags = TagUtils.normalizeTags(raw.get("tags"));
        String notes = jsText(raw.get("notes"));

        List<Map<String, Object>> images = uniqueImages(concat(questionImages, solutionImages));
        List<Map<String, Object>> namedImages = new ArrayList<>();
        for (int index = 0; index < images.size(); index++) {
            Map<String, Object> image = new LinkedHashMap<>(images.get(index));
            if (Values.text(image.get("name")).isEmpty()) image.put("name", "图片 " + (index + 1));
            namedImages.add(image);
        }
        LinkedHashSet<String> related = new LinkedHashSet<>();
        for (Object id : jsList(nullishFirst(raw, "relatedWrongIds"))) {
            String value = jsText(id);
            if (!value.isEmpty()) related.add(value);
        }
        if (sourceId != null && !sourceId.isEmpty()) related.add(sourceId);

        Map<String, Object> record = new LinkedHashMap<>();
        record.put("type", "similar");
        record.put("kind", "similar");
        record.put("question", question);
        record.put("answer", answer);
        record.put("analysis", analysis);
        record.put("similarity", jsText(nullishFirst(raw, "similarity", "why", "commonality")));
        record.put("difficulty", difficulty);
        record.put("topic", topic);
        record.put("topicId", topicId);
        record.put("point", point);
        record.put("cause", cause);
        record.put("source", sourceText);
        record.put("tags", tags);
        record.put("notes", notes);
        record.put("images", namedImages);
        record.put("relatedWrongIds", new ArrayList<>(related));
        record.put("status", "待分析".equals(jsText(raw.get("status"))) ? "待分析" : "已分析");
        record.put("reviewCount", (long) Math.max(0, jsNumber(raw.get("reviewCount"))));
        record.put("body", buildSimilarBody(record));
        record.put("dedupeKey", similarDedupeKey(record));
        return record;
    }

    private static List<Map<String, Object>> concat(List<Map<String, Object>> left, List<Map<String, Object>> right) {
        List<Map<String, Object>> out = new ArrayList<>(left);
        out.addAll(right);
        return out;
    }

    /** Node normalizeSimilarItems：兼容 {items}、{candidates} 或直接数组。 */
    List<Map<String, Object>> normalizeSimilarItems(Object data, String sourceId, Document sourceDoc) {
        List<Object> rawItems = new ArrayList<>();
        if (data instanceof Map<?, ?> map) {
            if (map.get("items") instanceof List<?> items) rawItems.addAll(items);
            else if (map.get("candidates") instanceof List<?> candidates) rawItems.addAll(candidates);
        } else if (data instanceof List<?> list) {
            rawItems.addAll(list);
        }
        List<Map<String, Object>> items = new ArrayList<>();
        for (Object raw : rawItems) {
            Map<String, Object> item = normalizeSimilarItem(raw, sourceId, sourceDoc);
            if (item != null) items.add(item);
        }
        return items;
    }

    /** Node normalizeSimilarAnalysis：只保留题目/答案/思路步骤/不确定点，不保留错因等诊断字段。 */
    Map<String, Object> normalizeSimilarAnalysis(Object dataValue, Document source) {
        Map<String, Object> raw = dataValue instanceof Map<?, ?> map ? Values.map(map) : new LinkedHashMap<>();
        if (raw.get("analysis") instanceof Map<?, ?> nested) raw = Values.map(nested);
        Document meta = meta(source);
        String rawQuestion = jsText(Values.firstText(raw.get("question"), raw.get("stem"), raw.get("problem"), ""));
        String question = !rawQuestion.isEmpty() ? rawQuestion
                : !Values.text(source.get("question")).trim().isEmpty() ? Values.text(source.get("question")).trim()
                : markdownSection(Values.text(source.get("body")), List.of("原题", "题目"));
        String answer = jsText(Values.firstText(raw.get("answer"), raw.get("correctAnswer"), raw.get("final_answer"), ""));
        String analysis = jsText(Values.firstText(raw.get("analysis"), raw.get("explanation"),
                raw.get("solution"), raw.get("solution_text"), ""));
        if (raw.get("steps") instanceof List<?> steps) {
            StringBuilder stepText = new StringBuilder();
            int index = 0;
            for (Object rawStep : steps) {
                int number = index + 1;
                index++;
                String line;
                if (rawStep instanceof String text) {
                    line = number + ". " + text;
                } else if (rawStep instanceof Map<?, ?> step) {
                    String detail = jsText(Values.firstText(step.get("detail"), step.get("content")));
                    String title = jsText(step.get("title"));
                    line = detail.isEmpty() ? "" : number + ". **" + (title.isEmpty() ? "第 " + number + " 步" : title) + "**：" + detail;
                } else line = "";
                if (line.isEmpty()) continue;
                if (stepText.length() > 0) stepText.append('\n');
                stepText.append(line);
            }
            if (stepText.length() > 0) {
                analysis = analysis.isEmpty() ? stepText.toString() : analysis + "\n\n" + stepText;
            }
        }
        if (answer.isEmpty() && analysis.isEmpty()) return null;
        List<String> unclear = new ArrayList<>();
        Object rawUnclear = raw.get("unclear");
        if (rawUnclear instanceof List<?> list) {
            for (Object item : list) {
                String text = jsText(item);
                if (!text.isEmpty()) unclear.add(text);
            }
        } else {
            String text = jsText(rawUnclear);
            if (!text.isEmpty()) unclear.add(text);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("question", question);
        out.put("answer", answer);
        out.put("analysis", analysis);
        out.put("unclear", unclear);
        return out;
    }

    /** Node lib/similar.js 的 markdownSection：取出指定 ## 标题下的正文。 */
    static String markdownSection(String body, List<String> names) {
        Set<String> wanted = new LinkedHashSet<>(names);
        String current = "";
        List<String> picked = new ArrayList<>();
        String text = (body == null ? "" : body).replace("\r\n", "\n");
        for (String raw : text.split("\n", -1)) {
            Matcher heading = Pattern.compile("^##\\s+(.+?)\\s*$").matcher(raw);
            if (heading.matches()) {
                current = heading.group(1).trim();
                continue;
            }
            if (wanted.contains(current)) picked.add(raw);
        }
        return String.join("\n", picked).trim();
    }

    // ------------------------------------------------------------------ 文档与摘要

    private Document buildSimilarDocument(String id, Map<String, Object> record, Document source,
                                          String grade, String studentName) {
        return buildLegacySimilarDocument(id, record, grade, studentName, LocalDate.now().toString(), null);
    }

    /**
     * Node buildSimilarDocument 的完整版本：用于同类型题保存，以及 /api/mongo/sync 的文件内嵌同类型题迁移
     * （迁移时传入原题日期与 legacyKey；date 为空时回退到今天）。
     */
    Document buildLegacySimilarDocument(String id, Map<String, Object> record, String grade, String studentName,
                                        String date, String legacyKey) {
        String finalDate = date == null || date.isEmpty() ? LocalDate.now().toString() : date;
        String finalGrade = grade == null ? "" : grade;
        String finalStudent = studentName == null ? "" : studentName;
        List<String> tags = TagUtils.normalizeTags(record.get("tags"));
        Document meta = new Document("type", "similar")
                .append("student", finalStudent)
                .append("grade", finalGrade)
                .append("date", finalDate)
                .append("topic_id", Values.text(record.get("topicId")))
                .append("topic", Values.textOr(record.get("topic"), "未分类"))
                .append("point", Values.text(record.get("point")))
                .append("cause", Values.textOr(record.get("cause"), "待分析"))
                .append("source", Values.textOr(record.get("source"), "同类型题"))
                .append("difficulty", Values.textOr(record.get("difficulty"), "中"))
                .append("status", Values.textOr(record.get("status"), "已分析"))
                .append("tags", tags)
                .append("review_count", String.valueOf(Math.max(0, (long) jsNumber(record.get("reviewCount")))))
                .append("created_at", BsonValues.nowIso());
        Document doc = new Document("_id", id).append("relPath", id);
        doc.putAll(BsonValues.toDocument(record));
        doc.put("type", "similar");
        doc.put("student", finalStudent);
        doc.put("grade", finalGrade);
        doc.put("date", finalDate);
        doc.put("dir", "");
        doc.put("reviewCount", Math.max(0, (long) jsNumber(record.get("reviewCount"))));
        doc.put("meta", meta);
        doc.put("createdAt", new Date());
        if (legacyKey != null) doc.put("legacyKey", legacyKey);
        return doc;
    }

    private static Map<String, Object> similarSummary(Document doc, Map<String, Document> wrongMap) {
        Document meta = meta(doc);
        List<String> relatedWrongIds = Values.stringList(doc.get("relatedWrongIds"));
        List<Map<String, Object>> relatedWrongs = new ArrayList<>();
        for (String id : relatedWrongIds) {
            Document wrong = wrongMap.get(id);
            if (wrong != null) relatedWrongs.add(wrongSummary(wrong));
        }
        List<String> tags = doc.get("tags") instanceof List<?> list ? Values.stringList(list)
                : meta.get("tags") instanceof List<?> list ? Values.stringList(list) : List.of();
        String student = Values.text(doc.get("student"));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", BsonValues.idString(doc.get("_id")));
        out.put("relPath", !Values.text(doc.get("relPath")).isEmpty() ? Values.text(doc.get("relPath"))
                : BsonValues.idString(doc.get("_id")));
        out.put("type", "similar");
        out.put("kind", "similar");
        out.put("student", student);
        out.put("studentName", student);
        out.put("grade", firstNonEmpty(doc.get("grade"), meta.get("grade"), ""));
        out.put("date", Values.text(doc.get("date")));
        out.put("topicId", firstNonEmpty(doc.get("topicId"), meta.get("topic_id"), ""));
        out.put("topic", Values.textOr(doc.get("topic"), "未分类"));
        out.put("point", Values.text(doc.get("point")));
        out.put("cause", Values.textOr(doc.get("cause"), "待分析"));
        out.put("difficulty", Values.textOr(doc.get("difficulty"), "未标定"));
        out.put("status", Values.textOr(doc.get("status"), "待分析"));
        out.put("reviewCount", Math.max(0, (long) jsNumber(doc.get("reviewCount"))));
        out.put("tags", tags);
        out.put("source", firstNonEmpty(doc.get("source"), meta.get("source"), ""));
        out.put("question", Values.text(doc.get("question")));
        out.put("answer", Values.text(doc.get("answer")));
        out.put("analysis", Values.text(doc.get("analysis")));
        out.put("similarity", Values.text(doc.get("similarity")));
        out.put("relatedWrongIds", relatedWrongIds);
        out.put("relatedWrongs", relatedWrongs);
        return out;
    }

    private static Map<String, Object> wrongSummary(Document doc) {
        Document meta = meta(doc);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", BsonValues.idString(doc.get("_id")));
        out.put("relPath", !Values.text(doc.get("relPath")).isEmpty() ? Values.text(doc.get("relPath"))
                : BsonValues.idString(doc.get("_id")));
        out.put("type", "wrong");
        out.put("student", Values.text(doc.get("student")));
        out.put("grade", firstNonEmpty(doc.get("grade"), meta.get("grade"), ""));
        out.put("date", Values.text(doc.get("date")));
        out.put("topic", Values.textOr(doc.get("topic"), "未分类"));
        out.put("point", Values.text(doc.get("point")));
        out.put("cause", Values.textOr(doc.get("cause"), "待确认"));
        out.put("difficulty", Values.textOr(doc.get("difficulty"), "未标定"));
        out.put("status", Values.textOr(doc.get("status"), "待分析"));
        return out;
    }

    // ------------------------------------------------------------------ 小工具

    private Document findCard(String ownerId, String key) {
        if (key == null || key.isEmpty()) return null;
        return mongo.collection("cards").find(Filters.and(Filters.eq("ownerId", ownerId),
                Filters.or(Filters.eq("_id", key), Filters.eq("relPath", key)))).first();
    }

    private static Document meta(Document doc) {
        if (doc == null) return new Document();
        return doc.get("meta") instanceof Document document ? document : new Document();
    }

    private static String firstNonEmpty(Object... values) {
        for (Object value : values) {
            if (Values.truthy(value)) return String.valueOf(value);
        }
        return "";
    }

    private static Object clampedCount(Object raw) {
        double number = jsNumber(raw);
        if (number == 0) number = 3;
        double clamped = Math.min(5, Math.max(1, number));
        return clamped == Math.rint(clamped) ? (Object) (int) clamped : (Object) clamped;
    }
}
