package com.cuoti.web.service;

import com.cuoti.web.config.CuotiSettings;
import com.cuoti.web.config.MongoService;
import com.cuoti.web.web.ApiException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.model.Filters;
import org.bson.Document;
import org.springframework.stereotype.Service;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * GET /api/dashboard 的 Java 实现，字段与 Node lib/mongo-store.js buildMongoDashboard() 对齐。
 * 只读用户工作区（ownerId 隔离），不修改任何数据。
 */
@Service
public class DashboardService {

    private static final Pattern NON_QUESTION_MARKDOWN = Pattern.compile("^(?:周报|重组卷)_[^/]+\\.md$", Pattern.CASE_INSENSITIVE);
    private static final ObjectMapper MAPPER = new ObjectMapper();

    private final MongoService mongo;
    private final CuotiSettings settings;

    public DashboardService(MongoService mongo, CuotiSettings settings) {
        this.mongo = mongo;
        this.settings = settings;
    }

    public Map<String, Object> build(String ownerId) {
        if (!mongo.ready()) throw new ApiException(503, "MongoDB 暂不可用，无法读取账号工作区");
        MongoCollection<Document> studentsCollection = mongo.collection("students");
        MongoCollection<Document> cardsCollection = mongo.collection("cards");
        List<Document> students = studentsCollection.find(Filters.eq("ownerId", ownerId)).into(new ArrayList<>());
        List<Document> cardDocs = cardsCollection.find(Filters.eq("ownerId", ownerId)).into(new ArrayList<>());

        List<Document> wrongDocs = cardDocs.stream().filter(card -> !isSimilarCard(card) && !isNonQuestionCard(card)).toList();
        List<Document> similarDocs = cardDocs.stream().filter(this::isSimilarCard).toList();
        Map<String, Document> wrongMap = new LinkedHashMap<>();
        for (Document card : wrongDocs) wrongMap.put(id(card), card);

        Comparator<Document> byDateDesc = Comparator.comparing(
                (Document card) -> text(card.get("date"), ""), Comparator.reverseOrder());
        List<Map<String, Object>> similarQuestions = similarDocs.stream()
                .sorted(byDateDesc)
                .map(card -> similarSummary(card, wrongMap))
                .toList();

        List<Map<String, Object>> allCards = new ArrayList<>();
        List<Map<String, Object>> byStudent = new ArrayList<>();
        for (Document student : students) {
            String studentName = text(student.get("name"), "");
            String studentGrade = text(student.get("grade"), "");
            String group = text(student.get("group"), "");
            List<Document> studentWrongDocs = wrongDocs.stream()
                    .filter(card -> studentName.equals(text(card.get("student"), ""))).toList();
            Set<String> wrongIds = new LinkedHashSet<>();
            for (Document card : studentWrongDocs) wrongIds.add(id(card));

            List<Map<String, Object>> cards = new ArrayList<>();
            for (Document card : studentWrongDocs) cards.add(cardSummary(card, studentGrade, group));
            allCards.addAll(cards);

            Map<String, Integer> topics = new LinkedHashMap<>();
            int unanalyzed = 0;
            long reviewTotal = 0;
            for (Map<String, Object> card : cards) {
                String topic = String.valueOf(card.get("topic"));
                topics.merge(topic, 1, Integer::sum);
                reviewTotal += ((Number) card.get("reviewCount")).longValue();
                if ("待分析".equals(card.get("status"))) unanalyzed += 1;
            }
            List<Map<String, Object>> similar = similarQuestions.stream()
                    .filter(item -> {
                        Object related = item.get("relatedWrongIds");
                        if (!(related instanceof List<?> list)) return false;
                        return list.stream().anyMatch(value -> wrongIds.contains(String.valueOf(value)));
                    })
                    .toList();
            List<Map<String, Object>> sortedCards = new ArrayList<>(cards);
            sortedCards.sort((left, right) -> Long.compare(((Number) right.get("ts")).longValue(), ((Number) left.get("ts")).longValue()));
            List<Map<String, Object>> limitedCards = sortedCards.size() > 60 ? new ArrayList<>(sortedCards.subList(0, 60)) : sortedCards;
            String lastDate = cards.stream().map(card -> String.valueOf(card.get("date")))
                    .max(String::compareTo).orElse("");

            Map<String, Object> item = new LinkedHashMap<>();
            item.put("name", studentName);
            item.put("grade", studentGrade);
            item.put("group", group);
            item.put("count", cards.size());
            item.put("unanalyzed", unanalyzed);
            item.put("reviewTotal", reviewTotal);
            item.put("topics", sortedEntries(topics, 4));
            item.put("lastDate", lastDate);
            item.put("cards", limitedCards);
            item.put("similar", similar);
            item.put("similarCount", similar.size());
            byStudent.add(item);
        }

        Map<String, Integer> topicCounts = new LinkedHashMap<>();
        Map<String, Integer> causeCounts = new LinkedHashMap<>();
        for (Map<String, Object> card : allCards) {
            topicCounts.merge(String.valueOf(card.get("topic")), 1, Integer::sum);
            causeCounts.merge(String.valueOf(card.get("cause")), 1, Integer::sum);
        }

        ZoneId zone = ZoneId.systemDefault();
        LocalDate today = LocalDate.now(zone);
        LocalDate monday = today.minusDays(today.getDayOfWeek().getValue() - (long) DayOfWeek.MONDAY.getValue());
        long weekStart = monday.atStartOfDay(zone).toInstant().toEpochMilli();
        List<Map<String, Object>> trend = new ArrayList<>();
        for (int i = 7; i >= 0; i--) {
            LocalDate startDate = monday.minusWeeks(i);
            Instant startInstant = startDate.atStartOfDay(zone).toInstant();
            Instant endInstant = startDate.plusWeeks(1).atStartOfDay(zone).toInstant();
            long startMs = startInstant.toEpochMilli();
            long endMs = endInstant.toEpochMilli();
            int count = 0;
            for (Map<String, Object> card : allCards) {
                long ts = ((Number) card.get("ts")).longValue();
                if (ts >= startMs && ts < endMs) count += 1;
            }
            Map<String, Object> point = new LinkedHashMap<>();
            point.put("label", (startDate.getMonthValue()) + "." + startDate.getDayOfMonth());
            point.put("start", startInstant.atZone(ZoneOffset.UTC).toLocalDate().toString());
            point.put("count", count);
            trend.add(point);
        }

        List<Map<String, Object>> recent = new ArrayList<>(allCards);
        recent.sort((left, right) -> Long.compare(((Number) right.get("ts")).longValue(), ((Number) left.get("ts")).longValue()));
        if (recent.size() > 12) recent = new ArrayList<>(recent.subList(0, 12));

        long thisWeek = allCards.stream().filter(card -> ((Number) card.get("ts")).longValue() >= weekStart).count();
        long totalReview = allCards.stream().mapToLong(card -> ((Number) card.get("reviewCount")).longValue()).sum();
        long unanalyzedTotal = allCards.stream().filter(card -> "待分析".equals(card.get("status"))).count();

        Map<String, Object> totals = new LinkedHashMap<>();
        totals.put("students", students.size());
        totals.put("cards", allCards.size());
        totals.put("thisWeek", thisWeek);
        totals.put("unanalyzed", unanalyzedTotal);
        totals.put("reviewTotal", totalReview);
        totals.put("similar", similarQuestions.size());

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("configured", true);
        result.put("root", configRoot());
        result.put("groupBy", "none");
        result.put("generatedAt", UserService.iso(Instant.now()));
        result.put("totals", totals);
        result.put("topics", sortedEntries(topicCounts, 8));
        result.put("causes", sortedEntries(causeCounts, 8));
        result.put("trend", trend);
        result.put("students", byStudent);
        result.put("similarQuestions", similarQuestions);
        result.put("recent", recent);
        return result;
    }

    private Map<String, Object> cardSummary(Document card, String studentGrade, String group) {
        Document meta = meta(card);
        String date = text(card.get("date"), "");
        String status = text(card.get("status"), "待分析");
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("student", text(card.get("student"), ""));
        String grade = !text(card.get("grade"), "").isBlank() ? text(card.get("grade"), "")
                : !text(meta.get("grade"), "").isBlank() ? text(meta.get("grade"), "") : studentGrade;
        out.put("grade", grade);
        out.put("studentGrade", grade);
        out.put("currentGrade", studentGrade);
        out.put("group", group);
        out.put("date", date);
        out.put("ts", dateMs(date));
        out.put("topicId", text(card.get("topicId"), ""));
        out.put("topic", text(card.get("topic"), "未分类"));
        out.put("point", text(card.get("point"), ""));
        out.put("cause", text(card.get("cause"), "未填写"));
        out.put("difficulty", text(card.get("difficulty"), "未标定"));
        out.put("status", status);
        out.put("reviewCount", Math.max(0, number(card.get("reviewCount"))));
        out.put("source", text(meta.get("source"), ""));
        out.put("tags", tags(card, meta));
        out.put("relPath", !text(card.get("relPath"), "").isBlank() ? text(card.get("relPath"), "") : id(card));
        return out;
    }

    private Map<String, Object> wrongSummary(Document card) {
        if (card == null) return null;
        Document meta = meta(card);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", id(card));
        out.put("relPath", !text(card.get("relPath"), "").isBlank() ? text(card.get("relPath"), "") : id(card));
        out.put("type", "wrong");
        out.put("student", text(card.get("student"), ""));
        out.put("grade", !text(card.get("grade"), "").isBlank() ? text(card.get("grade"), "") : text(meta.get("grade"), ""));
        out.put("date", text(card.get("date"), ""));
        out.put("topic", text(card.get("topic"), "未分类"));
        out.put("point", text(card.get("point"), ""));
        out.put("cause", text(card.get("cause"), "待确认"));
        out.put("difficulty", text(card.get("difficulty"), "未标定"));
        out.put("status", text(card.get("status"), "待分析"));
        return out;
    }

    private Map<String, Object> similarSummary(Document card, Map<String, Document> wrongMap) {
        Document meta = meta(card);
        List<String> relatedWrongIds = new ArrayList<>();
        if (card.get("relatedWrongIds") instanceof List<?> list) {
            for (Object value : list) relatedWrongIds.add(String.valueOf(value));
        }
        List<Map<String, Object>> relatedWrongs = new ArrayList<>();
        for (String wrongId : relatedWrongIds) {
            Map<String, Object> wrong = wrongSummary(wrongMap.get(wrongId));
            if (wrong != null) relatedWrongs.add(wrong);
        }
        String date = text(card.get("date"), "");
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", id(card));
        out.put("relPath", !text(card.get("relPath"), "").isBlank() ? text(card.get("relPath"), "") : id(card));
        out.put("type", "similar");
        out.put("kind", "similar");
        out.put("student", text(card.get("student"), ""));
        out.put("studentName", text(card.get("student"), ""));
        out.put("grade", !text(card.get("grade"), "").isBlank() ? text(card.get("grade"), "") : text(meta.get("grade"), ""));
        out.put("date", date);
        out.put("topicId", !text(card.get("topicId"), "").isBlank() ? text(card.get("topicId"), "") : text(meta.get("topic_id"), ""));
        out.put("topic", text(card.get("topic"), "未分类"));
        out.put("point", text(card.get("point"), ""));
        out.put("cause", text(card.get("cause"), "待分析"));
        out.put("difficulty", text(card.get("difficulty"), "未标定"));
        out.put("status", text(card.get("status"), "待分析"));
        out.put("reviewCount", Math.max(0, number(card.get("reviewCount"))));
        out.put("tags", tags(card, meta));
        out.put("source", !text(card.get("source"), "").isBlank() ? text(card.get("source"), "") : text(meta.get("source"), ""));
        out.put("question", text(card.get("question"), ""));
        out.put("answer", text(card.get("answer"), ""));
        out.put("analysis", text(card.get("analysis"), ""));
        out.put("similarity", text(card.get("similarity"), ""));
        out.put("relatedWrongIds", relatedWrongIds);
        out.put("relatedWrongs", relatedWrongs);
        return out;
    }

    private static List<Map<String, Object>> sortedEntries(Map<String, Integer> counts, int limit) {
        List<Map<String, Object>> out = new ArrayList<>();
        counts.entrySet().stream()
                .sorted((left, right) -> Integer.compare(right.getValue(), left.getValue()))
                .limit(limit)
                .forEach(entry -> {
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("name", entry.getKey());
                    item.put("count", entry.getValue());
                    out.add(item);
                });
        return out;
    }

    private boolean isSimilarCard(Document card) {
        return "similar".equals(card.get("type"));
    }

    private boolean isNonQuestionCard(Document card) {
        String value = !text(card.get("relPath"), "").isBlank() ? text(card.get("relPath"), "") : id(card);
        String name = value.replace('\\', '/');
        int index = name.lastIndexOf('/');
        if (index >= 0) name = name.substring(index + 1);
        return NON_QUESTION_MARKDOWN.matcher(name).matches();
    }

    private static Document meta(Document card) {
        Object value = card.get("meta");
        return value instanceof Document document ? document : new Document();
    }

    private static List<String> tags(Document card, Document meta) {
        Object raw = card.get("tags");
        if (!(raw instanceof List<?>)) raw = meta.get("tags");
        List<String> out = new ArrayList<>();
        if (raw instanceof List<?> list) for (Object value : list) out.add(String.valueOf(value));
        return out;
    }

    private static String id(Document card) {
        Object id = card.get("_id");
        return id == null ? "" : String.valueOf(id);
    }

    private static String text(Object value, String fallback) {
        return value == null ? fallback : String.valueOf(value);
    }

    private static long number(Object value) {
        if (value instanceof Number number) return number.longValue();
        try {
            return Long.parseLong(String.valueOf(value));
        } catch (Exception ignored) {
            return 0;
        }
    }

    private long dateMs(String value) {
        if (value == null || value.isBlank()) return 0;
        try {
            return LocalDate.parse(value).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli();
        } catch (Exception ignored) {
            return 0;
        }
    }

    private String configRoot() {
        try {
            Path file = settings.home().resolve("config.json");
            if (!Files.isRegularFile(file)) return "";
            JsonNode node = MAPPER.readTree(Files.readString(file));
            JsonNode root = node.get("root");
            return root == null || root.isNull() ? "" : root.asText("");
        } catch (Exception ignored) {
            return "";
        }
    }
}
